-- ============================================================================
-- Series de devocionais dos grupos (30/12/2026)
--
-- `devocional_series.grupo`: null = serie da igreja (como sempre); com grupo =
-- serie daquele grupo: so quem e do grupo ve, e o lider dele cria e edita.
-- ============================================================================
alter table public.devocional_series add column if not exists grupo text;
create index if not exists devocional_series_grupo_idx on public.devocional_series (grupo);

drop policy if exists "Series visiveis para todos" on public.devocional_series;
drop policy if exists "Serie da igreja e publica" on public.devocional_series;
create policy "Serie da igreja e publica"
  on public.devocional_series for select using (grupo is null);

drop policy if exists "Serie do grupo so para quem tem acesso" on public.devocional_series;
create policy "Serie do grupo so para quem tem acesso"
  on public.devocional_series for select to authenticated
  using (grupo is not null and public.tem_acesso_grupo(grupo));

drop policy if exists "Lider gerencia series do proprio grupo" on public.devocional_series;
create policy "Lider gerencia series do proprio grupo"
  on public.devocional_series for all to authenticated
  using (grupo is not null and public.is_grupo_leader(grupo))
  with check (grupo is not null and public.is_grupo_leader(grupo));

-- O devocional so entra em serie do MESMO destino (grupo com grupo, igreja com
-- igreja). Vale tambem para a fila de agendados.
create or replace function public.devocional_confere_serie()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_grupo text;
begin
  if new.serie_id is null then return new; end if;
  select grupo into v_grupo from public.devocional_series where id = new.serie_id;
  if v_grupo is distinct from new.grupo then
    raise exception 'Esta série é de outro grupo.';
  end if;
  return new;
end $$;

drop trigger if exists devocional_confere_serie_trg on public.devocionais;
create trigger devocional_confere_serie_trg
  before insert or update of serie_id, grupo on public.devocionais
  for each row execute function public.devocional_confere_serie();

drop trigger if exists devocional_confere_serie_trg on public.devocionais_agendados;
create trigger devocional_confere_serie_trg
  before insert or update of serie_id, grupo on public.devocionais_agendados
  for each row execute function public.devocional_confere_serie();
