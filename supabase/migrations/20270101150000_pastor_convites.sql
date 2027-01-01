-- ============================================================================
-- Area do Pastor: convidar, avisar e por no calendario (Marcos, 01/01/2027)
--
-- * O pastor convida os lideres (ou qualquer membro) para um compromisso. Cada
--   convidado recebe a notificacao, ve o compromisso na Agenda > Calendario do
--   app e escolhe o proprio lembrete (comeca em 1 dia antes).
-- * Mudou a data/hora, cancelou ou apagou: os convidados sao avisados.
-- * Opcao "mostrar no calendario da igreja": todos veem, inclusive visitantes.
--   Nunca vale para aconselhamento e visita (trava no banco).
-- * SIGILO: o convidado nunca ve "com quem", anotacoes nem a lista dos outros.
--   Em aconselhamento e visita, nem o titulo: aparece um texto neutro.
--
-- Depende de 20261112120000 (calendario) e 20261112160000 (area do pastor).
-- ============================================================================

-- ─── 1. Colunas e tabela ──────────────────────────────────────────────────
alter table public.pastor_compromissos
  add column if not exists no_calendario boolean not null default false;

alter table public.calendario_datas
  add column if not exists pastor_compromisso_id uuid unique
    references public.pastor_compromissos(id) on delete cascade;

create table if not exists public.pastor_convites (
  compromisso_id      uuid not null references public.pastor_compromissos(id) on delete cascade,
  user_id             uuid not null references public.profiles(id) on delete cascade,
  -- Chave do "adicionar ao calendario do celular" (o iPhone abre sem login).
  token               uuid not null unique default gen_random_uuid(),
  lembrete_min        integer default 1440 check (lembrete_min is null or lembrete_min between 0 and 10080),
  lembrete_enviado_em timestamptz,
  created_at          timestamptz not null default now(),
  primary key (compromisso_id, user_id)
);
create index if not exists pastor_convites_user_idx on public.pastor_convites (user_id);
alter table public.pastor_convites enable row level security;
-- So quem ve o compromisso na Area do Pastor le a lista. O convidado usa as
-- funcoes abaixo. Gravar, so pelas funcoes.
drop policy if exists "pastor: ve os convidados" on public.pastor_convites;
create policy "pastor: ve os convidados" on public.pastor_convites for select
  using (public.eh_pastor()
         and exists (select 1 from public.pastor_compromissos c where c.id = compromisso_id));
revoke all on public.pastor_convites from anon, authenticated;
grant select (compromisso_id, user_id, created_at) on public.pastor_convites to authenticated;

insert into public.calendario_categorias (id, nome, emoji, cor, grupo, ordem)
values ('reuniao', 'Reuniões', '🤝', '#0E9F9A', null, 11)
on conflict (id) do nothing;

-- ─── 2. O que o convidado pode ver ────────────────────────────────────────
create or replace function public.pastor_titulo_convite(p_tipo text, p_titulo text)
returns text language sql immutable as $$
  select case p_tipo when 'aconselhamento' then 'Conversa com o pastor'
                     when 'visita' then 'Visita do pastor'
                     else p_titulo end
$$;
create or replace function public.pastor_texto_convite(p_inicio timestamptz, p_local text)
returns text language sql stable as $$
  select to_char(p_inicio at time zone 'Europe/London', 'DD/MM "às" HH24:MI') || coalesce(' · ' || nullif(btrim(p_local), ''), '')
$$;
revoke all on function public.pastor_titulo_convite(text, text) from public, anon, authenticated;
revoke all on function public.pastor_texto_convite(timestamptz, text) from public, anon, authenticated;

-- ─── 3. Gatilhos do compromisso ───────────────────────────────────────────
-- (Era so o carimbo; agora tambem trava o sigilo no calendario aberto.)
create or replace function public.pastor_compromisso_carimbo()
returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    new.dono := old.dono; new.created_at := old.created_at;
    if new.inicio is distinct from old.inicio or new.lembrete_min is distinct from old.lembrete_min then
      new.lembrete_enviado_em := null;
    end if;
  end if;
  if new.tipo in ('aconselhamento', 'visita') then new.no_calendario := false; end if;
  new.updated_at := now();
  return new;
end $$;

