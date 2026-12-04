-- Shorts do canal na aba Midia > Shorts (04/12/2026).
-- Os Shorts das playlists "Shorts..." do canal (inclusive os cortes do culto
-- subidos pelo YouTube Studio) entram sozinhos em shorts_videos, pela funcao
-- shorts-sincronizar, a cada 30 min. Ver supabase/functions/shorts-sincronizar.

-- De onde veio o Short: 'app' (gravado pelo app ou posto pelo Admin) ou
-- 'playlist' (sincronizado do YouTube; sem push).
alter table public.shorts_videos
  add column if not exists origem text not null default 'app';
alter table public.shorts_videos drop constraint if exists shorts_videos_origem_check;
alter table public.shorts_videos add constraint shorts_videos_origem_check
  check (origem in ('app', 'playlist'));

-- Cron: mesma tecnica da 20261116180000 (reaproveita a chave do job
-- encontro-lembretes em vez de colar uma chave no git).
do $$
declare
  v_chave text;
  v_job_id bigint;
begin
  select substring(command from 'Bearer ([A-Za-z0-9._-]+)') into v_chave
    from cron.job where jobname = 'encontro-lembretes' limit 1;
  if v_chave is null then
    raise notice 'Cron shorts-sincronizar NAO criado: nao achei a chave no job encontro-lembretes.';
    return;
  end if;
  select jobid into v_job_id from cron.job where jobname = 'shorts-sincronizar';
  if v_job_id is not null then perform cron.unschedule(v_job_id); end if;
  perform cron.schedule(
    'shorts-sincronizar',
    '7,37 * * * *',
    format(
      $job$
        select net.http_post(
          url := 'https://yudulaqsqhzbbarhxbnr.supabase.co/functions/v1/shorts-sincronizar',
          headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer %s'),
          body := '{}'::jsonb,
          timeout_milliseconds := 60000
        );
      $job$,
      v_chave
    )
  );
end $$;
