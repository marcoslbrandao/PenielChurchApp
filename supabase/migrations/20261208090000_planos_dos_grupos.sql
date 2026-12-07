-- Planos de leitura dos grupos (07/12/2026). Decisoes do Marcos:
--  - Lider do grupo (e Admin) cria plano tematico do grupo, na aba Biblia.
--  - "So o grupo" (padrao) ou "Aberto a todos" (aparece para a igreja com o
--    selo do grupo).
--  - O lider publica direto, sem aprovacao do Admin.
--  - Ao publicar, sai um aviso no mural do grupo (com push para o grupo).

alter table public.planos_leitura
  add column if not exists grupo    text,
  add column if not exists so_grupo boolean not null default false;

-- Quem ve um plano: publicado e (da igreja, aberto, ou eu sou do grupo);
-- rascunho so Admin e lideres do grupo.
create or replace function public.plano_visivel(p_ativo boolean, p_grupo text, p_so_grupo boolean)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.is_admin()
      or (p_grupo is not null and public.is_grupo_leader(p_grupo))
      or (p_ativo and (p_grupo is null or not p_so_grupo or public.tem_acesso_grupo(p_grupo)))
$$;

create or replace function public.plano_posso_editar(p_grupo text)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.is_admin() or (p_grupo is not null and public.is_grupo_leader(p_grupo))
$$;

drop policy if exists "todos veem planos ativos" on public.planos_leitura;
create policy "todos veem planos ativos" on public.planos_leitura
  for select using (public.plano_visivel(ativo, grupo, so_grupo));
drop policy if exists "todos veem dias de planos ativos" on public.planos_leitura_dias;
create policy "todos veem dias de planos ativos" on public.planos_leitura_dias
  for select using (exists (select 1 from public.planos_leitura p
                             where p.id = plano_id and public.plano_visivel(p.ativo, p.grupo, p.so_grupo)));

-- Grupos em que a pessoa pode criar plano (Admin: 'igreja' e todos os grupos).
create or replace function public.planos_posso_criar()
returns jsonb language sql stable security definer set search_path = public
as $$
  select case when public.is_admin()
    then jsonb_build_array('igreja') || coalesce((select jsonb_agg(g order by g) from (
           select grupo as g from public.group_leaders union select grupo from public.grupo_membros) x), '[]'::jsonb)
    else coalesce((select jsonb_agg(distinct grupo order by grupo) from public.group_leaders where profile_id = auth.uid()), '[]'::jsonb)
  end
$$;

create or replace function public.planos_catalogo()
returns jsonb language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'titulo', p.titulo, 'descricao', p.descricao, 'dias', p.dias,
      'tipo', p.tipo, 'da_igreja', p.da_igreja, 'ativo', p.ativo,
      'grupo', p.grupo, 'so_grupo', p.so_grupo,
      'pode_editar', p.tipo = 'tematico' and public.plano_posso_editar(p.grupo),
      'do_meu_grupo', p.grupo is not null and public.tem_acesso_grupo(p.grupo),
      'leitores', (select count(*) from public.planos_progresso g
                    where g.plano_id = p.id and g.ativo
                      and g.atualizado_em > now() - interval '14 days'),
      'meu_dia', (select g.dia_atual from public.planos_progresso g
                   where g.plano_id = p.id and g.user_id = auth.uid())
    ) order by p.da_igreja desc, p.ativo desc, p.ordem, p.titulo), '[]'::jsonb)
  from public.planos_leitura p
  where public.plano_visivel(p.ativo, p.grupo, p.so_grupo)
$$;

create or replace function public.plano_escolher(p_plano text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare r public.planos_progresso;
begin
  if auth.uid() is null then raise exception 'login necessario'; end if;
  if not exists (select 1 from public.planos_leitura
                  where id = p_plano and public.plano_visivel(ativo, grupo, so_grupo)) then
    raise exception 'plano inexistente';
  end if;
  update public.planos_progresso set ativo = false where user_id = auth.uid() and ativo and plano_id <> p_plano;
  insert into public.planos_progresso (user_id, plano_id, ativo) values (auth.uid(), p_plano, true)
    on conflict (user_id, plano_id) do update set ativo = true, atualizado_em = now()
    returning * into r;
  return public.plano_json(r);
end $$;

-- Aviso no mural do grupo: origem 'plano'.
do $$
declare r record;
begin
  for r in select conname from pg_constraint
            where conrelid = 'public.avisos'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) ilike '%origem%'
  loop
    execute format('alter table public.avisos drop constraint %I', r.conname);
  end loop;
end $$;
alter table public.avisos add constraint avisos_origem_check
  check (origem is null or origem in ('devocional', 'short', 'material', 'evento', 'chat', 'plano'));