create or replace function public.pastor_compromisso_depois()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record; v_ini timestamp; v_fim timestamp; v_tit text;
begin
  -- Calendario da igreja (todos veem): so titulo, dia, hora e local.
  if new.no_calendario and new.status <> 'cancelado' then
    v_ini := new.inicio at time zone 'Europe/London';
    v_fim := new.fim at time zone 'Europe/London';
    insert into public.calendario_datas
      (pastor_compromisso_id, categoria_id, titulo, data_inicio, hora_inicio, hora_fim, local)
    values (new.id, 'reuniao', btrim(new.titulo), v_ini::date, v_ini::time, v_fim::time, new.local)
    on conflict (pastor_compromisso_id) do update
      set titulo = excluded.titulo, data_inicio = excluded.data_inicio, hora_inicio = excluded.hora_inicio,
          hora_fim = excluded.hora_fim, local = excluded.local;
  else
    delete from public.calendario_datas where pastor_compromisso_id = new.id;
  end if;

  if tg_op = 'UPDATE' then
    -- Mudou a hora: o lembrete de cada convidado volta a valer (se ainda da tempo).
    if new.inicio is distinct from old.inicio then
      update public.pastor_convites
         set lembrete_enviado_em = case when new.inicio - make_interval(mins => lembrete_min) <= now() then now() end
       where compromisso_id = new.id and lembrete_min is not null;
    end if;
    if new.status is distinct from old.status and new.inicio > now()
       and (new.status = 'cancelado' or old.status = 'cancelado') and new.status <> 'feito' then
      v_tit := public.pastor_titulo_convite(new.tipo, new.titulo);
      for r in select user_id from public.pastor_convites where compromisso_id = new.id loop
        perform public.push_para(r.user_id,
          case when new.status = 'cancelado' then '❌ Cancelado: ' else '✅ Confirmado de novo: ' end || v_tit,
          public.pastor_texto_convite(new.inicio, new.local),
          jsonb_build_object('type', 'convite_pastor', 'id', new.id));
      end loop;
    end if;
  end if;
  return null;
end $$;
drop trigger if exists pastor_depois on public.pastor_compromissos;
create trigger pastor_depois after insert or update on public.pastor_compromissos
  for each row execute function public.pastor_compromisso_depois();

-- Apagar um compromisso que ainda ia acontecer tambem avisa.
create or replace function public.pastor_compromisso_apagado()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if old.status = 'agendado' and old.inicio > now() then
    for r in select user_id from public.pastor_convites where compromisso_id = old.id loop
      perform public.push_para(r.user_id, '❌ Cancelado: ' || public.pastor_titulo_convite(old.tipo, old.titulo),
        public.pastor_texto_convite(old.inicio, old.local),
        jsonb_build_object('type', 'convite_pastor', 'id', old.id));
    end loop;
  end if;
  return old;
end $$;
drop trigger if exists pastor_apagado on public.pastor_compromissos;
create trigger pastor_apagado before delete on public.pastor_compromissos
  for each row execute function public.pastor_compromisso_apagado();
revoke all on function public.pastor_compromisso_depois() from public, anon, authenticated;
revoke all on function public.pastor_compromisso_apagado() from public, anon, authenticated;

-- ─── 4. Funcoes do pastor ─────────────────────────────────────────────────
-- Lideres de verdade: grupos, Banda e areas de escala. `recebe` = tem aparelho
-- com notificacao ligada.
create or replace function public.pastor_lideres()
returns table (id uuid, nome text, funcoes text[], recebe boolean)
language sql stable security definer set search_path = public as $$
  select p.id, coalesce(nullif(btrim(p.full_name), ''), 'Membro'), array_agg(distinct x.f order by x.f),
         exists (select 1 from public.push_tokens t where t.user_id = p.id)
    from (select gl.profile_id, gl.grupo as f from public.group_leaders gl
          union all select bl.profile_id, 'banda' from public.banda_lideres bl
          union all select el.profile_id, 'area:' || a.nome from public.escala_area_lideres el
                      join public.escala_areas a on a.id = el.area_id) x
    join public.profiles p on p.id = x.profile_id
   where public.eh_pastor() and p.id <> auth.uid() and p.role in ('membro', 'lider', 'admin')
   group by p.id, p.full_name
   order by 2
$$;
revoke all on function public.pastor_lideres() from public, anon;
grant execute on function public.pastor_lideres() to authenticated;

create or replace function public.pastor_buscar_contas(p_busca text)
returns table (id uuid, nome text, recebe boolean)
language sql stable security definer set search_path = public as $$
  select p.id, btrim(p.full_name), exists (select 1 from public.push_tokens t where t.user_id = p.id)
    from public.profiles p
   where public.eh_pastor() and p.id <> auth.uid() and p.role in ('membro', 'lider', 'admin')
     and char_length(btrim(coalesce(p_busca, ''))) >= 2
     and p.full_name ilike '%' || btrim(p_busca) || '%'
   order by 2 limit 20
$$;
revoke all on function public.pastor_buscar_contas(text) from public, anon;
grant execute on function public.pastor_buscar_contas(text) to authenticated;

