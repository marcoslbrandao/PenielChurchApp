-- 05/12/2026: o aviso de "versao nova na loja" do Android passa a ser
-- automatico. A Edge Function `versao-play` le a versao da producao no Google
-- Play e grava em app_versao.versao_recomendada (so sobe, nunca desce).
-- Cron de hora em hora, com a mesma tecnica da 20261116180000 (reaproveita a
-- chave do job encontro-lembretes em vez de colar uma chave no git).
do $$
declare
  v_chave text;
  v_job_id bigint;
begin
  select substring(command from 'Bearer ([A-Za-z0-9._-]+)') into v_chave
    from cron.job where jobname = 'encontro-lembretes' limit 1;
  if v_chave is null then
    raise notice 'Cron versao-play NAO criado: nao achei a chave no job encontro-lembretes.';
    return;
  end if;
  select jobid into v_job_id from cron.job where jobname = 'versao-play';
  if v_job_id is not null then perform cron.unschedule(v_job_id); end if;
  perform cron.schedule(
    'versao-play',
    '17 * * * *',
    format(
      $job$
        select net.http_post(
          url := 'https://yudulaqsqhzbbarhxbnr.supabase.co/functions/v1/versao-play',
          headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer %s'),
          body := '{}'::jsonb,
          timeout_milliseconds := 30000
        );
      $job$,
      v_chave
    )
  );
end $$;

-- Ajuste imediato (a versao que ja esta 100% na producao do Play em 05/12).
update public.app_versao
   set versao_recomendada = '1.7.0', atualizado_em = now()
 where plataforma = 'android'
   and string_to_array(versao_recomendada, '.')::int[] < array[1,7,0];
