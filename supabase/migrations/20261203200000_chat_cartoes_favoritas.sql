-- ============================================================================
-- Chats: cartões (pedido de oração, evento com presença, versículo, contato),
-- mensagens favoritas e "apagar só para mim" (pedido do Marcos, 03/12/2026)
--
-- Vale para TODOS os chats (Igreja, grupos, Banda, conversas privadas e
-- grupos de conversa), pela mesma CHAVE de 20261201150000:
--     'geral' · 'grupo:<grupo>' · 'banda' · 'privada:<conversa_id>'
--
-- O cartão vai no chat como uma mensagem de texto comum ("🙏 ...", "📅 ...")
-- com `cartao_id`: quem ainda está num app antigo vê o texto; o app novo
-- mostra o cartão com os botões. Mesmo desenho das enquetes.
--
-- Pode rodar de novo sem estragar nada.
-- ============================================================================

begin;

-- ─── 1. Coluna nova nas mensagens ───────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['chat_geral_mensagens', 'grupo_chat_mensagens', 'banda_chat_mensagens', 'conversa_mensagens'] loop
    execute format('alter table public.%I add column if not exists cartao_id uuid', t);
  end loop;
end $$;

-- ─── 2. Cartões ─────────────────────────────────────────────────────────────
create table if not exists public.chat_cartoes (
  id         uuid primary key default gen_random_uuid(),
  chave      text not null,
  autor_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  tipo       text not null check (tipo in ('oracao', 'evento', 'versiculo', 'contato')),
  dados      jsonb not null default '{}'::jsonb check (octet_length(dados::text) <= 8000),
  created_at timestamptz not null default now()
);
create index if not exists chat_cartoes_chave_idx on public.chat_cartoes (chave, created_at desc);
alter table public.chat_cartoes enable row level security;
drop policy if exists "cartoes: quem ve o chat" on public.chat_cartoes;
create policy "cartoes: quem ve o chat"
  on public.chat_cartoes for select to authenticated
  using (public.eu_vejo_chave(chave));

