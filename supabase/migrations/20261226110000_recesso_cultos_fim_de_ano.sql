-- ============================================================================
-- Recesso dos cultos no fim de ano (26/12/2026, pedido do Marcos).
-- Sem culto nos domingos 27/12/2026 e 03/01/2027. Culto da Virada em 31/12,
-- 21h30. Os domingos voltam em 10/01/2027, 18h.
--
-- ORDEM: o site sai ANTES (as imagens do aviso moram nele). O insert em
-- `avisos` dispara a notificacao para todos na hora.
-- ============================================================================

-- 1. Aviso pode ter banner (Home do app e do site) ---------------------------
alter table public.avisos add column if not exists imagem_url text;
comment on column public.avisos.imagem_url is
  'Banner 2:1 (1600x800) mostrado no aviso em destaque da Home do app e do site.';

-- 2. Agenda: o culto de domingo mostra a data de retorno ---------------------
do $$
begin
  update public.agenda_eventos set volta_em = date '2027-01-10'
   where recorrente and coalesce(especial, false) = false and dia_semana = 0;
  if not found then raise exception 'culto de domingo nao encontrado em agenda_eventos'; end if;
end $$;

-- 3. "O culto ja vai comecar!" nao sai nos dois domingos sem culto ------------
do $$
declare v_job bigint; v_cmd text; v_novo text;
begin
  select jobid, command into v_job, v_cmd from cron.job where jobname = 'lembrete-culto-youtube-domingo';
  if v_job is null then raise exception 'cron do lembrete do culto nao encontrado'; end if;
  if v_cmd like '%2026-12-27%' then return; end if;
  v_novo := replace(v_cmd, 'between ''17:40'' and ''17:50''',
    'between ''17:40'' and ''17:50'' and (now() at time zone ''Europe/London'')::date not in (date ''2026-12-27'', date ''2027-01-03'')');
  if v_novo = v_cmd then raise exception 'cron do lembrete do culto mudou: conferir a mao'; end if;
  perform cron.alter_job(v_job, command := v_novo);
end $$;

-- 4. Calendario anual: sai a Ceia de 03/01 e entram os domingos sem culto ----
delete from public.calendario_datas where semente = 'ceia-2027-01' and data_inicio = date '2027-01-03';
insert into public.calendario_datas (categoria_id, titulo, data_inicio, semente) values
  ('fechada', 'Sem culto neste domingo', date '2026-12-27', 'sem-culto-2026-12-27'),
  ('fechada', 'Sem culto neste domingo', date '2027-01-03', 'sem-culto-2027-01-03')
on conflict (semente) do nothing;

-- A Ceia de janeiro passa para o primeiro culto do ano (Marcos, 26/12).
insert into public.calendario_datas (categoria_id, titulo, data_inicio, hora_inicio, hora_fim, semente) values
  ('ceia', 'Culto da Família & Santa Ceia', date '2027-01-10', time '18:00', time '20:00', 'ceia-2027-01-10')
on conflict (semente) do nothing;

-- 5. Depois da Virada o aviso troca sozinho; depois do dia 10, sai -----------
-- UPDATE nao manda notificacao.
create or replace function public.aviso_recesso_2027()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_hoje date := (now() at time zone 'Europe/London')::date;
begin
  if v_hoje >= date '2027-01-11' then
    update public.avisos set destaque_home = false
     where titulo = 'Feliz 2027! Voltamos no domingo, 10/01' and destaque_home;
    perform cron.unschedule('aviso-recesso-2027');
  elsif v_hoje >= date '2027-01-01' then
    update public.avisos
       set titulo = 'Feliz 2027! Voltamos no domingo, 10/01',
           texto = 'No domingo, 03/01, não teremos culto. O primeiro culto do ano é no dia 10/01, às 18h. Esperamos você e a sua família!',
           imagem_url = 'https://penielchurch.org.uk/img/avisos/recesso-2027-parte-2.jpg'
     where titulo = 'Domingo, 27/12, não teremos culto' and grupo is null;
  end if;
end;
$$;
revoke all on function public.aviso_recesso_2027() from public, anon, authenticated;
select cron.schedule('aviso-recesso-2027', '5 0 1-11 1 *', $$ select public.aviso_recesso_2027(); $$);

-- 6. O aviso (dispara a notificacao) ------------------------------------------
insert into public.avisos (titulo, texto, tipo, data, grupo, apenas_membros, destaque_home, imagem_url)
values ('Domingo, 27/12, não teremos culto',
        'Próximo culto: Culto da Virada, quinta, 31/12, às 21h30. Depois, voltamos no domingo, 10/01, às 18h. Esperamos você!',
        'geral', now(), null, false, true,
        'https://penielchurch.org.uk/img/avisos/recesso-2027-parte-1.jpg');
