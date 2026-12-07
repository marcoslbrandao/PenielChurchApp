-- Varios planos de leitura (07/12/2026).
--  planos_leitura       catalogo (os do app + os tematicos que o Admin criar)
--  planos_leitura_dias  leituras dos planos tematicos (os "gerados" sao
--                       calculados no app, em lib/planosLeitura.ts)
--  planos_progresso     progresso de cada pessoa; um plano ativo por vez
-- Regras iguais as do plano dos Salmos: uma leitura por dia (data de
-- Londres), sequencia de dias seguidos e desfazer no mesmo dia.

create table if not exists public.planos_leitura (
  id          text primary key check (id ~ '^[a-z0-9-]{2,60}$'),
  titulo      text not null check (char_length(btrim(titulo)) between 1 and 80),
  descricao   text check (descricao is null or char_length(descricao) <= 400),
  dias        int  not null check (dias between 1 and 400),
  tipo        text not null default 'tematico' check (tipo in ('gerado', 'tematico')),
  ordem       int  not null default 100,
  ativo       boolean not null default true,
  da_igreja   boolean not null default false,
  criado_por  uuid references auth.users(id) on delete set null,
  criado_em   timestamptz not null default now()
);
create unique index if not exists planos_leitura_um_da_igreja
  on public.planos_leitura (da_igreja) where da_igreja;

alter table public.planos_leitura enable row level security;
drop policy if exists "todos veem planos ativos" on public.planos_leitura;
create policy "todos veem planos ativos" on public.planos_leitura
  for select using (ativo or public.is_admin());
drop policy if exists "admin gerencia planos" on public.planos_leitura;
create policy "admin gerencia planos" on public.planos_leitura
  for all using (public.is_admin()) with check (public.is_admin());

create table if not exists public.planos_leitura_dias (
  plano_id text not null references public.planos_leitura(id) on delete cascade,
  dia      int  not null check (dia >= 1),
  trechos  jsonb not null default '[]'::jsonb,   -- [{livro, de, ate}]
  texto    text check (texto is null or char_length(texto) <= 5000),
  primary key (plano_id, dia)
);
alter table public.planos_leitura_dias enable row level security;
drop policy if exists "todos veem dias de planos ativos" on public.planos_leitura_dias;
create policy "todos veem dias de planos ativos" on public.planos_leitura_dias
  for select using (exists (select 1 from public.planos_leitura p
                             where p.id = plano_id and (p.ativo or public.is_admin())));
drop policy if exists "admin gerencia dias" on public.planos_leitura_dias;
create policy "admin gerencia dias" on public.planos_leitura_dias
  for all using (public.is_admin()) with check (public.is_admin());

create table if not exists public.planos_progresso (
  user_id            uuid not null references auth.users(id) on delete cascade,
  plano_id           text not null references public.planos_leitura(id) on delete cascade,
  dia_atual          int  not null default 1 check (dia_atual >= 1),
  ultima_leitura     date,
  leitura_anterior   date,
  sequencia          int  not null default 0,
  sequencia_anterior int  not null default 0,
  ativo              boolean not null default true,
  iniciado_em        timestamptz not null default now(),
  atualizado_em      timestamptz not null default now(),
  primary key (user_id, plano_id)
);
create unique index if not exists planos_progresso_um_ativo
  on public.planos_progresso (user_id) where ativo;
alter table public.planos_progresso enable row level security;
drop policy if exists "usuario ve seu progresso" on public.planos_progresso;
create policy "usuario ve seu progresso" on public.planos_progresso
  for select using (auth.uid() = user_id);
-- Escrita so pelas RPCs abaixo (security definer).

-- Catalogo inicial (os titulos aparecem traduzidos no app pelo id).
insert into public.planos_leitura (id, titulo, descricao, dias, tipo, ordem) values
  ('salmos-30',        '30 dias com os Salmos',        'Um Salmo escolhido por dia.',                          30,  'gerado', 10),
  ('proverbios-31',    'Provérbios em 31 dias',        'Um capítulo de Provérbios por dia.',                    31,  'gerado', 20),
  ('evangelhos-40',    'Evangelhos em 40 dias',        'Mateus, Marcos, Lucas e João, 2 a 3 capítulos por dia.', 40,  'gerado', 30),
  ('salmos-150',       'Salmos em 150 dias',           'Todos os Salmos, um por dia.',                          150, 'gerado', 40),
  ('nt-90',            'Novo Testamento em 90 dias',   'O Novo Testamento inteiro, cerca de 3 capítulos por dia.', 90, 'gerado', 50),
  ('nt-260',           'Novo Testamento em 1 ano',     'Um capítulo por dia, 5 dias por semana.',               260, 'gerado', 60),
  ('biblia-365',       'Bíblia em 1 ano',              'De Gênesis a Apocalipse, 3 a 4 capítulos por dia.',     365, 'gerado', 70),
  ('biblia-365-at-nt', 'Bíblia em 1 ano: AT + NT',     'Todo dia um trecho do Antigo e um do Novo Testamento.', 365, 'gerado', 80)
on conflict (id) do nothing;

-- Quem ja estava no plano dos Salmos continua de onde parou.
insert into public.planos_progresso
  (user_id, plano_id, dia_atual, ultima_leitura, leitura_anterior, sequencia, sequencia_anterior, ativo, atualizado_em)
select user_id, 'salmos-30', least(dia_atual, 31), ultima_leitura, leitura_anterior, sequencia, sequencia_anterior, true, atualizado_em
  from public.reading_plan_progress
 where dia_atual > 1 or ultima_leitura is not null
on conflict (user_id, plano_id) do nothing;