-- Respostas: 'orando' (oração) · 'vou' | 'talvez' | 'nao' (evento).
create table if not exists public.chat_cartao_respostas (
  cartao_id  uuid not null references public.chat_cartoes(id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  resposta   text not null check (resposta in ('orando', 'vou', 'talvez', 'nao')),
  created_at timestamptz not null default now(),
  primary key (cartao_id, user_id)
);
alter table public.chat_cartao_respostas enable row level security;
drop policy if exists "respostas: quem ve o chat" on public.chat_cartao_respostas;
create policy "respostas: quem ve o chat"
  on public.chat_cartao_respostas for select to authenticated
  using (exists (select 1 from public.chat_cartoes c where c.id = cartao_id and public.eu_vejo_chave(c.chave)));

-- Cria o cartão e devolve o id (o app manda a mensagem logo em seguida).
create or replace function public.criar_cartao(p_chave text, p_tipo text, p_dados jsonb)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare v_id uuid; v_d jsonb := coalesce(p_dados, '{}'::jsonb);
begin
  if auth.uid() is null or not public.eu_vejo_chave(p_chave) then raise exception 'peniel_sem_acesso'; end if;
  if public.estou_suspenso_dos_chats() then raise exception 'peniel_suspenso'; end if;
  if p_tipo = 'oracao' then
    if char_length(btrim(coalesce(v_d ->> 'pedido', ''))) = 0 then raise exception 'peniel_cartao_vazio'; end if;
    v_d := jsonb_build_object('pedido', left(btrim(v_d ->> 'pedido'), 1000));
  elsif p_tipo = 'evento' then
    if char_length(btrim(coalesce(v_d ->> 'titulo', ''))) = 0 then raise exception 'peniel_cartao_vazio'; end if;
    v_d := jsonb_strip_nulls(jsonb_build_object(
      'titulo', left(btrim(v_d ->> 'titulo'), 120),
      'data', nullif(left(v_d ->> 'data', 10), ''),
      'hora', nullif(left(btrim(coalesce(v_d ->> 'hora', '')), 20), ''),
      'local', nullif(left(btrim(coalesce(v_d ->> 'local', '')), 200), ''),
      'agenda_id', nullif(v_d ->> 'agenda_id', '')));
  elsif p_tipo = 'versiculo' then
    if char_length(btrim(coalesce(v_d ->> 'texto', ''))) = 0 then raise exception 'peniel_cartao_vazio'; end if;
    v_d := jsonb_strip_nulls(jsonb_build_object(
      'ref', left(btrim(coalesce(v_d ->> 'ref', '')), 80),
      'texto', left(btrim(v_d ->> 'texto'), 3000),
      'versao', nullif(left(coalesce(v_d ->> 'versao', ''), 20), ''),
      'livro', nullif(left(coalesce(v_d ->> 'livro', ''), 20), ''),
      'capitulo', v_d -> 'capitulo',
      'versiculo', v_d -> 'versiculo',
      'versiculos', case when jsonb_typeof(v_d -> 'versiculos') = 'array' then v_d -> 'versiculos' end));
  elsif p_tipo = 'contato' then
    if not exists (select 1 from public.profiles p where p.id = (v_d ->> 'user_id')::uuid) then raise exception 'peniel_cartao_vazio'; end if;
    v_d := jsonb_build_object(
      'user_id', v_d ->> 'user_id',
      'nome', (select coalesce(nullif(btrim(p.full_name), ''), 'Membro') from public.profiles p where p.id = (v_d ->> 'user_id')::uuid));
  else
    raise exception 'peniel_sem_acesso';
  end if;
  insert into public.chat_cartoes (chave, autor_id, tipo, dados)
  values (p_chave, auth.uid(), p_tipo, v_d)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.criar_cartao(text, text, jsonb) from public, anon;
grant execute on function public.criar_cartao(text, text, jsonb) to authenticated;

-- Responder (null = tirar a resposta). Oração: avisa quem pediu.
create or replace function public.responder_cartao(p_cartao uuid, p_resposta text)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, net
as $$
declare v_c public.chat_cartoes; v_novo boolean; v_nome text; v_dados jsonb;
begin
  select * into v_c from public.chat_cartoes where id = p_cartao;
  if v_c.id is null or not public.eu_vejo_chave(v_c.chave) then return false; end if;
  if p_resposta is null then
    delete from public.chat_cartao_respostas where cartao_id = p_cartao and user_id = auth.uid();
    return true;
  end if;
  if (v_c.tipo = 'oracao' and p_resposta <> 'orando')
     or (v_c.tipo = 'evento' and p_resposta not in ('vou', 'talvez', 'nao'))
     or v_c.tipo not in ('oracao', 'evento') then
    return false;
  end if;
  v_novo := not exists (select 1 from public.chat_cartao_respostas where cartao_id = p_cartao and user_id = auth.uid());
  insert into public.chat_cartao_respostas (cartao_id, user_id, resposta)
  values (p_cartao, auth.uid(), p_resposta)
  on conflict (cartao_id, user_id) do update set resposta = excluded.resposta, created_at = now();

  -- "🙏 Fulano está orando por você" — só a primeira vez de cada pessoa.
  if v_c.tipo = 'oracao' and v_novo and v_c.autor_id <> auth.uid() then
    begin
      select coalesce(nullif(btrim(full_name), ''), 'Alguém') into v_nome from public.profiles where id = auth.uid();
      v_dados := case
        when v_c.chave = 'geral' then jsonb_build_object('type', 'chat_igreja')
        when v_c.chave = 'banda' then jsonb_build_object('type', 'banda', 'origem', 'chat')
        when v_c.chave like 'privada:%' then jsonb_build_object('type', 'conversa', 'id', substr(v_c.chave, 9))
        else jsonb_build_object('type', 'aviso', 'grupo', substr(v_c.chave, 7), 'origem', 'chat') end;
      perform net.http_post(
        url := 'https://exp.host/--/api/v2/push/send',
        body := (select jsonb_agg(jsonb_build_object(
                   'to', pt.token,
                   'title', '🙏 ' || v_nome || ' está orando por você',
                   'body', left(coalesce(v_c.dados ->> 'pedido', ''), 140),
                   'sound', 'default', 'channelId', 'default', 'data', v_dados))
                  from public.push_tokens pt where pt.user_id = v_c.autor_id),
        headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
        timeout_milliseconds := 15000);
    exception when others then null;
    end;
  end if;
  return true;
end;
$$;
revoke all on function public.responder_cartao(uuid, text) from public, anon;
grant execute on function public.responder_cartao(uuid, text) to authenticated;

-- Cartão com as contagens, os nomes por resposta e a minha resposta.
create or replace function public.cartao_resultado(p_cartao uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_c public.chat_cartoes;
begin
  select * into v_c from public.chat_cartoes where id = p_cartao;
  if v_c.id is null or not public.eu_vejo_chave(v_c.chave) then return null; end if;
  return jsonb_build_object(
    'id', v_c.id, 'tipo', v_c.tipo, 'dados', v_c.dados, 'autor_id', v_c.autor_id,
    'minha', (select resposta from public.chat_cartao_respostas where cartao_id = v_c.id and user_id = auth.uid()),
    'respostas', coalesce((select jsonb_object_agg(r.resposta, r.nomes) from (
        select rr.resposta, jsonb_agg(coalesce(nullif(btrim(p.full_name), ''), 'Membro') order by rr.created_at) as nomes
          from public.chat_cartao_respostas rr left join public.profiles p on p.id = rr.user_id
         where rr.cartao_id = v_c.id group by rr.resposta) r), '{}'::jsonb));
end;
$$;
revoke all on function public.cartao_resultado(uuid) from public, anon;
grant execute on function public.cartao_resultado(uuid) to authenticated;

-- ─── 3. Mensagens favoritas (estrela) ───────────────────────────────────────
-- Guarda uma cópia do texto: a mensagem some do chat em 15 dias, a estrela não.
create table if not exists public.chat_favoritas (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  mensagem_id uuid not null,
  chave       text not null,
  autor_nome  text,
  tipo        text not null default 'texto',
  texto       text check (texto is null or char_length(texto) <= 3000),
  enviada_em  timestamptz,
  created_at  timestamptz not null default now(),
  primary key (user_id, mensagem_id)
);
create index if not exists chat_favoritas_user_idx on public.chat_favoritas (user_id, created_at desc);
alter table public.chat_favoritas enable row level security;
drop policy if exists "favoritas: so as minhas" on public.chat_favoritas;
create policy "favoritas: so as minhas"
  on public.chat_favoritas for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.eu_vejo_chave(chave));

-- ─── 4. Apagar só para mim ──────────────────────────────────────────────────
create table if not exists public.chat_ocultas (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  mensagem_id uuid not null,
  created_at  timestamptz not null default now(),
  primary key (user_id, mensagem_id)
);
alter table public.chat_ocultas enable row level security;
drop policy if exists "ocultas: so as minhas" on public.chat_ocultas;
create policy "ocultas: so as minhas"
  on public.chat_ocultas for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ─── 5. Limpeza e Realtime ──────────────────────────────────────────────────
-- Cartão com mais de 15 dias sai (a mensagem já saiu), menos nas conversas
-- protegidas (4 meses). "Só para mim" some junto com a mensagem, em 4 meses.
create or replace function public.limpar_cartoes_e_ocultas()
returns void
language sql
volatile
security definer
set search_path = public
as $$
  delete from public.chat_cartoes c
   where c.created_at < now() - interval '15 days'
     and not exists (select 1 from public.conversa_mensagens m where m.cartao_id = c.id);
  delete from public.chat_ocultas where created_at < now() - interval '130 days';
$$;
revoke all on function public.limpar_cartoes_e_ocultas() from public, anon, authenticated;

do $$
declare v_job bigint;
begin
  select jobid into v_job from cron.job where jobname = 'limpar-cartoes-e-ocultas';
  if v_job is not null then perform cron.unschedule(v_job); end if;
end $$;
select cron.schedule('limpar-cartoes-e-ocultas', '25 3 * * *', $$ select public.limpar_cartoes_e_ocultas(); $$);

do $$
begin
  begin execute 'alter publication supabase_realtime add table public.chat_cartao_respostas';
  exception when duplicate_object then null; end;
end $$;

-- Erros novos que o app traduz: peniel_cartao_vazio.

commit;

-- Avisa a API do Supabase que há funções novas (sem isto o app pode dizer
-- "Could not find the function ... in the schema cache" por alguns minutos).
notify pgrst, 'reload schema';

select 'ok: cartoes, favoritas e apagar para mim' as resultado;