create or replace function public.pastor_convidados(p_id uuid)
returns table (id uuid, nome text, recebe boolean)
language sql stable security definer set search_path = public as $$
  select p.id, coalesce(nullif(btrim(p.full_name), ''), 'Membro'),
         exists (select 1 from public.push_tokens t where t.user_id = p.id)
    from public.pastor_convites v
    join public.pastor_compromissos c on c.id = v.compromisso_id
    join public.profiles p on p.id = v.user_id
   where v.compromisso_id = p_id and public.eh_pastor() and (c.dono = auth.uid() or c.compartilhado)
   order by 2
$$;
revoke all on function public.pastor_convidados(uuid) from public, anon;
grant execute on function public.pastor_convidados(uuid) to authenticated;

-- Deixa a lista de convidados igual a p_users e avisa quem precisa saber.
-- Devolve quantas pessoas novas foram convidadas.
create or replace function public.pastor_convidar(p_id uuid, p_users uuid[], p_avisar_mudanca boolean default false)
returns integer
language plpgsql security definer set search_path = public as $$
declare c public.pastor_compromissos; r record; v_n int := 0; v_tit text; v_txt text; v_dados jsonb; v_futuro boolean;
        v_min int; v_antigos uuid[];
begin
  if not public.eh_pastor() then raise exception 'Só para pastores.'; end if;
  select * into c from public.pastor_compromissos where id = p_id and dono = auth.uid() for update;
  if not found then raise exception 'Compromisso não encontrado.'; end if;
  if cardinality(coalesce(p_users, '{}')) > 200 then raise exception 'No máximo 200 convidados.'; end if;

  v_tit := public.pastor_titulo_convite(c.tipo, c.titulo);
  v_txt := public.pastor_texto_convite(c.inicio, c.local);
  v_dados := jsonb_build_object('type', 'convite_pastor', 'id', c.id);
  v_futuro := c.status = 'agendado' and c.inicio > now();

  for r in delete from public.pastor_convites
            where compromisso_id = p_id and not (user_id = any (coalesce(p_users, '{}'))) returning user_id loop
    if v_futuro then perform public.push_para(r.user_id, 'Você não precisa mais ir: ' || v_tit, v_txt, v_dados); end if;
  end loop;

  select coalesce(array_agg(user_id), '{}') into v_antigos from public.pastor_convites where compromisso_id = p_id;

  -- Lembrete inicial: 1 dia antes; se ja passou, 1 hora antes; senao nenhum
  -- (o proprio convite ja serve de lembrete).
  v_min := case when c.inicio - interval '1 day' > now() then 1440
                when c.inicio - interval '1 hour' > now() then 60 end;
  for r in insert into public.pastor_convites (compromisso_id, user_id, lembrete_min)
           select p_id, p.id, v_min from public.profiles p
            where p.id = any (coalesce(p_users, '{}')) and p.id <> auth.uid() and p.role in ('membro', 'lider', 'admin')
           on conflict do nothing returning user_id loop
    v_n := v_n + 1;
    if v_futuro then
      perform public.push_para(r.user_id, '📅 ' || v_tit, v_txt || '. Toque para ver e pôr no seu calendário.', v_dados);
    end if;
  end loop;

  if p_avisar_mudanca and v_futuro then
    for r in select unnest(v_antigos) as user_id loop
      perform public.push_para(r.user_id, '🔁 Mudou: ' || v_tit, v_txt, v_dados);
    end loop;
  end if;
  return v_n;
end $$;
revoke all on function public.pastor_convidar(uuid, uuid[], boolean) from public, anon;
grant execute on function public.pastor_convidar(uuid, uuid[], boolean) to authenticated;

-- ─── 5. Funcoes do convidado ──────────────────────────────────────────────
-- Os convites de quem pergunta. O dono tambem ve os que ele convidou alguem
-- (com o mesmo texto neutro: esta parte do app nao tem Face ID).
create or replace function public.meus_convites(p_id uuid default null)
returns table (id uuid, titulo text, tipo text, status text, inicio timestamptz, data_inicio date, hora_inicio time,
               hora_fim time, local text, pastor text, lembrete_min integer, token uuid, sou_dono boolean, data_igreja_id uuid)
language sql stable security definer set search_path = public as $$
  select c.id, public.pastor_titulo_convite(c.tipo, c.titulo), c.tipo, c.status, c.inicio,
         (c.inicio at time zone 'Europe/London')::date, (c.inicio at time zone 'Europe/London')::time,
         (c.fim at time zone 'Europe/London')::time, c.local,
         coalesce(nullif(btrim(p.full_name), ''), 'Pastor'),
         v.lembrete_min, v.token, c.dono = auth.uid(),
         (select d.id from public.calendario_datas d where d.pastor_compromisso_id = c.id)
    from public.pastor_compromissos c
    join public.profiles p on p.id = c.dono
    left join public.pastor_convites v on v.compromisso_id = c.id and v.user_id = auth.uid()
   where auth.uid() is not null and (p_id is null or c.id = p_id)
     and (v.user_id is not null
          or (c.dono = auth.uid() and public.eh_pastor()
              and exists (select 1 from public.pastor_convites x where x.compromisso_id = c.id)))
     and (p_id is not null or c.inicio > now() - interval '1 year')
   order by c.inicio
