-- ============================================================================
-- Aviso so para quem esta em alguma escala (30/12/2026)
--
-- `avisos.publico`: null = como sempre; 'escala' = so os voluntarios que estao
-- no time de alguma area (e o Admin) enxergam, na Home, no sininho e na Midia.
-- A regra e RESTRITIVA: soma com as que ja existem, nunca abre nada a mais.
-- O push desses avisos nao sai pelo gatilho geral (iria para a igreja toda).
-- ============================================================================
alter table public.avisos add column if not exists publico text;
alter table public.avisos drop constraint if exists avisos_publico_check;
alter table public.avisos add constraint avisos_publico_check
  check (publico is null or publico = 'escala');

create or replace function public.sou_voluntario_de_escala()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.escala_area_voluntarios ev
      join public.members m on m.id = ev.membro_id
     where m.profile_id = auth.uid()
  );
$$;
-- anon tambem: a policy abaixo e avaliada para quem nao tem conta.
grant execute on function public.sou_voluntario_de_escala() to anon, authenticated;

drop policy if exists "Aviso da escala so para voluntarios" on public.avisos;
create policy "Aviso da escala so para voluntarios"
  on public.avisos as restrictive for select
  using (publico is null or public.sou_voluntario_de_escala() or public.is_admin());

create or replace trigger avisos_notify_trigger
  after insert on public.avisos
  for each row when (new.publico is null)
  execute function public.notify_content_webhook();
