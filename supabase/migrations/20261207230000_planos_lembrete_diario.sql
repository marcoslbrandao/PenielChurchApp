-- Lembrete diario do plano de leitura (07/12/2026, etapa 3).
-- Cada pessoa escolhe se quer e o horario (de 15 em 15 min, hora de
-- Londres). O job roda a cada 15 min e avisa so quem tem plano ativo, nao
-- concluido e ainda nao marcou a leitura de hoje. Quem desligou as
-- notificacoes no Perfil nao tem push_token, entao nao recebe nada.

create table if not exists public.planos_lembrete (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  hora        smallint not null default 7 check (hora between 0 and 23),
  minuto      smallint not null default 0 check (minuto in (0, 15, 30, 45)),
  ativo       boolean  not null default true,
  enviado_em  date,                       -- ultimo dia (Londres) em que foi avisado
  atualizado_em timestamptz not null default now()
);
alter table public.planos_lembrete enable row level security;
drop policy if exists "usuario ve seu lembrete" on public.planos_lembrete;
create policy "usuario ve seu lembrete" on public.planos_lembrete
  for select using (auth.uid() = user_id);
drop policy if exists "usuario cria seu lembrete" on public.planos_lembrete;
create policy "usuario cria seu lembrete" on public.planos_lembrete
  for insert with check (auth.uid() = user_id);
drop policy if exists "usuario muda seu lembrete" on public.planos_lembrete;
create policy "usuario muda seu lembrete" on public.planos_lembrete
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Envia os lembretes da faixa de 15 min atual (chamada pelo cron).
create or replace function public.planos_enviar_lembretes()
returns int language plpgsql security definer set search_path = public, net
as $$
declare
  v_agora timestamp := now() at time zone 'Europe/London';
  v_hoje date := v_agora::date;
  v_h int := extract(hour from v_agora);
  v_m int := (extract(minute from v_agora)::int / 15) * 15;
  v_msgs jsonb; v_lote jsonb; v_i int := 0; v_total int;
begin
  with alvo as (
    select l.user_id, g.dia_atual, p.dias, p.titulo
      from public.planos_lembrete l
      join public.planos_progresso g on g.user_id = l.user_id and g.ativo
      join public.planos_leitura p on p.id = g.plano_id
     where l.ativo and l.hora = v_h and l.minuto = v_m
       and l.enviado_em is distinct from v_hoje
       and g.dia_atual <= p.dias
       and g.ultima_leitura is distinct from v_hoje
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'to', pt.token,
           'title', case coalesce(pt.idioma, 'pt')
                      when 'en' then '📖 Your reading for today'
                      when 'es' then '📖 Tu lectura de hoy'
                      when 'fr' then '📖 Votre lecture du jour'
                      else '📖 Sua leitura de hoje' end,
           'body', a.titulo || ' · ' || case coalesce(pt.idioma, 'pt')
                      when 'en' then 'Day ' || a.dia_atual || ' of ' || a.dias
                      when 'es' then 'Día ' || a.dia_atual || ' de ' || a.dias
                      when 'fr' then 'Jour ' || a.dia_atual || ' sur ' || a.dias
                      else 'Dia ' || a.dia_atual || ' de ' || a.dias end,
           'sound', 'default', 'channelId', 'default',
           'data', jsonb_build_object('type', 'plano_leitura'))), '[]'::jsonb)
    into v_msgs
    from alvo a join public.push_tokens pt on pt.user_id = a.user_id;

  -- Marca o dia mesmo para quem nao tem token, para nao tentar de novo.
  update public.planos_lembrete l set enviado_em = v_hoje
   where l.ativo and l.hora = v_h and l.minuto = v_m and l.enviado_em is distinct from v_hoje;

  v_total := jsonb_array_length(v_msgs);
  -- A Expo aceita ate 100 mensagens por envio.
  while v_i < v_total loop
    select jsonb_agg(e) into v_lote
      from (select e from jsonb_array_elements(v_msgs) with ordinality as x(e, n)
             where n > v_i and n <= v_i + 100) s;
    begin
      perform net.http_post(
        url := 'https://exp.host/--/api/v2/push/send',
        body := v_lote,
        headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
        timeout_milliseconds := 15000);
    exception when others then null;
    end;
    v_i := v_i + 100;
  end loop;
  return v_total;
end $$;
revoke execute on function public.planos_enviar_lembretes() from public, anon, authenticated;

select cron.unschedule('planos-lembrete-diario') where exists (select 1 from cron.job where jobname = 'planos-lembrete-diario');
select cron.schedule('planos-lembrete-diario', '*/15 * * * *', $job$ select public.planos_enviar_lembretes(); $job$);
