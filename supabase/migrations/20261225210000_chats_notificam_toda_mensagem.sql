-- ============================================================================
-- Todos os chats notificam TODA mensagem (25/12/2026, pedido do Marcos).
--
-- Antes: Chat da Igreja, grupos e Banda so notificavam a mensagem que abria a
-- conversa (janela de 2 h, chat_janela_silencio). As conversas privadas e os
-- grupos de conversa ja notificavam toda mensagem (conversa_push).
-- Agora os quatro seguem a mesma regra. Quem quiser sossego usa o sininho do
-- chat: 8 horas, 1 semana ou sempre.
--
-- UM gatilho so, `chat_notifica_mensagem`, nas tres tabelas. Ele:
--   * manda para quem participa do chat, menos o autor;
--   * respeita o silenciar e os bloqueios;
--   * pula quem foi mencionado, que ja recebe o push da mencao
--     (notificar_mencoes), para nao chegar duas vezes.
--
-- ORDEM: publicar ANTES a Edge Function content-notifications desta data, que
-- deixou de mandar o push do aviso de chat (origem = 'chat'). Sem isso, a
-- mensagem que abre a conversa de um grupo chegaria duas vezes.
--
-- O sininho da Home NAO muda: continua um aviso por conversa (2 h), senao
-- cada mensagem viraria uma linha no mural.
-- ============================================================================

create or replace function public.notificar_chat_mensagem()
returns trigger
language plpgsql
security definer
set search_path = public, net
as $$
declare
  r        jsonb := to_jsonb(new);
  v_chave  text;
  v_grupo  text := r ->> 'grupo';
  v_tipo   text;
  v_texto  text;
  v_corpo  text;
  v_titulo text;
  v_dados  jsonb;
  v_lote   jsonb;
begin
  v_chave := public.chave_da_linha(TG_TABLE_NAME, v_grupo, null);

  -- Para onde o toque leva (lib/destinoNotificacao.ts no app).
  if v_chave = 'geral' then
    v_titulo := '💬 Chat da Igreja';
    v_dados  := jsonb_build_object('type', 'chat_igreja');
  elsif v_chave = 'banda' then
    v_titulo := '💬 Chat da Banda';
    v_dados  := jsonb_build_object('type', 'banda', 'origem', 'chat');
  else
    v_titulo := '💬 ' || public.nome_da_chave(v_chave);
    v_dados  := jsonb_build_object('type', 'aviso', 'grupo', v_grupo, 'origem', 'chat');
  end if;

  -- Previa: legenda ou texto, sem os asteriscos do negrito; anexo sem texto
  -- vira um rotulo. O Chat da Igreja usa `tipo`; os outros, `midia_tipo`.
  v_tipo := case when r ->> 'audio_path' is not null then 'audio'
                 else coalesce(r ->> 'midia_tipo', r ->> 'tipo', 'texto') end;
  v_texto := nullif(btrim(replace(coalesce(r ->> 'texto', ''), '*', '')), '');
  v_corpo := coalesce(v_texto, case v_tipo
    when 'imagem'  then '📷 Foto'
    when 'audio'   then '🎤 Mensagem de voz'
    when 'video'   then '🎬 Vídeo'
    when 'arquivo' then '📎 ' || coalesce(r ->> 'midia_nome', 'Arquivo')
    else 'Nova mensagem' end);
  v_corpo := coalesce(nullif(btrim(new.autor_nome), '') || ': ', '') || v_corpo;
  if char_length(v_corpo) > 140 then v_corpo := left(v_corpo, 139) || '…'; end if;

  -- O Expo aceita no maximo 100 por chamada.
  for v_lote in
    with pessoas as (
      select p.id as user_id
        from public.profiles p
       where v_chave = 'geral'
         and coalesce(p.role, 'visitante') <> 'visitante'
         -- No Chat da Igreja o silenciar desliga esta chave do Perfil; quem
         -- silenciou com prazo e religado por reativar_chat_igreja_vencido.
         and coalesce(p.push_chat_igreja, true)
      union
      select bm.profile_id
        from public.banda_membros bm
       where v_chave = 'banda' and bm.profile_id is not null
      union
      select m.profile_id
        from public.grupo_membros gm
        join public.members m  on m.id = gm.membro_id
        join public.profiles p on p.id = m.profile_id
       where v_grupo is not null and gm.grupo = v_grupo
         and coalesce(p.role, 'visitante') <> 'visitante'
    ),
    aparelhos as (
      select distinct pt.token
        from pessoas x
        join public.push_tokens pt on pt.user_id = x.user_id
       where x.user_id is distinct from new.autor_id
         and (v_chave = 'geral' or not public.chat_mudo(x.user_id, v_chave))
         and not public.bloqueio_entre(x.user_id, new.autor_id)
         and not (x.user_id = any(coalesce(new.mencoes, '{}'))
                  and public.usuario_ve_chave(x.user_id, v_chave))
    ),
    numerados as (
      select token, (row_number() over (order by token) - 1) / 100 as lote from aparelhos
    )
    select jsonb_agg(jsonb_build_object(
             'to', token,
             'title', v_titulo,
             'body', v_corpo,
             'sound', 'default',
             'priority', 'high',
             'channelId', 'default',
             'data', v_dados))
      from numerados
     group by lote
  loop
    perform net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      body := v_lote,
      headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
      timeout_milliseconds := 15000
    );
  end loop;
  return new;
exception when others then
  -- O push nunca pode impedir a mensagem de ser gravada.
  raise warning 'notificar_chat_mensagem (%): %', TG_TABLE_NAME, sqlerrm;
  return new;
end;
$$;
revoke all on function public.notificar_chat_mensagem() from public, anon, authenticated;

-- O gatilho antigo do Chat da Igreja (com a janela de 2 h) sai.
drop trigger if exists chat_igreja_push on public.chat_geral_mensagens;

do $$
declare t text;
begin
  foreach t in array array['chat_geral_mensagens', 'grupo_chat_mensagens', 'banda_chat_mensagens'] loop
    execute format('drop trigger if exists chat_notifica_mensagem on public.%I', t);
    execute format('create trigger chat_notifica_mensagem after insert on public.%I for each row execute function public.notificar_chat_mensagem()', t);
  end loop;
end $$;

-- A Banda mandava pelo webhook -> banda-notifications, que pergunta aqui antes
-- de enviar. Agora quem manda e o gatilho acima, entao a resposta e "nao".
-- Culto e ensaio publicados continuam saindo por la.
create or replace function public.banda_chat_deve_notificar(p_mensagem_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$ select false $$;
revoke all on function public.banda_chat_deve_notificar(uuid) from public, anon, authenticated;
grant execute on function public.banda_chat_deve_notificar(uuid) to service_role;

comment on function public.chat_janela_silencio() is
  'Desde 25/12/2026 vale so para o sininho da Home (um aviso por conversa de '
  'grupo). O push sai a cada mensagem: ver notificar_chat_mensagem().';
