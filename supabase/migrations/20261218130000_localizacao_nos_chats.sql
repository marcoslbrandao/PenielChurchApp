-- ============================================================================
-- Localização nos chats (1.8.0, pedido do Marcos em 18/12/2026)
-- Igual ao WhatsApp, em TODOS os chats (Igreja, grupos, Banda, conversas):
--   • cartão "localizacao" (ponto fixo ou ao vivo por 30 min / 1 h / 8 h);
--   • localizacao_ao_vivo: a posição atual de cada pessoa que está
--     compartilhando naquele chat (uma linha por pessoa e chat). Quem vê o
--     chat vê o mapa com todos; cada um só escreve a própria linha.
--   • a linha some quando o tempo acaba (cron a cada 5 min).
-- ============================================================================

alter table public.chat_cartoes drop constraint if exists chat_cartoes_tipo_check;
alter table public.chat_cartoes add constraint chat_cartoes_tipo_check
  check (tipo in ('oracao', 'evento', 'versiculo', 'contato', 'localizacao'));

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
  elsif p_tipo = 'localizacao' then
    -- Localização (1.8.0): ponto fixo ou ao vivo (ate = fim do compartilhamento).
    if (v_d ->> 'lat') is null or (v_d ->> 'lng') is null then raise exception 'peniel_cartao_vazio'; end if;
    if abs((v_d ->> 'lat')::float8) > 90 or abs((v_d ->> 'lng')::float8) > 180 then raise exception 'peniel_cartao_vazio'; end if;
    v_d := jsonb_strip_nulls(jsonb_build_object(
      'lat', round(((v_d ->> 'lat')::numeric), 6),
      'lng', round(((v_d ->> 'lng')::numeric), 6),
      'ao_vivo', coalesce((v_d ->> 'ao_vivo')::boolean, false),
      'ate', case when coalesce((v_d ->> 'ao_vivo')::boolean, false)
                  then least(coalesce((v_d ->> 'ate')::timestamptz, now() + interval '1 hour'), now() + interval '8 hours 5 minutes') end,
      'endereco', nullif(left(btrim(coalesce(v_d ->> 'endereco', '')), 200), '')));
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

create table if not exists public.localizacao_ao_vivo (
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  chave         text not null,
  cartao_id     uuid references public.chat_cartoes(id) on delete set null,
  lat           double precision not null check (lat between -90 and 90),
  lng           double precision not null check (lng between -180 and 180),
  precisao      real,
  direcao       real,
  ate           timestamptz not null,
  atualizado_em timestamptz not null default now(),
  primary key (user_id, chave)
);
create index if not exists localizacao_ao_vivo_chave_idx on public.localizacao_ao_vivo (chave);
alter table public.localizacao_ao_vivo enable row level security;

drop policy if exists "aovivo: quem ve o chat" on public.localizacao_ao_vivo;
create policy "aovivo: quem ve o chat"
  on public.localizacao_ao_vivo for select to authenticated
  using (public.eu_vejo_chave(chave) and ate > now());

drop policy if exists "aovivo: so a minha (inserir)" on public.localizacao_ao_vivo;
create policy "aovivo: so a minha (inserir)"
  on public.localizacao_ao_vivo for insert to authenticated
  with check (user_id = auth.uid() and public.eu_vejo_chave(chave) and not public.estou_suspenso_dos_chats()
              and ate <= now() + interval '8 hours 10 minutes');

drop policy if exists "aovivo: so a minha (atualizar)" on public.localizacao_ao_vivo;
create policy "aovivo: so a minha (atualizar)"
  on public.localizacao_ao_vivo for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.eu_vejo_chave(chave) and ate <= now() + interval '8 hours 10 minutes');

drop policy if exists "aovivo: so a minha (apagar)" on public.localizacao_ao_vivo;
create policy "aovivo: so a minha (apagar)"
  on public.localizacao_ao_vivo for delete to authenticated
  using (user_id = auth.uid());

-- Nome e foto de quem está no mapa (só de quem compartilha num chat que eu vejo).
create or replace function public.localizacoes_do_chat(p_chave text)
returns table (user_id uuid, nome text, avatar_url text, lat double precision, lng double precision,
               precisao real, direcao real, ate timestamptz, atualizado_em timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select l.user_id, coalesce(nullif(btrim(p.full_name), ''), 'Membro'), p.avatar_url,
         l.lat, l.lng, l.precisao, l.direcao, l.ate, l.atualizado_em
    from public.localizacao_ao_vivo l
    left join public.profiles p on p.id = l.user_id
   where l.chave = p_chave and l.ate > now() and public.eu_vejo_chave(p_chave)
   order by l.atualizado_em desc;
$$;
revoke all on function public.localizacoes_do_chat(text) from public, anon;
grant execute on function public.localizacoes_do_chat(text) to authenticated;

create or replace function public.limpar_localizacao_vencida()
returns void
language sql
volatile
security definer
set search_path = public
as $$
  delete from public.localizacao_ao_vivo where ate <= now();
$$;
revoke all on function public.limpar_localizacao_vencida() from public, anon, authenticated;

do $$
declare v_job bigint;
begin
  select jobid into v_job from cron.job where jobname = 'limpar-localizacao-vencida';
  if v_job is not null then perform cron.unschedule(v_job); end if;
end $$;
select cron.schedule('limpar-localizacao-vencida', '*/5 * * * *', $$ select public.limpar_localizacao_vencida(); $$);

do $$
begin
  execute 'alter publication supabase_realtime add table public.localizacao_ao_vivo';
exception when duplicate_object then null;
end $$;
