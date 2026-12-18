-- ============================================================================
-- Peniel Kids: check-in, chamar o responsável e retirada (18/12/2026)
-- Pedido do Marcos (lista de 12/11, retomado em 18/12). Fluxo da salinha:
--   1. A equipe do Ministério Infantil (admin, líderes e participantes do
--      grupo 'infantil') faz o check-in da criança no app. O responsável
--      recebe um push com o CÓDIGO DE RETIRADA (3 números).
--   2. Durante o culto, a equipe pode CHAMAR o responsável: push no canal
--      'kids-alerta' (som próprio, vibração longa, passa pelo modo Foco no
--      iPhone — já no app desde a 1.5.3). O responsável toca "Estou indo" e
--      a equipe vê na hora.
--   3. Na saída, a equipe confere o código que o responsável mostra no app e
--      faz o check-out. O responsável recebe a confirmação.
-- Ninguém escreve direto na tabela: tudo passa pelas funções abaixo.
-- ============================================================================

create table if not exists public.kids_presencas (
  id               uuid primary key default gen_random_uuid(),
  crianca_id       uuid not null references public.members(id) on delete cascade,
  dia              date not null default (now() at time zone 'Europe/London')::date,
  codigo           text not null check (codigo ~ '^[0-9]{3}$'),
  entrada_em       timestamptz not null default now(),
  entrada_por      uuid references auth.users(id) on delete set null,
  saida_em         timestamptz,
  saida_por        uuid references auth.users(id) on delete set null,
  chamadas         int not null default 0,
  ultima_chamada_em timestamptz,
  ultimo_motivo    text check (ultimo_motivo is null or char_length(ultimo_motivo) <= 140),
  resposta         text check (resposta is null or resposta in ('indo')),
  resposta_em      timestamptz,
  unique (crianca_id, dia)
);
create index if not exists kids_presencas_dia_idx on public.kids_presencas (dia);
alter table public.kids_presencas enable row level security;

-- Equipe da salinha = quem entra no grupo 'infantil'.
create or replace function public.kids_sou_equipe()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and public.tem_acesso_grupo('infantil');
$$;
revoke all on function public.kids_sou_equipe() from public, anon;
grant execute on function public.kids_sou_equipe() to authenticated;

drop policy if exists "kids presencas: equipe ou responsavel" on public.kids_presencas;
create policy "kids presencas: equipe ou responsavel"
  on public.kids_presencas for select to authenticated
  using (
    public.kids_sou_equipe()
    or exists (select 1 from public.members c
                where c.id = crianca_id and c.responsavel_id is not null
                  and c.responsavel_id = public.meu_member_id())
  );

-- Push para o responsável da criança (todos os aparelhos dele).
create or replace function public.kids_push_responsavel(p_crianca uuid, p_titulo text, p_corpo text, p_alerta boolean)
returns void
language plpgsql
security definer
set search_path = public, net
as $$
declare v_msgs jsonb;
begin
  select jsonb_agg(jsonb_build_object(
           'to', t.token,
           'title', p_titulo,
           'body', left(p_corpo, 180),
           'sound', case when p_alerta then 'alerta_kids.wav' else 'default' end,
           'priority', 'high',
           'channelId', case when p_alerta then 'kids-alerta' else 'default' end,
           'interruptionLevel', case when p_alerta then 'time-sensitive' else 'active' end,
           'data', jsonb_build_object('type', 'kids', 'id', p_crianca)))
    into v_msgs
    from (select distinct pt.token
            from public.members c
            join public.members r on r.id = c.responsavel_id
            join public.push_tokens pt on pt.user_id = r.profile_id
           where c.id = p_crianca) t;
  if v_msgs is not null then
    perform net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      body := v_msgs,
      headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
      timeout_milliseconds := 15000);
  end if;
exception when others then
  null; -- push nunca derruba o check-in
end;
$$;
revoke all on function public.kids_push_responsavel(uuid, text, text, boolean) from public, anon, authenticated;