-- ── RPCs ──────────────────────────────────────────────────────────────────
create or replace function public.plano_json(r public.planos_progresso)
returns jsonb language sql stable security definer set search_path = public
as $$
  select case when r.plano_id is null then null else jsonb_build_object(
    'plano_id',     r.plano_id,
    'dia_atual',    r.dia_atual,
    'total',        (select dias from public.planos_leitura where id = r.plano_id),
    'lido_hoje',    coalesce(r.ultima_leitura = public.plano_salmos_hoje(), false),
    'sequencia',    case when r.ultima_leitura >= public.plano_salmos_hoje() - 1 then r.sequencia else 0 end,
    'dias_sem_ler', case when r.ultima_leitura is null then null else public.plano_salmos_hoje() - r.ultima_leitura end
  ) end
$$;

-- Plano ativo da pessoa (null = nenhum).
create or replace function public.plano_estado()
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare r public.planos_progresso;
begin
  select * into r from public.planos_progresso where user_id = auth.uid() and ativo;
  return public.plano_json(r);
end $$;

-- Catalogo com quantos estao lendo cada plano (ativos nos ultimos 14 dias)
-- e o dia em que a pessoa parou em cada um.
create or replace function public.planos_catalogo()
returns jsonb language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'titulo', p.titulo, 'descricao', p.descricao, 'dias', p.dias,
      'tipo', p.tipo, 'da_igreja', p.da_igreja,
      'leitores', (select count(*) from public.planos_progresso g
                    where g.plano_id = p.id and g.ativo
                      and g.atualizado_em > now() - interval '14 days'),
      'meu_dia', (select g.dia_atual from public.planos_progresso g
                   where g.plano_id = p.id and g.user_id = auth.uid())
    ) order by p.da_igreja desc, p.ordem, p.titulo), '[]'::jsonb)
  from public.planos_leitura p
  where p.ativo
$$;

-- Escolhe (ou volta para) um plano; o progresso de cada plano fica guardado.
create or replace function public.plano_escolher(p_plano text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare r public.planos_progresso;
begin
  if auth.uid() is null then raise exception 'login necessario'; end if;
  if not exists (select 1 from public.planos_leitura where id = p_plano and ativo) then
    raise exception 'plano inexistente';
  end if;
  update public.planos_progresso set ativo = false where user_id = auth.uid() and ativo and plano_id <> p_plano;
  insert into public.planos_progresso (user_id, plano_id, ativo) values (auth.uid(), p_plano, true)
    on conflict (user_id, plano_id) do update set ativo = true, atualizado_em = now()
    returning * into r;
  return public.plano_json(r);
end $$;

create or replace function public.plano_parar()
returns jsonb language plpgsql security definer set search_path = public
as $$
begin
  update public.planos_progresso set ativo = false where user_id = auth.uid() and ativo;
  return null;
end $$;

create or replace function public.plano_marcar()
returns jsonb language plpgsql security definer set search_path = public
as $$
declare r public.planos_progresso; v_total int; hoje date := public.plano_salmos_hoje();
begin
  select * into r from public.planos_progresso where user_id = auth.uid() and ativo for update;
  if not found then return null; end if;
  select dias into v_total from public.planos_leitura where id = r.plano_id;
  if r.dia_atual <= v_total and r.ultima_leitura is distinct from hoje then
    update public.planos_progresso
       set dia_atual = dia_atual + 1,
           leitura_anterior = ultima_leitura, sequencia_anterior = sequencia,
           sequencia = case when ultima_leitura = hoje - 1 then sequencia + 1 else 1 end,
           ultima_leitura = hoje, atualizado_em = now()
     where user_id = r.user_id and plano_id = r.plano_id
     returning * into r;
  end if;
  return public.plano_json(r);
end $$;

create or replace function public.plano_desfazer()
returns jsonb language plpgsql security definer set search_path = public
as $$
declare r public.planos_progresso;
begin
  select * into r from public.planos_progresso where user_id = auth.uid() and ativo for update;
  if not found then return null; end if;
  if r.dia_atual > 1 and r.ultima_leitura = public.plano_salmos_hoje() then
    update public.planos_progresso
       set dia_atual = dia_atual - 1,
           ultima_leitura = leitura_anterior, leitura_anterior = null,
           sequencia = sequencia_anterior, sequencia_anterior = 0,
           atualizado_em = now()
     where user_id = r.user_id and plano_id = r.plano_id
     returning * into r;
  end if;
  return public.plano_json(r);
end $$;

create or replace function public.plano_reiniciar()
returns jsonb language plpgsql security definer set search_path = public
as $$
declare r public.planos_progresso;
begin
  update public.planos_progresso
     set dia_atual = 1, ultima_leitura = null, leitura_anterior = null,
         sequencia = 0, sequencia_anterior = 0, atualizado_em = now()
   where user_id = auth.uid() and ativo
   returning * into r;
  return public.plano_json(r);
end $$;

-- Admin: escolhe o plano da igreja (null tira o destaque).
create or replace function public.plano_definir_da_igreja(p_plano text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'sem permissao'; end if;
  update public.planos_leitura set da_igreja = false where da_igreja;
  if p_plano is not null then
    update public.planos_leitura set da_igreja = true where id = p_plano;
  end if;
end $$;

revoke execute on function public.plano_json(public.planos_progresso), public.plano_estado(),
  public.planos_catalogo(), public.plano_escolher(text), public.plano_parar(), public.plano_marcar(),
  public.plano_desfazer(), public.plano_reiniciar(), public.plano_definir_da_igreja(text) from public, anon;
grant execute on function public.plano_estado(), public.planos_catalogo(), public.plano_escolher(text),
  public.plano_parar(), public.plano_marcar(), public.plano_desfazer(), public.plano_reiniciar(),
  public.plano_definir_da_igreja(text) to authenticated;
