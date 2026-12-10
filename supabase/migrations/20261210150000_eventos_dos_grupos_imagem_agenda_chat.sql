-- ============================================================================
-- Eventos dos grupos: imagem, Agenda da igreja e cartão no chat do grupo
-- Pedido do Marcos (10/12/2026), padrão para TODOS os grupos:
--   • o líder pode pôr uma imagem (capa) no evento do grupo;
--   • o evento entra na Agenda da igreja como evento especial (com a capa);
--   • e é compartilhado no chat do grupo como cartão de evento
--     (Vou / Talvez / Não vou, "Ver na Agenda").
-- O líder escolhe no formulário (as duas opções vêm ligadas).
-- Editar o evento do grupo atualiza a Agenda; apagar tira da Agenda.
-- ============================================================================

-- 1. Colunas novas ------------------------------------------------------------
alter table public.grupo_eventos
  add column if not exists imagem_url text,
  add column if not exists agenda_id uuid references public.agenda_eventos(id) on delete set null;

-- De qual grupo veio o evento da Agenda (null = criado pelo admin).
alter table public.agenda_eventos
  add column if not exists grupo text;

-- 2. Imagem: o líder sobe a capa no bucket 'eventos', só na pasta do grupo ----
-- (as regras antigas do bucket continuam: leitura pública, admin envia tudo)
drop policy if exists "eventos: lider do grupo envia capa" on storage.objects;
create policy "eventos: lider do grupo envia capa"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'eventos'
    and (storage.foldername(name))[1] = 'grupos'
    and (public.is_admin() or public.is_grupo_leader((storage.foldername(name))[2]))
  );

drop policy if exists "eventos: lider do grupo troca capa" on storage.objects;
create policy "eventos: lider do grupo troca capa"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'eventos'
    and (storage.foldername(name))[1] = 'grupos'
    and (public.is_admin() or public.is_grupo_leader((storage.foldername(name))[2]))
  );

-- 3. Publicar: Agenda e/ou chat do grupo --------------------------------------
-- Função (e não insert direto) porque a Agenda é só do admin pela RLS: aqui
-- o líder do grupo entra, mas só com o evento do PRÓPRIO grupo.
create or replace function public.publicar_evento_do_grupo(
  p_evento uuid, p_agenda boolean, p_chat boolean, p_cor text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_e public.grupo_eventos;
  v_agenda uuid;
  v_cartao uuid;
  v_dados jsonb;
  v_cor text := case when p_cor ~ '^#[0-9A-Fa-f]{6}$' then p_cor else '#E84B1A' end;
begin
  select * into v_e from public.grupo_eventos where id = p_evento;
  if v_e.id is null then raise exception 'peniel_sem_acesso'; end if;
  if auth.uid() is null or not (public.is_admin() or public.is_grupo_leader(v_e.grupo)) then
    raise exception 'peniel_sem_acesso';
  end if;

  v_agenda := v_e.agenda_id;

  if p_agenda and v_agenda is null then
    insert into public.agenda_eventos
      (nome, tipo, recorrente, data, horario, local, descricao, link_zoom, especial, cor, imagem_url, grupo)
    values
      (v_e.titulo, v_e.tipo, false, v_e.data, v_e.horario, v_e.local, v_e.descricao,
       v_e.link_online, true, v_cor, v_e.imagem_url, v_e.grupo)
    returning id into v_agenda;
    update public.grupo_eventos set agenda_id = v_agenda where id = v_e.id;
  elsif not p_agenda and v_agenda is not null then
    -- Líder desligou "Mostrar na Agenda" na edição: sai da Agenda.
    delete from public.agenda_eventos where id = v_agenda and grupo is not null;
    update public.grupo_eventos set agenda_id = null where id = v_e.id;
    v_agenda := null;
  end if;

  if p_chat then
    if public.estou_suspenso_dos_chats() then raise exception 'peniel_suspenso'; end if;
    v_dados := jsonb_strip_nulls(jsonb_build_object(
      'titulo', left(v_e.titulo, 120),
      'data', v_e.data::text,
      'hora', nullif(left(btrim(coalesce(v_e.horario, '')), 20), ''),
      'local', nullif(left(btrim(coalesce(v_e.local, '')), 200), ''),
      'agenda_id', v_agenda::text,
      'imagem', v_e.imagem_url,
      'grupo_evento_id', v_e.id::text));
    insert into public.chat_cartoes (chave, autor_id, tipo, dados)
    values ('grupo:' || v_e.grupo, auth.uid(), 'evento', v_dados)
    returning id into v_cartao;
    -- autor_id/autor_nome são preenchidos pelo gatilho forca_autor_da_mensagem.
    insert into public.grupo_chat_mensagens (grupo, autor_id, autor_nome, texto, cartao_id)
    values (v_e.grupo, auth.uid(), 'Membro',
            left('📅 ' || v_e.titulo || ' · ' || to_char(v_e.data, 'DD/MM/YYYY')
                 || coalesce(' · ' || nullif(btrim(v_e.horario), ''), ''), 1000),
            v_cartao);
  end if;

  return jsonb_build_object('agenda_id', v_agenda, 'cartao_id', v_cartao);
end;
$$;
revoke all on function public.publicar_evento_do_grupo(uuid, boolean, boolean, text) from public, anon;
grant execute on function public.publicar_evento_do_grupo(uuid, boolean, boolean, text) to authenticated;

-- 4. Editar/apagar o evento do grupo mantém a Agenda igual --------------------
create or replace function public.grupo_evento_sincroniza_agenda()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if TG_OP = 'DELETE' then
    if old.agenda_id is not null then
      delete from public.agenda_eventos where id = old.agenda_id and grupo is not null;
    end if;
    return old;
  end if;
  if new.agenda_id is not null then
    update public.agenda_eventos
       set nome = new.titulo, tipo = new.tipo, data = new.data, horario = new.horario,
           local = new.local, descricao = new.descricao, link_zoom = new.link_online,
           imagem_url = new.imagem_url
     where id = new.agenda_id and grupo is not null;
  end if;
  return new;
end;
$$;

drop trigger if exists grupo_evento_sincroniza_agenda_upd on public.grupo_eventos;
create trigger grupo_evento_sincroniza_agenda_upd
  after update of titulo, tipo, data, horario, local, descricao, link_online, imagem_url on public.grupo_eventos
  for each row execute function public.grupo_evento_sincroniza_agenda();

drop trigger if exists grupo_evento_sincroniza_agenda_del on public.grupo_eventos;
create trigger grupo_evento_sincroniza_agenda_del
  after delete on public.grupo_eventos
  for each row execute function public.grupo_evento_sincroniza_agenda();

-- 5. Encaminhar o cartão para outro chat mantém a imagem ----------------------
-- (mesma função de 20261203200000, só o cartão de evento ganha 'imagem')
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
      'agenda_id', nullif(v_d ->> 'agenda_id', ''),
      -- Só imagem do bucket público 'eventos' do próprio projeto.
      'imagem', case when (v_d ->> 'imagem') like 'https://%/storage/v1/object/public/eventos/%'
                     then left(v_d ->> 'imagem', 500) end));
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
