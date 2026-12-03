-- ============================================================================
-- Chats com os recursos do WhatsApp (pedido do Marcos, 01/12/2026)
--
-- Vale para TODOS os chats (Igreja, grupos, Banda, conversas privadas e
-- grupos de conversa) — regra do Marcos: "os chats funcionam iguais".
-- Cada chat é identificado por uma CHAVE, a mesma que o app já usa
-- (lib/chatFonte.ts → chaveDaFonte):
--     'geral' · 'grupo:<grupo>' · 'banda' · 'privada:<conversa_id>'
--
--   1. Quem vê / quem modera cada chave
--   2. Colunas novas nas mensagens: editada_em, mencoes, enquete_id
--   3. Editar mensagem (até 15 min, só o autor, só texto)
--   4. Fixar mensagem (uma por chat)
--   5. Enquetes
--   6. @Menção (push só para quem foi mencionado)
--   7. Silenciar uma conversa (por pessoa)
--   8. Grupo de conversa: admins, "só admins enviam", foto e descrição
--   9. "Lido" para os tiques ✓✓ (conversas privadas e grupos de conversa)
--  10. Limpeza e Realtime
--
-- Pode rodar de novo sem estragar nada.
-- ============================================================================

begin;

-- ─── 1. Quem vê / quem modera ───────────────────────────────────────────────
-- Para QUALQUER pessoa (não só auth.uid()): o push de menção precisa saber se
-- o mencionado enxerga aquele chat.
create or replace function public.usuario_ve_chave(p_user uuid, p_chave text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_conv uuid; v_g text;
begin
  if p_user is null or p_chave is null then return false; end if;
  if p_chave = 'geral' then
    return public.eh_membro_conta(p_user);
  elsif p_chave = 'banda' then
    return exists (select 1 from public.profiles p
                    where p.id = p_user and (p.banda_acesso = true or p.role = 'admin'));
  elsif p_chave like 'grupo:%' then
    v_g := substr(p_chave, 7);
    return exists (select 1 from public.profiles p where p.id = p_user and p.role = 'admin')
        or exists (select 1 from public.group_leaders gl where gl.profile_id = p_user and gl.grupo = v_g)
        or exists (select 1 from public.grupo_membros gm join public.members m on m.id = gm.membro_id
                    where m.profile_id = p_user and gm.grupo = v_g);
  elsif p_chave like 'privada:%' then
    begin v_conv := substr(p_chave, 9)::uuid; exception when others then return false; end;
    return exists (select 1 from public.conversas_privadas c
                    where c.id = v_conv and not c.grupo and p_user in (c.user_a, c.user_b))
        or exists (select 1 from public.conversa_membros cm
                    where cm.conversa_id = v_conv and cm.user_id = p_user);
  end if;
  return false;
end;
$$;
revoke all on function public.usuario_ve_chave(uuid, text) from public, anon, authenticated;

create or replace function public.eu_vejo_chave(p_chave text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.usuario_ve_chave(auth.uid(), p_chave);
$$;
revoke all on function public.eu_vejo_chave(text) from public, anon;
grant execute on function public.eu_vejo_chave(text) to authenticated;

-- Quem pode fixar e quem pode tudo no chat:
--   Igreja → admin · grupo → admin ou líder do grupo · Banda → admin ou líder
--   da Banda · conversa a dois → os dois · grupo de conversa → dono e admins.
create or replace function public.posso_moderar_chave(p_chave text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_conv uuid;
begin
  if auth.uid() is null then return false; end if;
  if p_chave = 'geral' then
    return public.is_admin();
  elsif p_chave = 'banda' then
    return public.is_admin()
        or exists (select 1 from public.banda_lideres bl where bl.profile_id = auth.uid());
  elsif p_chave like 'grupo:%' then
    return public.is_admin() or public.is_grupo_leader(substr(p_chave, 7));
  elsif p_chave like 'privada:%' then
    begin v_conv := substr(p_chave, 9)::uuid; exception when others then return false; end;
    if exists (select 1 from public.conversas_privadas c where c.id = v_conv and not c.grupo) then
      return public.participo_da_conversa(v_conv);
    end if;
    return public.sou_admin_do_grupo(v_conv);
  end if;
  return false;
end;
$$;
revoke all on function public.posso_moderar_chave(text) from public, anon;
grant execute on function public.posso_moderar_chave(text) to authenticated;

-- Nome do chat para o push ("no Grupo de Mulheres", "no chat da Banda"...).
create or replace function public.nome_da_chave(p_chave text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_nome text;
begin
  if p_chave = 'geral' then return 'Chat da Igreja'; end if;
  if p_chave = 'banda' then return 'chat da Banda'; end if;
  if p_chave like 'grupo:%' then
    return case substr(p_chave, 7)
      when 'mulheres' then 'Grupo de Mulheres'
      when 'homens' then 'Grupo de Homens'
      when 'jovens' then 'Peniel Alive'
      when 'estudo_biblico' then 'Estudo Bíblico'
      when 'infantil' then 'Peniel Kids'
      else substr(p_chave, 7) end;
  end if;
  if p_chave like 'privada:%' then
    begin
      select nome into v_nome from public.conversas_privadas where id = substr(p_chave, 9)::uuid;
    exception when others then v_nome := null; end;
    return coalesce(v_nome, 'conversa privada');
  end if;
  return 'chat';
end;
$$;
revoke all on function public.nome_da_chave(text) from public, anon, authenticated;

-- Tabela de cada chave.
create or replace function public.tabela_da_chave(p_chave text)
returns text
language sql
immutable
as $$
  select case
    when p_chave = 'geral' then 'chat_geral_mensagens'
    when p_chave = 'banda' then 'banda_chat_mensagens'
    when p_chave like 'grupo:%' then 'grupo_chat_mensagens'
    when p_chave like 'privada:%' then 'conversa_mensagens'
  end;
$$;

-- Chave de uma linha de mensagem (para os gatilhos).
create or replace function public.chave_da_linha(p_tabela text, p_grupo text, p_conversa uuid)
returns text
language sql
immutable
as $$
  select case p_tabela
    when 'chat_geral_mensagens' then 'geral'
    when 'banda_chat_mensagens' then 'banda'
    when 'grupo_chat_mensagens' then 'grupo:' || p_grupo
    when 'conversa_mensagens' then 'privada:' || p_conversa::text
  end;
$$;


-- ─── 2. Colunas novas nas mensagens ─────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['chat_geral_mensagens', 'grupo_chat_mensagens', 'banda_chat_mensagens', 'conversa_mensagens'] loop
    execute format('alter table public.%I add column if not exists editada_em timestamptz', t);
    execute format('alter table public.%I add column if not exists mencoes uuid[]', t);
    execute format('alter table public.%I add column if not exists enquete_id uuid', t);
    -- Até 20 menções por mensagem.
    execute format('alter table public.%I drop constraint if exists %I', t, t || '_mencoes_check');
    execute format('alter table public.%I add constraint %I check (mencoes is null or cardinality(mencoes) <= 20)', t, t || '_mencoes_check');
  end loop;
end $$;

-- Ninguém grava editada_em por conta própria no envio.
create or replace function public.mensagem_sem_edicao_no_envio()
returns trigger
language plpgsql
as $$
begin
  new.editada_em := null;
  return new;
end;
$$;
do $$
declare t text;
begin
  foreach t in array array['chat_geral_mensagens', 'grupo_chat_mensagens', 'banda_chat_mensagens', 'conversa_mensagens'] loop
    execute format('drop trigger if exists c_sem_edicao_no_envio on public.%I', t);
    execute format('create trigger c_sem_edicao_no_envio before insert on public.%I for each row execute function public.mensagem_sem_edicao_no_envio()', t);
  end loop;
end $$;


-- ─── 3. Editar mensagem ─────────────────────────────────────────────────────
-- Só o autor, só mensagem de texto, até 15 minutos depois de enviar (como no
-- WhatsApp). A mensagem ganha "editada". Devolve 'ok' | 'prazo' | 'sem_acesso'
-- | 'vazia' | 'nao_texto'.
create or replace function public.editar_mensagem(p_chave text, p_id uuid, p_texto text)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_tab text := public.tabela_da_chave(p_chave);
  v_autor uuid; v_criada timestamptz; v_texto_ok boolean;
  v_txt text := btrim(coalesce(p_texto, ''));
begin
  if auth.uid() is null or v_tab is null or not public.eu_vejo_chave(p_chave) then return 'sem_acesso'; end if;
  if public.estou_suspenso_dos_chats() then return 'sem_acesso'; end if;
  if char_length(v_txt) = 0 then return 'vazia'; end if;
  if char_length(v_txt) > 2000 then v_txt := left(v_txt, 2000); end if;

  if v_tab in ('chat_geral_mensagens', 'conversa_mensagens') then
    execute format('select autor_id, created_at, tipo = ''texto'' from public.%I where id = $1', v_tab)
      into v_autor, v_criada, v_texto_ok using p_id;
  else
    execute format('select autor_id, created_at, (audio_path is null and midia_tipo is null and midia_path is null) from public.%I where id = $1', v_tab)
      into v_autor, v_criada, v_texto_ok using p_id;
  end if;

  if v_autor is null or v_autor <> auth.uid() then return 'sem_acesso'; end if;
  if not coalesce(v_texto_ok, false) then return 'nao_texto'; end if;
  if v_criada < now() - interval '15 minutes' then return 'prazo'; end if;

  execute format('update public.%I set texto = $1, editada_em = now() where id = $2', v_tab) using v_txt, p_id;
  update public.chat_fixadas set resumo = left(v_txt, 200) where mensagem_id = p_id;
  return 'ok';
end;
$$;
revoke all on function public.editar_mensagem(text, uuid, text) from public, anon;
grant execute on function public.editar_mensagem(text, uuid, text) to authenticated;


-- ─── 4. Fixar mensagem ──────────────────────────────────────────────────────
create table if not exists public.chat_fixadas (
  chave       text primary key,
  mensagem_id uuid not null,
  autor_nome  text,
  resumo      text,
  fixada_por  uuid references auth.users(id) on delete set null,
  fixada_em   timestamptz not null default now()
);
alter table public.chat_fixadas enable row level security;
drop policy if exists "fixadas: quem vê o chat" on public.chat_fixadas;
create policy "fixadas: quem vê o chat"
  on public.chat_fixadas for select to authenticated
  using (public.eu_vejo_chave(chave));
-- Escrita só pela função abaixo.

-- p_mensagem nulo = desafixar. Devolve 'ok' | 'sem_acesso' | 'nao_achei'.
create or replace function public.fixar_mensagem(p_chave text, p_mensagem uuid)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_tab text := public.tabela_da_chave(p_chave);
  v_nome text; v_txt text; v_ok boolean;
begin
  if not public.posso_moderar_chave(p_chave) then return 'sem_acesso'; end if;
  if p_mensagem is null then
    delete from public.chat_fixadas where chave = p_chave;
    return 'ok';
  end if;
  -- A mensagem tem de ser DESTE chat.
  if v_tab = 'grupo_chat_mensagens' then
    select true, autor_nome, texto into v_ok, v_nome, v_txt from public.grupo_chat_mensagens
     where id = p_mensagem and grupo = substr(p_chave, 7);
  elsif v_tab = 'conversa_mensagens' then
    select true, autor_nome,
           case tipo when 'texto' then texto when 'imagem' then '📷 ' || texto when 'video' then '🎬 ' || texto
                     when 'audio' then '🎤 Mensagem de voz' else '📎 ' || coalesce(midia_nome, 'Arquivo') end
      into v_ok, v_nome, v_txt from public.conversa_mensagens
     where id = p_mensagem and conversa_id = substr(p_chave, 9)::uuid;
  elsif v_tab = 'chat_geral_mensagens' then
    select true, autor_nome,
           case tipo when 'texto' then texto when 'imagem' then '📷 ' || texto when 'video' then '🎬 ' || texto
                     when 'audio' then '🎤 Mensagem de voz' else '📎 ' || coalesce(midia_nome, 'Arquivo') end
      into v_ok, v_nome, v_txt from public.chat_geral_mensagens where id = p_mensagem;
  elsif v_tab = 'banda_chat_mensagens' then
    select true, autor_nome, texto into v_ok, v_nome, v_txt from public.banda_chat_mensagens where id = p_mensagem;
  end if;
  if not coalesce(v_ok, false) then return 'nao_achei'; end if;

  insert into public.chat_fixadas (chave, mensagem_id, autor_nome, resumo, fixada_por, fixada_em)
  values (p_chave, p_mensagem, v_nome, left(btrim(coalesce(v_txt, '')), 200), auth.uid(), now())
  on conflict (chave) do update set
    mensagem_id = excluded.mensagem_id, autor_nome = excluded.autor_nome, resumo = excluded.resumo,
    fixada_por = excluded.fixada_por, fixada_em = excluded.fixada_em;
  return 'ok';
end;
$$;
revoke all on function public.fixar_mensagem(text, uuid) from public, anon;
grant execute on function public.fixar_mensagem(text, uuid) to authenticated;

-- Mensagem apagada (pelo autor ou pela limpeza de 15 dias) sai do topo.
create or replace function public.desafixar_apagada()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.chat_fixadas where mensagem_id = old.id;
  return old;
end;
$$;
do $$
declare t text;
begin
  foreach t in array array['chat_geral_mensagens', 'grupo_chat_mensagens', 'banda_chat_mensagens', 'conversa_mensagens'] loop
    execute format('drop trigger if exists desafixar_apagada_trg on public.%I', t);
    execute format('create trigger desafixar_apagada_trg after delete on public.%I for each row execute function public.desafixar_apagada()', t);
  end loop;
end $$;


-- ─── 5. Enquetes ────────────────────────────────────────────────────────────
-- A enquete vai no chat como uma mensagem de texto "📊 <pergunta>" com
-- `enquete_id`: quem ainda está no app antigo vê o texto; o app novo mostra
-- o cartão com as opções e os votos.
create table if not exists public.chat_enquetes (
  id         uuid primary key default gen_random_uuid(),
  chave      text not null,
  autor_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  pergunta   text not null check (char_length(btrim(pergunta)) between 1 and 300),
  opcoes     text[] not null check (cardinality(opcoes) between 2 and 12),
  multipla   boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists chat_enquetes_chave_idx on public.chat_enquetes (chave, created_at desc);
alter table public.chat_enquetes enable row level security;
drop policy if exists "enquetes: quem vê o chat" on public.chat_enquetes;
create policy "enquetes: quem vê o chat"
  on public.chat_enquetes for select to authenticated
  using (public.eu_vejo_chave(chave));

create table if not exists public.chat_enquete_votos (
  enquete_id uuid not null references public.chat_enquetes(id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  opcao      int not null check (opcao between 0 and 11),
  created_at timestamptz not null default now(),
  primary key (enquete_id, user_id, opcao)
);
alter table public.chat_enquete_votos enable row level security;
drop policy if exists "votos: quem vê o chat" on public.chat_enquete_votos;
create policy "votos: quem vê o chat"
  on public.chat_enquete_votos for select to authenticated
  using (exists (select 1 from public.chat_enquetes e where e.id = enquete_id and public.eu_vejo_chave(e.chave)));

-- Cria a enquete e devolve o id (o app manda a mensagem logo em seguida).
create or replace function public.criar_enquete(p_chave text, p_pergunta text, p_opcoes text[], p_multipla boolean default false)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare v_id uuid; v_ops text[];
begin
  if auth.uid() is null or not public.eu_vejo_chave(p_chave) then raise exception 'peniel_sem_acesso'; end if;
  if public.estou_suspenso_dos_chats() then raise exception 'peniel_suspenso'; end if;
  select array_agg(left(btrim(o), 100) order by ord) into v_ops
    from unnest(p_opcoes) with ordinality as x(o, ord)
   where char_length(btrim(coalesce(o, ''))) > 0;
  if coalesce(cardinality(v_ops), 0) < 2 then raise exception 'peniel_enquete_opcoes'; end if;
  if cardinality(v_ops) > 12 then v_ops := v_ops[1:12]; end if;
  insert into public.chat_enquetes (chave, autor_id, pergunta, opcoes, multipla)
  values (p_chave, auth.uid(), left(btrim(p_pergunta), 300), v_ops, coalesce(p_multipla, false))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.criar_enquete(text, text, text[], boolean) from public, anon;
grant execute on function public.criar_enquete(text, text, text[], boolean) to authenticated;

-- Votar troca os meus votos pelos novos (lista vazia = tirar o voto).
create or replace function public.votar_enquete(p_enquete uuid, p_opcoes int[])
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
declare v_e public.chat_enquetes;
begin
  select * into v_e from public.chat_enquetes where id = p_enquete;
  if v_e.id is null or not public.eu_vejo_chave(v_e.chave) then return false; end if;
  delete from public.chat_enquete_votos where enquete_id = p_enquete and user_id = auth.uid();
  insert into public.chat_enquete_votos (enquete_id, user_id, opcao)
  select p_enquete, auth.uid(), o
    from (select distinct o from unnest(coalesce(p_opcoes, '{}')) o
           where o between 0 and cardinality(v_e.opcoes) - 1) x
   order by o
   limit case when v_e.multipla then 12 else 1 end;
  return true;
end;
$$;
revoke all on function public.votar_enquete(uuid, int[]) from public, anon;
grant execute on function public.votar_enquete(uuid, int[]) to authenticated;

-- Resultado: pergunta, opções com votos e nomes, e os meus votos.
create or replace function public.enquete_resultado(p_enquete uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_e public.chat_enquetes; v jsonb;
begin
  select * into v_e from public.chat_enquetes where id = p_enquete;
  if v_e.id is null or not public.eu_vejo_chave(v_e.chave) then return null; end if;
  select jsonb_build_object(
    'id', v_e.id,
    'pergunta', v_e.pergunta,
    'multipla', v_e.multipla,
    'autor_id', v_e.autor_id,
    'pessoas', (select count(distinct user_id) from public.chat_enquete_votos where enquete_id = v_e.id),
    'meus', coalesce((select jsonb_agg(opcao order by opcao) from public.chat_enquete_votos
                       where enquete_id = v_e.id and user_id = auth.uid()), '[]'::jsonb),
    'opcoes', (select jsonb_agg(jsonb_build_object(
                  'texto', o.texto,
                  'votos', (select count(*) from public.chat_enquete_votos vv where vv.enquete_id = v_e.id and vv.opcao = o.i - 1),
                  'nomes', coalesce((select jsonb_agg(coalesce(nullif(btrim(p.full_name), ''), 'Membro') order by vv.created_at)
                                       from public.chat_enquete_votos vv left join public.profiles p on p.id = vv.user_id
                                      where vv.enquete_id = v_e.id and vv.opcao = o.i - 1), '[]'::jsonb))
                order by o.i)
                 from unnest(v_e.opcoes) with ordinality as o(texto, i))
  ) into v;
  return v;
end;
$$;
revoke all on function public.enquete_resultado(uuid) from public, anon;
grant execute on function public.enquete_resultado(uuid) to authenticated;


-- ─── 6. @Menção ─────────────────────────────────────────────────────────────
-- Quem foi mencionado recebe um push só dele, mesmo com a conversa
-- silenciada (como no WhatsApp). Só para quem enxerga o chat e não bloqueou
-- o autor. Nas conversas privadas e grupos de conversa toda mensagem já
-- notifica: lá a menção só fura o "silenciar" (ver conversa_push).
create or replace function public.notificar_mencoes()
returns trigger
language plpgsql
security definer
set search_path = public, net
as $$
declare
  v_chave text;
  v_corpo text;
  v_dados jsonb;
  v_msgs  jsonb;
begin
  if new.mencoes is null or cardinality(new.mencoes) = 0 then return new; end if;
  v_chave := public.chave_da_linha(TG_TABLE_NAME,
               case when TG_TABLE_NAME = 'grupo_chat_mensagens' then (to_jsonb(new) ->> 'grupo') end,
               case when TG_TABLE_NAME = 'conversa_mensagens' then (to_jsonb(new) ->> 'conversa_id')::uuid end);
  if v_chave like 'privada:%' then return new; end if;

  v_dados := case
    when v_chave = 'geral' then jsonb_build_object('type', 'chat_igreja')
    when v_chave = 'banda' then jsonb_build_object('type', 'banda', 'origem', 'chat')
    else jsonb_build_object('type', 'aviso', 'grupo', substr(v_chave, 7), 'origem', 'chat') end;
  v_corpo := left(replace(coalesce(new.texto, ''), '*', ''), 140);

  select jsonb_agg(jsonb_build_object(
           'to', t.token,
           'title', '📣 ' || coalesce(new.autor_nome, 'Alguém') || ' mencionou você · ' || public.nome_da_chave(v_chave),
           'body', v_corpo,
           'sound', 'default',
           'channelId', 'default',
           'data', v_dados))
    into v_msgs
    from (select distinct pt.token
            from unnest(new.mencoes) u
            join public.push_tokens pt on pt.user_id = u
           where u <> new.autor_id
             and public.usuario_ve_chave(u, v_chave)
             and not public.bloqueio_entre(u, new.autor_id)) t;

  if v_msgs is not null then
    perform net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      body := v_msgs,
      headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
      timeout_milliseconds := 15000
    );
  end if;
  return new;
exception when others then
  return new;
end;
$$;
do $$
declare t text;
begin
  foreach t in array array['chat_geral_mensagens', 'grupo_chat_mensagens', 'banda_chat_mensagens', 'conversa_mensagens'] loop
    execute format('drop trigger if exists notificar_mencoes_trg on public.%I', t);
    execute format('create trigger notificar_mencoes_trg after insert on public.%I for each row execute function public.notificar_mencoes()', t);
  end loop;
end $$;

-- Quem pode ser mencionado neste chat (lista do "@").
create or replace function public.participantes_do_chat(p_chave text)
returns table (user_id uuid, nome text, foto text)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, coalesce(nullif(btrim(p.full_name), ''), 'Membro'), p.avatar_url
    from public.profiles p
   where public.eu_vejo_chave(p_chave)
     and p.id <> auth.uid()
     and coalesce(p.role, 'visitante') <> 'visitante'
     and nullif(btrim(p.full_name), '') is not null
     and public.usuario_ve_chave(p.id, p_chave)
     and not public.bloqueio_entre(auth.uid(), p.id)
   order by p.full_name
   limit 400;
$$;
revoke all on function public.participantes_do_chat(text) from public, anon;
grant execute on function public.participantes_do_chat(text) to authenticated;


-- ─── 7. Silenciar uma conversa ──────────────────────────────────────────────
-- `ate` nulo = para sempre. O Chat da Igreja continua usando a chave do
-- Perfil (profiles.push_chat_igreja); o app liga as duas coisas.
create table if not exists public.chat_mudos (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  chave   text not null,
  ate     timestamptz,
  primary key (user_id, chave)
);
alter table public.chat_mudos enable row level security;
drop policy if exists "mudos: so os meus" on public.chat_mudos;
create policy "mudos: so os meus"
  on public.chat_mudos for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create or replace function public.chat_mudo(p_user uuid, p_chave text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.chat_mudos m
                  where m.user_id = p_user and m.chave = p_chave and (m.ate is null or m.ate > now()));
$$;
revoke all on function public.chat_mudo(uuid, text) from public, anon, authenticated;
grant execute on function public.chat_mudo(uuid, text) to service_role;

-- Usuários com a conversa silenciada agora (para as Edge Functions de push).
create or replace function public.usuarios_mudos(p_chave text)
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select m.user_id from public.chat_mudos m
   where m.chave = p_chave and (m.ate is null or m.ate > now());
$$;
revoke all on function public.usuarios_mudos(text) from public, anon, authenticated;
grant execute on function public.usuarios_mudos(text) to service_role;


-- ─── 8. Grupo de conversa: admins, só admins enviam, foto e descrição ───────
alter table public.conversa_membros add column if not exists admin boolean not null default false;
alter table public.conversas_privadas add column if not exists so_admins boolean not null default false;
alter table public.conversas_privadas add column if not exists descricao text;
alter table public.conversas_privadas add column if not exists foto_path text;
alter table public.conversas_privadas drop constraint if exists conversas_privadas_descricao_check;
alter table public.conversas_privadas add constraint conversas_privadas_descricao_check
  check (descricao is null or char_length(descricao) <= 500);

create or replace function public.sou_admin_do_grupo(p_conversa uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.conversas_privadas c
                  join public.conversa_membros cm on cm.conversa_id = c.id and cm.user_id = auth.uid()
                 where c.id = p_conversa and c.grupo and (c.dono = auth.uid() or cm.admin));
$$;
revoke all on function public.sou_admin_do_grupo(uuid) from public, anon, authenticated;

-- Adicionar, tirar e renomear passam a valer para o dono E os admins.
-- Apagar o grupo e escolher admins continuam só com o dono.
create or replace function public.grupo_conversa_adicionar(p_conversa uuid, p_membros uuid[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare v_novos uuid[]; v_total int;
begin
  if not public.sou_admin_do_grupo(p_conversa) then return 0; end if;
  select count(*) into v_total from public.conversa_membros where conversa_id = p_conversa;
  select coalesce(array_agg(distinct u), '{}') into v_novos
    from unnest(coalesce(p_membros, '{}')) u
   where public.pode_entrar_no_grupo(u)
     and not exists (select 1 from public.conversa_membros cm where cm.conversa_id = p_conversa and cm.user_id = u);
  if coalesce(array_length(v_novos, 1), 0) = 0 then return 0; end if;
  if v_total + array_length(v_novos, 1) > 256 then
    v_novos := v_novos[1:greatest(0, 256 - v_total)];
    if coalesce(array_length(v_novos, 1), 0) = 0 then return 0; end if;
  end if;
  insert into public.conversa_membros (conversa_id, user_id, por)
  select p_conversa, u, auth.uid() from unnest(v_novos) u
  on conflict do nothing;
  perform public.grupo_avisar_adicionados(p_conversa, v_novos);
  return array_length(v_novos, 1);
end;
$$;

create or replace function public.grupo_conversa_remover(p_conversa uuid, p_user uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare v_dono uuid;
begin
  if not public.sou_admin_do_grupo(p_conversa) or p_user = auth.uid() then return false; end if;
  select dono into v_dono from public.conversas_privadas where id = p_conversa;
  if p_user = v_dono then return false; end if;  -- ninguém tira o dono
  delete from public.conversa_membros where conversa_id = p_conversa and user_id = p_user;
  if not found then return false; end if;
  delete from public.conversa_leituras where conversa_id = p_conversa and user_id = p_user;
  return true;
end;
$$;

create or replace function public.grupo_conversa_renomear(p_conversa uuid, p_nome text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare v_nome text := btrim(coalesce(p_nome, ''));
begin
  if not public.sou_admin_do_grupo(p_conversa) then return false; end if;
  if char_length(v_nome) not between 1 and 60 then return false; end if;
  update public.conversas_privadas set nome = v_nome where id = p_conversa;
  return true;
end;
$$;

-- Descrição, foto e "só admins enviam" (dono e admins).
create or replace function public.grupo_conversa_configurar(
  p_conversa uuid, p_descricao text default null, p_foto_path text default null,
  p_so_admins boolean default null, p_tirar_foto boolean default false)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.sou_admin_do_grupo(p_conversa) then return false; end if;
  if p_foto_path is not null
     and p_foto_path !~ ('^' || p_conversa::text || '/' || auth.uid()::text || '/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$') then
    return false;
  end if;
  update public.conversas_privadas set
    descricao = case when p_descricao is null then descricao else nullif(left(btrim(p_descricao), 500), '') end,
    foto_path = case when p_tirar_foto then null when p_foto_path is not null then p_foto_path else foto_path end,
    so_admins = coalesce(p_so_admins, so_admins)
  where id = p_conversa and grupo;
  return found;
end;
$$;
revoke all on function public.grupo_conversa_configurar(uuid, text, text, boolean, boolean) from public, anon;
grant execute on function public.grupo_conversa_configurar(uuid, text, text, boolean, boolean) to authenticated;

-- Dono dá ou tira "admin" de alguém.
create or replace function public.grupo_conversa_admin(p_conversa uuid, p_user uuid, p_admin boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.sou_dono_do_grupo(p_conversa) or p_user = auth.uid() then return false; end if;
  update public.conversa_membros set admin = coalesce(p_admin, false)
   where conversa_id = p_conversa and user_id = p_user;
  return found;
end;
$$;
revoke all on function public.grupo_conversa_admin(uuid, uuid, boolean) from public, anon;
grant execute on function public.grupo_conversa_admin(uuid, uuid, boolean) to authenticated;

-- Dados do grupo para a tela "Dados do grupo".
create or replace function public.grupo_conversa_dados(p_conversa uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when public.participo_da_conversa(p_conversa) then
    (select jsonb_build_object('nome', c.nome, 'descricao', c.descricao, 'foto_path', c.foto_path,
                               'so_admins', c.so_admins, 'dono', c.dono,
                               'sou_admin', public.sou_admin_do_grupo(c.id))
       from public.conversas_privadas c where c.id = p_conversa and c.grupo)
  end;
$$;
revoke all on function public.grupo_conversa_dados(uuid) from public, anon;
grant execute on function public.grupo_conversa_dados(uuid) to authenticated;

-- Participantes agora dizem quem é admin (coluna nova no fim).
drop function if exists public.grupo_conversa_membros(uuid);
create function public.grupo_conversa_membros(p_conversa uuid)
returns table (user_id uuid, nome text, foto text, dono boolean, admin boolean)
language sql
stable
security definer
set search_path = public
as $$
  select cm.user_id,
         coalesce(nullif(btrim(p.full_name), ''), 'Membro'),
         p.avatar_url,
         c.dono = cm.user_id,
         cm.admin or c.dono = cm.user_id
    from public.conversa_membros cm
    join public.conversas_privadas c on c.id = cm.conversa_id
    left join public.profiles p on p.id = cm.user_id
   where cm.conversa_id = p_conversa
     and public.participo_da_conversa(p_conversa)
   order by (c.dono = cm.user_id) desc, cm.admin desc, p.full_name;
$$;
revoke all on function public.grupo_conversa_membros(uuid) from public, anon;
grant execute on function public.grupo_conversa_membros(uuid) to authenticated;

-- Regras de envio: grupo "só admins" bloqueia quem não é admin.
create or replace function public.conversa_regras_de_envio()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_outro uuid;
  v_hora  int;
  v_n     int;
  v_a     uuid;
  v_b     uuid;
begin
  if not public.participo_da_conversa(new.conversa_id) then
    raise exception 'peniel_sem_acesso';
  end if;

  if public.eh_grupo_conversa(new.conversa_id) then
    if not public.eh_membro_conta(new.autor_id) then raise exception 'peniel_sem_acesso'; end if;
    if public.estou_suspenso_dos_chats() then raise exception 'peniel_suspenso'; end if;
    if exists (select 1 from public.conversas_privadas c where c.id = new.conversa_id and c.so_admins)
       and not public.sou_admin_do_grupo(new.conversa_id) then
      raise exception 'peniel_so_admins';
    end if;
    select count(*), min(user_id::text)::uuid, max(user_id::text)::uuid into v_n, v_a, v_b
      from public.conversa_membros where conversa_id = new.conversa_id;
    if v_n = 2 and public.par_protegido(v_a, v_b) then
      raise exception 'peniel_grupo_dois';
    end if;
    new.protegida := false;
    new.created_at := now();
    return new;
  end if;

  v_outro := public.outro_da_conversa(new.conversa_id, new.autor_id);
  if not public.eh_membro_conta(new.autor_id) or not public.eh_membro_conta(v_outro) then
    raise exception 'peniel_sem_acesso';
  end if;
  if public.estou_suspenso_dos_chats() then
    raise exception 'peniel_suspenso';
  end if;
  if public.bloqueio_entre(new.autor_id, v_outro) then
    raise exception 'peniel_bloqueado';
  end if;
  if not coalesce((select aceita_privadas from public.profiles where id = v_outro), true) then
    raise exception 'peniel_nao_aceita';
  end if;

  new.protegida := public.par_protegido(new.autor_id, v_outro);
  if new.protegida then
    v_hora := extract(hour from (now() at time zone 'Europe/London'))::int;
    if v_hora >= 22 or v_hora < 7 then
      raise exception 'peniel_fora_do_horario';
    end if;
  end if;
  new.created_at := now();
  return new;
end;
$$;

-- Push das conversas: respeita o "silenciar" (a menção fura).
create or replace function public.conversa_push()
returns trigger
language plpgsql
security definer
set search_path = public, net
as $$
declare
  v_grupo boolean;
  v_nome  text;
  v_corpo text;
  v_msgs  jsonb;
  v_chave text := 'privada:' || new.conversa_id::text;
begin
  select c.grupo, c.nome into v_grupo, v_nome from public.conversas_privadas c where c.id = new.conversa_id;

  v_corpo := case new.tipo
    when 'imagem'  then '📷 Foto'
    when 'audio'   then '🎤 Mensagem de voz'
    when 'video'   then '🎬 Vídeo'
    when 'arquivo' then '📎 ' || coalesce(new.midia_nome, 'Arquivo')
    else replace(new.texto, '*', '') end;
  if new.enquete_id is not null then v_corpo := new.texto; end if;

  if coalesce(v_grupo, false) then
    select jsonb_agg(jsonb_build_object(
             'to', t.token,
             'title', case when t.mencionado then '📣 ' || coalesce(v_nome, 'Grupo') else '👥 ' || coalesce(v_nome, 'Grupo') end,
             'body', left(new.autor_nome || ': ' || coalesce(v_corpo, ''), 140),
             'sound', 'default',
             'channelId', 'default',
             'data', jsonb_build_object('type', 'conversa', 'id', new.conversa_id)))
      into v_msgs
      from (select distinct pt.token, (cm.user_id = any(coalesce(new.mencoes, '{}'))) as mencionado
              from public.conversa_membros cm
              join public.push_tokens pt on pt.user_id = cm.user_id
             where cm.conversa_id = new.conversa_id
               and cm.user_id <> new.autor_id
               and not public.bloqueio_entre(cm.user_id, new.autor_id)
               and (not public.chat_mudo(cm.user_id, v_chave) or cm.user_id = any(coalesce(new.mencoes, '{}')))) t;
  else
    select jsonb_agg(jsonb_build_object(
             'to', t.token,
             'title', '💬 ' || new.autor_nome,
             'body', left(coalesce(v_corpo, ''), 140),
             'sound', 'default',
             'channelId', 'default',
             'data', jsonb_build_object('type', 'conversa', 'id', new.conversa_id)))
      into v_msgs
      from (select distinct pt.token from public.push_tokens pt
             where pt.user_id = public.outro_da_conversa(new.conversa_id, new.autor_id)
               and not public.chat_mudo(pt.user_id, v_chave)) t;
  end if;

  if v_msgs is not null then
    perform net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      body := v_msgs,
      headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
      timeout_milliseconds := 15000
    );
  end if;
  return new;
exception when others then
  return new;
end;
$$;

-- Lista da aba Conversas: + foto do grupo e "silenciada" (colunas no fim).
drop function if exists public.minhas_conversas();
create function public.minhas_conversas()
returns table (
  conversa_id   uuid,
  outro_id      uuid,
  outro_nome    text,
  outro_foto    text,
  ultima_tipo   text,
  ultima_texto  text,
  ultima_minha  boolean,
  ultima_em     timestamptz,
  nao_lidas     integer,
  protegida     boolean,
  grupo         boolean,
  membros       integer,
  dono          boolean,
  ultima_autor  text,
  grupo_foto    text,
  silenciada    boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with minhas as (
    select c.id,
           case when c.user_a = auth.uid() then c.user_b else c.user_a end as outro,
           c.created_at, c.ultima_em, false as grupo, null::text as nome, false as dono, null::text as foto
      from public.conversas_privadas c
     where not c.grupo
       and auth.uid() in (c.user_a, c.user_b)
       and public.is_membro()
    union all
    select c.id, null::uuid, c.created_at, c.ultima_em, true, c.nome, c.dono = auth.uid(), c.foto_path
      from public.conversas_privadas c
      join public.conversa_membros cm on cm.conversa_id = c.id and cm.user_id = auth.uid()
     where c.grupo
       and public.is_membro()
  )
  select
    mi.id,
    mi.outro,
    case when mi.grupo then coalesce(mi.nome, 'Grupo')
         else coalesce(nullif(btrim(p.full_name), ''), 'Membro') end,
    case when mi.grupo then null else p.avatar_url end,
    u.tipo,
    u.texto,
    u.autor_id = auth.uid(),
    coalesce(u.created_at, mi.created_at),
    (select count(*)::int from public.conversa_mensagens m
      where m.conversa_id = mi.id
        and m.autor_id <> auth.uid()
        and not public.eu_bloqueei(m.autor_id)
        and m.created_at > coalesce((select l.lida_em from public.conversa_leituras l
                                       where l.user_id = auth.uid() and l.conversa_id = mi.id), 'epoch'::timestamptz)),
    case when mi.grupo then false else public.par_protegido(auth.uid(), mi.outro) end,
    mi.grupo,
    case when mi.grupo then (select count(*)::int from public.conversa_membros x where x.conversa_id = mi.id) else 2 end,
    mi.dono,
    u.autor_nome,
    mi.foto,
    exists (select 1 from public.chat_mudos cmu where cmu.user_id = auth.uid()
             and cmu.chave = 'privada:' || mi.id::text and (cmu.ate is null or cmu.ate > now()))
  from minhas mi
  left join public.profiles p on p.id = mi.outro
  left join lateral (
    select m.tipo, m.texto, m.autor_id, m.autor_nome, m.created_at
      from public.conversa_mensagens m
     where m.conversa_id = mi.id and not public.eu_bloqueei(m.autor_id)
     order by m.created_at desc
     limit 1
  ) u on true
  where mi.grupo or u.created_at is not null or mi.created_at > now() - interval '1 day'
  order by coalesce(u.created_at, mi.created_at) desc;
$$;
revoke all on function public.minhas_conversas() from public, anon;
grant execute on function public.minhas_conversas() to authenticated;

create or replace function public.conversas_nao_lidas()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(nao_lidas), 0)::int from public.minhas_conversas() where not silenciada;
$$;

-- A foto do grupo não é "arquivo órfão" (a limpeza noturna não apaga).
create or replace function public.chat_privado_midias_orfas(p_limite int default 500)
returns table (caminho text)
language sql
stable
security definer
set search_path = public, storage
as $$
  select o.name
    from storage.objects o
   where o.bucket_id = 'chat-privado'
     and o.created_at < now() - interval '1 hour'
     and not exists (select 1 from public.conversa_mensagens m where m.midia_path = o.name)
     and not exists (select 1 from public.conversas_privadas c where c.foto_path = o.name)
     and not exists (select 1 from public.chat_denuncias d
                      where d.chat = 'privada' and d.status = 'aberta' and d.midia_path = o.name)
   order by o.created_at
   limit greatest(1, least(p_limite, 1000));
$$;


-- ─── 9. "Lido" para os tiques ✓✓ ────────────────────────────────────────────
-- Conversa a dois: quando o outro leu. Grupo de conversa: quando TODOS leram
-- (o mais atrasado). Nos outros chats o app mostra só ✓.
create or replace function public.leitura_dos_outros(p_conversa uuid)
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$
  select case when not public.participo_da_conversa(p_conversa) then null
    when exists (select 1 from public.conversas_privadas c where c.id = p_conversa and c.grupo) then
      (select case when count(*) filter (where l.lida_em is null) > 0 then null else min(l.lida_em) end
         from public.conversa_membros cm
         left join public.conversa_leituras l on l.conversa_id = cm.conversa_id and l.user_id = cm.user_id
        where cm.conversa_id = p_conversa and cm.user_id <> auth.uid())
    else
      (select l.lida_em from public.conversa_leituras l
        where l.conversa_id = p_conversa and l.user_id = public.outro_da_conversa(p_conversa, auth.uid()))
  end;
$$;
revoke all on function public.leitura_dos_outros(uuid) from public, anon;
grant execute on function public.leitura_dos_outros(uuid) to authenticated;


-- ─── 10. Limpeza e Realtime ─────────────────────────────────────────────────
-- Enquetes com mais de 15 dias saem (a mensagem já saiu); conversa de 4
-- meses (protegida) não tem enquete que passe disso na prática.
create or replace function public.limpar_enquetes_e_mudos()
returns void
language sql
volatile
security definer
set search_path = public
as $$
  delete from public.chat_enquetes e
   where e.created_at < now() - interval '15 days'
     and not exists (select 1 from public.conversa_mensagens m where m.enquete_id = e.id);
  delete from public.chat_mudos where ate is not null and ate < now();
$$;
revoke all on function public.limpar_enquetes_e_mudos() from public, anon, authenticated;

do $$
declare v_job bigint;
begin
  select jobid into v_job from cron.job where jobname = 'limpar-enquetes-e-mudos';
  if v_job is not null then perform cron.unschedule(v_job); end if;
end $$;
select cron.schedule('limpar-enquetes-e-mudos', '20 3 * * *', $$ select public.limpar_enquetes_e_mudos(); $$);

do $$
declare t text;
begin
  foreach t in array array['chat_fixadas', 'chat_enquete_votos', 'chat_geral_mensagens', 'grupo_chat_mensagens', 'banda_chat_mensagens', 'conversa_mensagens'] loop
    begin execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null; end;
  end loop;
end $$;

-- Erros novos que o app traduz: peniel_so_admins, peniel_enquete_opcoes.

commit;

select 'ok: recursos do WhatsApp nos chats' as resultado;
