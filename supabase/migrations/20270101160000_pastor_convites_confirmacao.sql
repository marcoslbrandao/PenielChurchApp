-- ============================================================================
-- Area do Pastor: o convidado confirma e o pastor fica sabendo (01/01/2027)
--
-- * Confirmar / Nao posso, gravado no convite. O pastor recebe a notificacao e
--   ve a resposta de cada um. Mudou a hora: precisa confirmar de novo.
-- * Quem disse que nao pode nao recebe lembrete.
-- * "Com quem" passa a convidar tambem: pastor_conta_do_membro liga a ficha da
--   pessoa a conta dela no app.
-- * A busca acha "Debora" digitando com ou sem acento.
--
-- Depende de 20270101150000_pastor_convites.sql.
-- ============================================================================

alter table public.pastor_convites
  add column if not exists resposta text check (resposta in ('sim', 'nao')),
  add column if not exists respondido_em timestamptz;
grant select (resposta) on public.pastor_convites to authenticated;

-- ─── Busca sem acento ─────────────────────────────────────────────────────
create or replace function public.pastor_sem_acento(p text)
returns text language sql immutable as $$
  select translate(lower(coalesce(p, '')), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn')
$$;
revoke all on function public.pastor_sem_acento(text) from public, anon, authenticated;

create or replace function public.pastor_buscar_membros(p_busca text)
returns table (id uuid, nome text, telefone text)
language sql stable security definer set search_path = public as $$
  select m.id, btrim(coalesce(m.nome, '') || ' ' || coalesce(m.sobrenome, '')), m.telefone
    from public.members m
   where public.eh_pastor()
     and char_length(btrim(coalesce(p_busca, ''))) >= 2
     and public.pastor_sem_acento(coalesce(m.nome, '') || ' ' || coalesce(m.sobrenome, '')) like '%' || public.pastor_sem_acento(btrim(p_busca)) || '%'
   order by 2
   limit 30
$$;

create or replace function public.pastor_buscar_contas(p_busca text)
returns table (id uuid, nome text, recebe boolean)
language sql stable security definer set search_path = public as $$
  select p.id, btrim(p.full_name), exists (select 1 from public.push_tokens t where t.user_id = p.id)
    from public.profiles p
   where public.eh_pastor() and p.id <> auth.uid() and p.role in ('membro', 'lider', 'admin')
     and char_length(btrim(coalesce(p_busca, ''))) >= 2
     and public.pastor_sem_acento(p.full_name) like '%' || public.pastor_sem_acento(btrim(p_busca)) || '%'
   order by 2 limit 20
$$;

-- ─── "Com quem" → conta no app ────────────────────────────────────────────
-- Vazio = a ficha nao tem conta (ou e o proprio pastor): nao da para avisar.
create or replace function public.pastor_conta_do_membro(p_member uuid)
returns table (id uuid, nome text, recebe boolean)
language sql stable security definer set search_path = public as $$
  select p.id, coalesce(nullif(btrim(p.full_name), ''), 'Membro'),
         exists (select 1 from public.push_tokens t where t.user_id = p.id)
    from public.members m join public.profiles p on p.id = m.profile_id
   where m.id = p_member and public.eh_pastor() and p.id <> auth.uid() and p.role in ('membro', 'lider', 'admin')
$$;
revoke all on function public.pastor_conta_do_membro(uuid) from public, anon;
grant execute on function public.pastor_conta_do_membro(uuid) to authenticated;

-- ─── Responder ────────────────────────────────────────────────────────────
-- 'ok' | 'passou' (ja comecou) | 'cancelado'.
create or replace function public.convite_responder(p_id uuid, p_resposta text)
returns text
language plpgsql security definer set search_path = public as $$
declare c public.pastor_compromissos; v_antes text; v_nome text;
begin
  if p_resposta is null or p_resposta not in ('sim', 'nao') then raise exception 'Resposta inválida.'; end if;
  select v.resposta into v_antes from public.pastor_convites v
   where v.compromisso_id = p_id and v.user_id = auth.uid() for update;
  if not found then raise exception 'Convite não encontrado.'; end if;
  select * into c from public.pastor_compromissos where id = p_id;
  if c.status = 'cancelado' then return 'cancelado'; end if;
  if c.status <> 'agendado' or c.inicio <= now() then return 'passou'; end if;
  -- Tocar de novo na mesma resposta nao avisa o pastor outra vez.
  if v_antes is not distinct from p_resposta then return 'ok'; end if;
  update public.pastor_convites set resposta = p_resposta, respondido_em = now()
   where compromisso_id = p_id and user_id = auth.uid();
  select coalesce(nullif(btrim(full_name), ''), 'Membro') into v_nome from public.profiles where id = auth.uid();
  perform public.push_para(c.dono,
    case when p_resposta = 'sim' then '✅ ' || v_nome || ' confirmou' else '❌ ' || v_nome || ' não pode ir' end,
    public.pastor_titulo_convite(c.tipo, c.titulo) || ' · ' || public.pastor_texto_convite(c.inicio, c.local),
    jsonb_build_object('type', 'pastor', 'id', c.id, 'aba', 'agenda'));
  return 'ok';
end $$;
revoke all on function public.convite_responder(uuid, text) from public, anon;
grant execute on function public.convite_responder(uuid, text) to authenticated;

-- ─── Mudou a hora: zera a resposta ────────────────────────────────────────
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
    -- Mudou a hora: o "sim" era para o horario antigo. Precisa confirmar de novo.
    if new.inicio is distinct from old.inicio then
      update public.pastor_convites set resposta = null, respondido_em = null
       where compromisso_id = new.id and resposta is not null;
    end if;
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
      perform public.push_para(r.user_id, '📅 ' || v_tit, v_txt || '. Toque para confirmar e escolher o lembrete.', v_dados);
    end if;
  end loop;

  if p_avisar_mudanca and v_futuro then
    for r in select unnest(v_antigos) as user_id loop
      perform public.push_para(r.user_id, '🔁 Mudou: ' || v_tit,
        v_txt || case when exists (select 1 from public.pastor_convites x where x.compromisso_id = p_id and x.user_id = r.user_id and x.resposta is null)
                      then '. Toque para confirmar.' else '' end, v_dados);
    end loop;
  end if;
  return v_n;
end $$;

-- ─── A resposta aparece para os dois lados ────────────────────────────────
drop function if exists public.meus_convites(uuid);
create or replace function public.meus_convites(p_id uuid default null)
returns table (id uuid, titulo text, tipo text, status text, inicio timestamptz, data_inicio date, hora_inicio time,
               hora_fim time, local text, pastor text, lembrete_min integer, token uuid, sou_dono boolean, data_igreja_id uuid, resposta text)
language sql stable security definer set search_path = public as $$
  select c.id, public.pastor_titulo_convite(c.tipo, c.titulo), c.tipo, c.status, c.inicio,
         (c.inicio at time zone 'Europe/London')::date, (c.inicio at time zone 'Europe/London')::time,
         (c.fim at time zone 'Europe/London')::time, c.local,
         coalesce(nullif(btrim(p.full_name), ''), 'Pastor'),
         v.lembrete_min, v.token, c.dono = auth.uid(),
         (select d.id from public.calendario_datas d where d.pastor_compromisso_id = c.id), v.resposta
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

drop function if exists public.pastor_convidados(uuid);
create or replace function public.pastor_convidados(p_id uuid)
returns table (id uuid, nome text, recebe boolean, resposta text)
language sql stable security definer set search_path = public as $$
  select p.id, coalesce(nullif(btrim(p.full_name), ''), 'Membro'),
         exists (select 1 from public.push_tokens t where t.user_id = p.id), v.resposta
    from public.pastor_convites v
    join public.pastor_compromissos c on c.id = v.compromisso_id
    join public.profiles p on p.id = v.user_id
   where v.compromisso_id = p_id and public.eh_pastor() and (c.dono = auth.uid() or c.compartilhado)
   order by 2
$$;
revoke all on function public.pastor_convidados(uuid) from public, anon;
grant execute on function public.pastor_convidados(uuid) to authenticated;

-- ─── Lembretes: quem nao pode ir nao recebe ───────────────────────────────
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
       and v.resposta is distinct from 'nao'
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
