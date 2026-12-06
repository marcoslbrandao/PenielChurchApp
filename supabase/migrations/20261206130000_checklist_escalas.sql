-- 06/12/2026: Checklist por area de escala (pedido do Marcos).
-- Aba "Checklist" em Escalas, ao lado de Minha escala e Escala Geral.
--  * Ve: admin, qualquer lider de area e qualquer voluntario de escala
--    (todas as areas, nao so a sua).
--  * Edita os itens: lider da area ou admin.
--  * Marca no dia: quem esta escalado na area naquela data, o lider ou o admin.
--  * A lista "zera" sozinha: cada marcacao e gravada com a data do culto.
-- Pode rodar de novo sem problema (a 1a parte ja foi rodada a mao em 06/12).

create table if not exists public.checklist_itens (
  id uuid primary key default gen_random_uuid(),
  area_id uuid not null references public.escala_areas(id) on delete cascade,
  momento text not null check (momento in ('antes','durante','depois')),
  titulo text not null,
  detalhe text,
  horario text,
  ordem int not null default 0,
  ativo boolean not null default true,
  criado_por uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists checklist_itens_area_idx on public.checklist_itens(area_id);

create table if not exists public.checklist_marcacoes (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.checklist_itens(id) on delete cascade,
  data date not null,
  marcado_por uuid not null references public.profiles(id) default auth.uid(),
  marcado_em timestamptz not null default now(),
  unique (item_id, data)
);
create index if not exists checklist_marcacoes_data_idx on public.checklist_marcacoes(data);

-- ─── Permissoes ────────────────────────────────────────────────────────────
create or replace function public.checklist_is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.checklist_is_lider(p_area uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from escala_area_lideres
                 where area_id = p_area and profile_id = auth.uid());
$$;

create or replace function public.checklist_pode_ver()
returns boolean language sql stable security definer set search_path = public as $$
  select checklist_is_admin()
      or exists (select 1 from escala_area_lideres where profile_id = auth.uid())
      or exists (select 1 from escala_area_voluntarios v
                 join members m on m.id = v.membro_id
                 where m.profile_id = auth.uid());
$$;

create or replace function public.checklist_pode_marcar_area(p_area uuid, p_data date)
returns boolean language sql stable security definer set search_path = public as $$
  select checklist_is_admin()
      or checklist_is_lider(p_area)
      or exists (select 1 from escala_designacoes d
                 join members m on m.id = d.membro_id
                 where d.area_id = p_area and d.data = p_data
                   and m.profile_id = auth.uid());
$$;

create or replace function public.checklist_pode_marcar(p_item uuid, p_data date)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from checklist_itens i
                 where i.id = p_item and checklist_pode_marcar_area(i.area_id, p_data));
$$;

grant execute on function public.checklist_is_admin(), public.checklist_is_lider(uuid),
  public.checklist_pode_ver(), public.checklist_pode_marcar_area(uuid, date),
  public.checklist_pode_marcar(uuid, date) to authenticated;

-- ─── RLS ───────────────────────────────────────────────────────────────────
alter table public.checklist_itens enable row level security;
alter table public.checklist_marcacoes enable row level security;

drop policy if exists "checklist_itens_ver" on public.checklist_itens;
drop policy if exists "checklist_itens_criar" on public.checklist_itens;
drop policy if exists "checklist_itens_editar" on public.checklist_itens;
drop policy if exists "checklist_itens_apagar" on public.checklist_itens;
drop policy if exists "checklist_marcacoes_ver" on public.checklist_marcacoes;
drop policy if exists "checklist_marcacoes_marcar" on public.checklist_marcacoes;
drop policy if exists "checklist_marcacoes_desmarcar" on public.checklist_marcacoes;

create policy "checklist_itens_ver" on public.checklist_itens
  for select to authenticated using (checklist_pode_ver());
create policy "checklist_itens_criar" on public.checklist_itens
  for insert to authenticated with check (checklist_is_admin() or checklist_is_lider(area_id));
create policy "checklist_itens_editar" on public.checklist_itens
  for update to authenticated using (checklist_is_admin() or checklist_is_lider(area_id))
  with check (checklist_is_admin() or checklist_is_lider(area_id));
create policy "checklist_itens_apagar" on public.checklist_itens
  for delete to authenticated using (checklist_is_admin() or checklist_is_lider(area_id));

create policy "checklist_marcacoes_ver" on public.checklist_marcacoes
  for select to authenticated using (checklist_pode_ver());
create policy "checklist_marcacoes_marcar" on public.checklist_marcacoes
  for insert to authenticated
  with check (marcado_por = auth.uid() and checklist_pode_marcar(item_id, data));
create policy "checklist_marcacoes_desmarcar" on public.checklist_marcacoes
  for delete to authenticated using (checklist_pode_marcar(item_id, data));

-- ─── RPCs da tela ──────────────────────────────────────────────────────────
-- Cards da aba: todas as areas, com o progresso do dia e o que eu posso fazer.
-- (escala_areas/escala_area_lideres podem estar fechadas pela RLS; a RPC
-- checa a permissao aqui dentro, mesmo padrao de escala_proximas_designacoes.)
create or replace function public.checklist_areas(p_data date)
returns table (id uuid, nome text, total int, feitos int, pode_editar boolean, pode_marcar boolean)
language sql stable security definer set search_path = public as $$
  select a.id, a.nome,
         (select count(*)::int from checklist_itens i where i.area_id = a.id and i.ativo),
         (select count(*)::int from checklist_marcacoes c
            join checklist_itens i on i.id = c.item_id
           where i.area_id = a.id and i.ativo and c.data = p_data),
         checklist_is_admin() or checklist_is_lider(a.id),
         checklist_pode_marcar_area(a.id, p_data)
  from escala_areas a
  where checklist_pode_ver()
  order by a.nome;
$$;

-- Itens de uma area num dia, com quem marcou (primeiro nome + sobrenome).
create or replace function public.checklist_do_dia(p_area uuid, p_data date)
returns table (
  id uuid, momento text, titulo text, detalhe text, horario text, ordem int,
  marcado boolean, marcador_nome text, marcador_sobrenome text, marcado_em timestamptz
)
language sql stable security definer set search_path = public as $$
  select i.id, i.momento, i.titulo, i.detalhe, i.horario, i.ordem,
         c.id is not null,
         coalesce(m.nome, p.full_name), m.sobrenome, c.marcado_em
  from checklist_itens i
  left join checklist_marcacoes c on c.item_id = i.id and c.data = p_data
  left join profiles p on p.id = c.marcado_por
  left join lateral (select mm.nome, mm.sobrenome from members mm
                     where mm.profile_id = c.marcado_por limit 1) m on true
  where checklist_pode_ver() and i.area_id = p_area and i.ativo
  order by case i.momento when 'antes' then 1 when 'durante' then 2 else 3 end,
           i.ordem, i.created_at;
$$;

revoke all on function public.checklist_areas(date) from public;
revoke all on function public.checklist_do_dia(uuid, date) from public;
grant execute on function public.checklist_areas(date) to authenticated;
grant execute on function public.checklist_do_dia(uuid, date) to authenticated;