-- Salvar plano tematico com grupo e visibilidade. p_grupo null = da igreja (so Admin).
create or replace function public.plano_salvar_tematico(
  p_id text, p_titulo text, p_descricao text, p_dias int, p_ativo boolean, p_dias_json jsonb,
  p_grupo text, p_so_grupo boolean)
returns text language plpgsql security definer set search_path = public
as $$
declare
  v_id text := p_id; v_base text; v_n int := 1; d jsonb;
  v_grupo text := nullif(btrim(coalesce(p_grupo, '')), '');
  v_so boolean := v_grupo is not null and coalesce(p_so_grupo, true);
  v_antes public.planos_leitura;
begin
  if not public.plano_posso_editar(v_grupo) then raise exception 'sem permissao'; end if;
  if p_dias is null or p_dias < 1 or p_dias > 400 then raise exception 'dias invalidos'; end if;

  if v_id is null then
    v_base := left(trim(both '-' from regexp_replace(lower(
      translate(btrim(p_titulo), 'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
                                 'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN')),
      '[^a-z0-9]+', '-', 'g')), 50);
    if char_length(v_base) < 2 then v_base := 'plano'; end if;
    v_id := v_base;
    while exists (select 1 from public.planos_leitura where id = v_id) loop
      v_n := v_n + 1; v_id := v_base || '-' || v_n;
    end loop;
    insert into public.planos_leitura (id, titulo, descricao, dias, tipo, ordem, ativo, criado_por, grupo, so_grupo)
    values (v_id, btrim(p_titulo), nullif(btrim(coalesce(p_descricao, '')), ''), p_dias, 'tematico', 5,
            coalesce(p_ativo, false), auth.uid(), v_grupo, v_so);
  else
    select * into v_antes from public.planos_leitura where id = v_id and tipo = 'tematico';
    if v_antes.id is null then raise exception 'so planos tematicos podem ser editados'; end if;
    -- O lider so mexe nos planos do proprio grupo.
    if not public.plano_posso_editar(v_antes.grupo) then raise exception 'sem permissao'; end if;
    update public.planos_leitura
       set titulo = btrim(p_titulo), descricao = nullif(btrim(coalesce(p_descricao, '')), ''),
           dias = p_dias, ativo = coalesce(p_ativo, false), grupo = v_grupo, so_grupo = v_so,
           da_igreja = case when coalesce(p_ativo, false) and not v_so then da_igreja else false end
     where id = v_id;
  end if;

  delete from public.planos_leitura_dias where plano_id = v_id;
  for d in select * from jsonb_array_elements(coalesce(p_dias_json, '[]'::jsonb)) loop
    if (d ->> 'dia')::int between 1 and p_dias then
      insert into public.planos_leitura_dias (plano_id, dia, trechos, texto)
      values (v_id, (d ->> 'dia')::int, coalesce(d -> 'trechos', '[]'::jsonb),
              nullif(btrim(coalesce(d ->> 'texto', '')), ''))
      on conflict (plano_id, dia) do update set trechos = excluded.trechos, texto = excluded.texto;
    end if;
  end loop;
  update public.planos_progresso set dia_atual = p_dias + 1 where plano_id = v_id and dia_atual > p_dias + 1;

  -- Acabou de ser publicado num grupo: aviso no mural do grupo (vira push).
  if coalesce(p_ativo, false) and v_grupo is not null and coalesce(v_antes.ativo, false) = false then
    insert into public.avisos (titulo, texto, tipo, data, grupo, apenas_membros, origem)
    values ('Novo plano de leitura: ' || btrim(p_titulo),
            coalesce(nullif(btrim(coalesce(p_descricao, '')), ''), p_dias || ' dias de leitura. Comece hoje na aba Bíblia!'),
            'geral', now(), v_grupo, false, 'plano');
  end if;
  return v_id;
end $$;

create or replace function public.plano_excluir_tematico(p_id text)
returns void language plpgsql security definer set search_path = public
as $$
declare v_grupo text;
begin
  select grupo into v_grupo from public.planos_leitura where id = p_id and tipo = 'tematico';
  if not found then return; end if;
  if not public.plano_posso_editar(v_grupo) then raise exception 'sem permissao'; end if;
  delete from public.planos_leitura where id = p_id and tipo = 'tematico';
end $$;

-- Plano da igreja: so um plano aberto (nao "so o grupo").
create or replace function public.plano_definir_da_igreja(p_plano text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'sem permissao'; end if;
  update public.planos_leitura set da_igreja = false where da_igreja;
  if p_plano is not null then
    update public.planos_leitura set da_igreja = true where id = p_plano and ativo and not so_grupo;
  end if;
end $$;

revoke execute on function public.plano_salvar_tematico(text, text, text, int, boolean, jsonb, text, boolean),
  public.planos_posso_criar() from public, anon;
grant execute on function public.plano_salvar_tematico(text, text, text, int, boolean, jsonb, text, boolean),
  public.planos_posso_criar() to authenticated;