-- Push para a equipe da salinha (quando o responsável toca "Estou indo").
create or replace function public.kids_push_equipe(p_titulo text, p_corpo text)
returns void
language plpgsql
security definer
set search_path = public, net
as $$
declare v_msgs jsonb;
begin
  select jsonb_agg(jsonb_build_object(
           'to', t.token, 'title', p_titulo, 'body', left(p_corpo, 180),
           'sound', 'default', 'priority', 'high', 'channelId', 'default',
           'data', jsonb_build_object('type', 'kids')))
    into v_msgs
    from (select distinct pt.token
            from public.push_tokens pt
           where pt.user_id in (
             select gm_user from (
               select p.id as gm_user from public.profiles p where p.role = 'admin'
               union select gl.profile_id from public.group_leaders gl where gl.grupo = 'infantil'
               union select m.profile_id from public.grupo_membros g join public.members m on m.id = g.membro_id
                      where g.grupo = 'infantil' and m.profile_id is not null
             ) e)) t;
  if v_msgs is not null then
    perform net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      body := v_msgs,
      headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
      timeout_milliseconds := 15000);
  end if;
exception when others then
  null;
end;
$$;
revoke all on function public.kids_push_equipe(text, text) from public, anon, authenticated;

-- Lista da salinha HOJE, para a equipe: todas as crianças (até 12 anos) com
-- a situação de hoje. O código NÃO vem aqui: quem confere é o servidor.
create or replace function public.kids_sala_hoje()
returns table (
  crianca_id uuid, nome text, sobrenome text, data_nascimento date,
  alergias text, necessidades_especiais text, responsavel_nome text,
  autoriza_fotos boolean, entrada_em timestamptz, saida_em timestamptz,
  chamadas int, ultima_chamada_em timestamptz, ultimo_motivo text,
  resposta text, resposta_em timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select c.id, c.nome, coalesce(c.sobrenome, ''), c.data_nascimento,
         c.alergias, c.necessidades_especiais,
         coalesce(r.nome || coalesce(' ' || r.sobrenome, ''), ''),
         c.autoriza_fotos,
         k.entrada_em, k.saida_em, coalesce(k.chamadas, 0), k.ultima_chamada_em, k.ultimo_motivo,
         k.resposta, k.resposta_em
    from public.members c
    join public.members r on r.id = c.responsavel_id
    left join public.kids_presencas k
      on k.crianca_id = c.id and k.dia = (now() at time zone 'Europe/London')::date
   where public.kids_sou_equipe()
     and (c.data_nascimento is null or c.data_nascimento > (current_date - interval '13 years'))
   order by (k.entrada_em is not null and k.saida_em is null) desc, c.nome;
$$;
revoke all on function public.kids_sala_hoje() from public, anon;
grant execute on function public.kids_sala_hoje() to authenticated;

create or replace function public.kids_checkin(p_crianca uuid)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare v_nome text; v_codigo text; v_dia date := (now() at time zone 'Europe/London')::date;
begin
  if not public.kids_sou_equipe() then raise exception 'peniel_sem_acesso'; end if;
  select c.nome into v_nome from public.members c where c.id = p_crianca and c.responsavel_id is not null;
  if v_nome is null then raise exception 'peniel_crianca_nao_encontrada'; end if;
  v_codigo := lpad((floor(random() * 1000))::int::text, 3, '0');
  insert into public.kids_presencas (crianca_id, dia, codigo, entrada_por)
  values (p_crianca, v_dia, v_codigo, auth.uid())
  on conflict (crianca_id, dia) do update
    set entrada_em = now(), entrada_por = auth.uid(), saida_em = null, saida_por = null,
        codigo = excluded.codigo, chamadas = 0, ultima_chamada_em = null, ultimo_motivo = null,
        resposta = null, resposta_em = null;
  perform public.kids_push_responsavel(p_crianca,
    '✅ Peniel Kids',
    v_nome || ' entrou na salinha. Código de retirada: ' || v_codigo || '.', false);
  return 'ok';
end;
$$;
revoke all on function public.kids_checkin(uuid) from public, anon;
grant execute on function public.kids_checkin(uuid) to authenticated;

create or replace function public.kids_chamar_responsavel(p_crianca uuid, p_motivo text default null)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare v_nome text; v_motivo text := nullif(left(btrim(coalesce(p_motivo, '')), 140), '');
begin
  if not public.kids_sou_equipe() then raise exception 'peniel_sem_acesso'; end if;
  update public.kids_presencas k
     set chamadas = chamadas + 1, ultima_chamada_em = now(), ultimo_motivo = v_motivo,
         resposta = null, resposta_em = null
   where k.crianca_id = p_crianca and k.dia = (now() at time zone 'Europe/London')::date and k.saida_em is null;
  if not found then raise exception 'peniel_sem_checkin'; end if;
  select c.nome into v_nome from public.members c where c.id = p_crianca;
  perform public.kids_push_responsavel(p_crianca,
    '🔔 Peniel Kids — venha à salinha',
    v_nome || ' precisa de você agora.' || coalesce(' ' || v_motivo, ''), true);
  return 'ok';
end;
$$;
revoke all on function public.kids_chamar_responsavel(uuid, text) from public, anon;
grant execute on function public.kids_chamar_responsavel(uuid, text) to authenticated;

-- O responsável responde à chamada ("Estou indo").
create or replace function public.kids_estou_indo(p_crianca uuid)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare v_nome text; v_resp text;
begin
  select c.nome, coalesce(r.nome, '') into v_nome, v_resp
    from public.members c join public.members r on r.id = c.responsavel_id
   where c.id = p_crianca and c.responsavel_id = public.meu_member_id();
  if v_nome is null then raise exception 'peniel_sem_acesso'; end if;
  update public.kids_presencas k set resposta = 'indo', resposta_em = now()
   where k.crianca_id = p_crianca and k.dia = (now() at time zone 'Europe/London')::date
     and k.saida_em is null and k.ultima_chamada_em is not null;
  if not found then raise exception 'peniel_sem_chamada'; end if;
  perform public.kids_push_equipe('👍 Peniel Kids', v_resp || ' está indo buscar ' || v_nome || '.');
  return 'ok';
end;
$$;
revoke all on function public.kids_estou_indo(uuid) from public, anon;
grant execute on function public.kids_estou_indo(uuid) to authenticated;

-- Retirada: a equipe digita o código que o responsável mostra no app.
create or replace function public.kids_checkout(p_crianca uuid, p_codigo text)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare v_nome text; v_ok boolean;
begin
  if not public.kids_sou_equipe() then raise exception 'peniel_sem_acesso'; end if;
  select (k.codigo = btrim(coalesce(p_codigo, ''))) into v_ok
    from public.kids_presencas k
   where k.crianca_id = p_crianca and k.dia = (now() at time zone 'Europe/London')::date and k.saida_em is null;
  if v_ok is null then raise exception 'peniel_sem_checkin'; end if;
  if not v_ok then return 'codigo_errado'; end if;
  update public.kids_presencas k set saida_em = now(), saida_por = auth.uid()
   where k.crianca_id = p_crianca and k.dia = (now() at time zone 'Europe/London')::date and k.saida_em is null;
  select c.nome into v_nome from public.members c where c.id = p_crianca;
  perform public.kids_push_responsavel(p_crianca, '👋 Peniel Kids',
    v_nome || ' saiu da salinha às ' || to_char(now() at time zone 'Europe/London', 'HH24:MI') || '.', false);
  return 'ok';
end;
$$;
revoke all on function public.kids_checkout(uuid, text) from public, anon;
grant execute on function public.kids_checkout(uuid, text) to authenticated;

-- Para o responsável: os filhos que estão na salinha hoje, COM o código.
create or replace function public.kids_meus_na_sala()
returns table (crianca_id uuid, nome text, codigo text, entrada_em timestamptz, saida_em timestamptz,
               ultima_chamada_em timestamptz, ultimo_motivo text, resposta text)
language sql
stable
security definer
set search_path = public
as $$
  select c.id, c.nome, k.codigo, k.entrada_em, k.saida_em, k.ultima_chamada_em, k.ultimo_motivo, k.resposta
    from public.kids_presencas k
    join public.members c on c.id = k.crianca_id
   where c.responsavel_id is not null
     and c.responsavel_id = public.meu_member_id()
     and k.dia = (now() at time zone 'Europe/London')::date
   order by k.entrada_em;
$$;
revoke all on function public.kids_meus_na_sala() from public, anon;
grant execute on function public.kids_meus_na_sala() to authenticated;

do $$
begin
  execute 'alter publication supabase_realtime add table public.kids_presencas';
exception when duplicate_object then null;
end $$;
