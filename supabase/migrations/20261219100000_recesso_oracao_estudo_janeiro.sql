-- 19/12/2026 - Recesso de fim de ano da Reuniao de Oracao e do Estudo Biblico.
-- Decisao do Marcos: Reuniao de Oracao volta na terca 12/01/2027 e o Estudo
-- Biblico na quarta 13/01/2027.
--
-- 1. agenda_eventos.volta_em: enquanto hoje < volta_em, a Agenda e a Home
--    mostram a data de retorno em vez da proxima terca/quarta.
-- 2. Estudo: apaga os encontros gerados de 23/12, 30/12 e 06/01. O gatilho
--    grupo_eventos_excecao_ao_apagar grava as datas como excecao, entao o
--    gerador semanal nao recria. A RPC proximo_encontro_publico passa a
--    devolver 13/01.
-- 3. Os 4 lembretes (manha 09:00 e 30 min antes) continuam no mesmo horario;
--    so o conteudo muda ate a data de retorno. A partir de 12/01 (oracao) e
--    13/01 (estudo) voltam sozinhos ao texto normal - nada para desfazer.
begin;

-- 1. Data de retorno na Agenda ----------------------------------------------
alter table public.agenda_eventos add column if not exists volta_em date;
comment on column public.agenda_eventos.volta_em is
  'Recorrente em recesso: ate esta data a Agenda e a Home mostram a data de retorno.';

update public.agenda_eventos set volta_em = '2027-01-12'
 where recorrente and especial = false and nome ilike '%ora__o%';
update public.agenda_eventos set volta_em = '2027-01-13'
 where recorrente and especial = false and nome ilike '%estudo b_blico%';

-- 2. Encontros do Estudo no recesso -------------------------------------------
delete from public.grupo_eventos
 where grupo = 'estudo_biblico'
   and data > '2026-12-19' and data < '2027-01-13';

-- 3. Lembretes ----------------------------------------------------------------
-- Oracao, manha (job 13): terca 09:00 Londres.
select cron.alter_job(13, schedule := '0 8,9 * * 2', command := $job$
  insert into public.avisos (titulo, texto, tipo, data, grupo, apenas_membros, cta_texto, cta_url)
  select 'Reunião de Oração é hoje!',
         'Nos vemos hoje às 21h no Zoom para a nossa Reunião de Oração.',
         'evento', now(), null, true,
         'Entrar no Zoom',
         'https://us02web.zoom.us/j/89123221983?pwd=m6qRFHxC1Qaq6mETTzTrrYdwLXnG41.1'
   where to_char(now() at time zone 'Europe/London', 'HH24') = '09'
     and (now() at time zone 'Europe/London')::date >= '2027-01-12'
  union all
  select 'Reunião de Oração volta em 12/01',
         'Hoje não teremos a nossa Reunião de Oração. Voltaremos na terça-feira, 12/01, às 21h no Zoom. Até lá!',
         'evento', now(), null, true, null, null
   where to_char(now() at time zone 'Europe/London', 'HH24') = '09'
     and (now() at time zone 'Europe/London')::date < '2027-01-12';
$job$);

-- Estudo, manha (job 10): quarta 09:00 Londres.
select cron.alter_job(10, schedule := '0 8,9 * * 3', command := $job$
  insert into public.avisos (titulo, texto, tipo, data, grupo, apenas_membros, cta_texto, cta_url)
  select 'Estudo Bíblico é hoje!',
         'Nos vemos hoje às 20h no Zoom para o nosso Estudo Bíblico.',
         'evento', now(), null, true,
         'Entrar no Zoom',
         'https://us02web.zoom.us/j/88370473540?pwd=rWbKlHoav2d5Oxc8pOFaGby5pbdmwR.1'
   where to_char(now() at time zone 'Europe/London', 'HH24') = '09'
     and (now() at time zone 'Europe/London')::date >= '2027-01-13'
  union all
  select 'Estudo Bíblico volta em 13/01',
         'Hoje não teremos o nosso Estudo Bíblico. Voltaremos na quarta-feira, 13/01, às 20h no Zoom. Até lá!',
         'evento', now(), null, true, null, null
   where to_char(now() at time zone 'Europe/London', 'HH24') = '09'
     and (now() at time zone 'Europe/London')::date < '2027-01-13';
$job$);

-- Oracao, 30 min antes (terca 20:30 Londres).
select cron.alter_job((select jobid from cron.job where jobname = 'lembrete-oracao-30min'),
  schedule := '30 19,20 * * 2', command := $job$
  insert into public.avisos (titulo, texto, tipo, data, grupo, apenas_membros, cta_texto, cta_url)
  select 'Reunião de Oração começa em 30 minutos',
         'Nos vemos às 21h no Zoom para a nossa Reunião de Oração. Toque para entrar.',
         'evento', now(), null, true,
         'Entrar no Zoom',
         'https://us02web.zoom.us/j/89123221983?pwd=m6qRFHxC1Qaq6mETTzTrrYdwLXnG41.1'
   where to_char(now() at time zone 'Europe/London', 'HH24:MI') between '20:20' and '20:40'
     and (now() at time zone 'Europe/London')::date >= '2027-01-12'
  union all
  select 'Reunião de Oração volta em 12/01',
         'Lembrando: hoje não há Reunião de Oração. Retornamos na terça-feira, 12/01, às 21h no Zoom.',
         'evento', now(), null, true, null, null
   where to_char(now() at time zone 'Europe/London', 'HH24:MI') between '20:20' and '20:40'
     and (now() at time zone 'Europe/London')::date < '2027-01-12';
$job$);

-- Estudo, 30 min antes (quarta 19:30 Londres).
select cron.alter_job((select jobid from cron.job where jobname = 'lembrete-estudo-30min'),
  schedule := '30 18,19 * * 3', command := $job$
  insert into public.avisos (titulo, texto, tipo, data, grupo, apenas_membros, cta_texto, cta_url)
  select 'Estudo Bíblico começa em 30 minutos',
         'Nos vemos às 20h no Zoom para o nosso Estudo Bíblico. Toque para entrar.',
         'evento', now(), null, true,
         'Entrar no Zoom',
         'https://us02web.zoom.us/j/88370473540?pwd=rWbKlHoav2d5Oxc8pOFaGby5pbdmwR.1'
   where to_char(now() at time zone 'Europe/London', 'HH24:MI') between '19:20' and '19:40'
     and (now() at time zone 'Europe/London')::date >= '2027-01-13'
  union all
  select 'Estudo Bíblico volta em 13/01',
         'Lembrando: hoje não há Estudo Bíblico. Retornamos na quarta-feira, 13/01, às 20h no Zoom.',
         'evento', now(), null, true, null, null
   where to_char(now() at time zone 'Europe/London', 'HH24:MI') between '19:20' and '19:40'
     and (now() at time zone 'Europe/London')::date < '2027-01-13';
$job$);

commit;

-- Conferir depois:
--   select nome, dia_semana, volta_em from agenda_eventos where volta_em is not null;
--   select public.proximo_encontro_publico('estudo_biblico');   -- 2027-01-13
--   select jobid, jobname, schedule from cron.job where jobid in (10,13)
--      or jobname in ('lembrete-oracao-30min','lembrete-estudo-30min');