$$;
revoke all on function public.meus_convites(uuid) from public, anon;
grant execute on function public.meus_convites(uuid) to authenticated;

-- Cada um escolhe o seu lembrete. 'passou' = esse horario ja foi.
create or replace function public.convite_lembrete(p_id uuid, p_min integer)
returns text
language plpgsql security definer set search_path = public as $$
declare v_ini timestamptz;
begin
  select c.inicio into v_ini from public.pastor_convites v join public.pastor_compromissos c on c.id = v.compromisso_id
   where v.compromisso_id = p_id and v.user_id = auth.uid();
  if v_ini is null then raise exception 'Convite não encontrado.'; end if;
  if p_min is not null and v_ini - make_interval(mins => p_min) <= now() then return 'passou'; end if;
  update public.pastor_convites set lembrete_min = p_min, lembrete_enviado_em = null
   where compromisso_id = p_id and user_id = auth.uid();
  return 'ok';
end $$;
revoke all on function public.convite_lembrete(uuid, integer) from public, anon;
grant execute on function public.convite_lembrete(uuid, integer) to authenticated;

-- Um convite em formato de calendario (funcao `calendario?convite=<token>`).
create or replace function public.convite_para_calendario(p_token uuid)
returns table (id uuid, titulo text, data_inicio date, hora_inicio time, hora_fim time, local text, pastor text, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, public.pastor_titulo_convite(c.tipo, c.titulo),
         (c.inicio at time zone 'Europe/London')::date, (c.inicio at time zone 'Europe/London')::time,
         (c.fim at time zone 'Europe/London')::time, c.local,
         coalesce(nullif(btrim(p.full_name), ''), 'Pastor'), c.updated_at
    from public.pastor_convites v
    join public.pastor_compromissos c on c.id = v.compromisso_id
    join public.profiles p on p.id = c.dono
   where v.token = p_token and c.status <> 'cancelado'
$$;
revoke all on function public.convite_para_calendario(uuid) from public;
grant execute on function public.convite_para_calendario(uuid) to anon, authenticated;

-- ─── 6. Lembretes (o cron `pastor-lembretes`, a cada 5 min, ja existe) ────
create or replace function public.pastor_enviar_lembretes()
returns integer
language plpgsql volatile security definer set search_path = public as $$
declare r record; v_n int := 0; v_hora text;
begin
  for r in
    select c.* from public.pastor_compromissos c
     where c.status = 'agendado' and c.lembrete_min is not null and c.lembrete_enviado_em is null
       and c.inicio - make_interval(mins => c.lembrete_min) <= now()
       and c.inicio > now() - interval '30 minutes'
     for update skip locked
  loop
    v_hora := to_char(r.inicio at time zone 'Europe/London', 'DD/MM HH24:MI');
    perform public.push_para(r.dono, '📅 ' || r.titulo,
      v_hora || coalesce(' · ' || r.pessoa, '') || coalesce(' · ' || r.local, ''),
      jsonb_build_object('type', 'pastor', 'id', r.id));
    update public.pastor_compromissos set lembrete_enviado_em = now() where id = r.id;
    v_n := v_n + 1;
  end loop;

  -- Convidados: cada um no tempo que escolheu.
  for r in
    select v.compromisso_id, v.user_id, c.tipo, c.titulo, c.inicio, c.local
      from public.pastor_convites v join public.pastor_compromissos c on c.id = v.compromisso_id
     where c.status = 'agendado' and v.lembrete_min is not null and v.lembrete_enviado_em is null
       and c.inicio - make_interval(mins => v.lembrete_min) <= now() and c.inicio > now()
     for update of v skip locked
  loop
    perform public.push_para(r.user_id, '🔔 ' || public.pastor_titulo_convite(r.tipo, r.titulo),
      public.pastor_texto_convite(r.inicio, r.local),
      jsonb_build_object('type', 'convite_pastor', 'id', r.compromisso_id));
    update public.pastor_convites set lembrete_enviado_em = now()
     where compromisso_id = r.compromisso_id and user_id = r.user_id;
    v_n := v_n + 1;
  end loop;

  for r in
    select l.* from public.pastor_lembretes l
     where not l.feito and l.enviado_em is null and l.quando <= now()
     for update skip locked
  loop
    perform public.push_para(r.dono, '🔔 Lembrete', r.texto, jsonb_build_object('type', 'pastor', 'aba', 'lembretes'));
    update public.pastor_lembretes set enviado_em = now() where id = r.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke all on function public.pastor_enviar_lembretes() from public, anon, authenticated;
