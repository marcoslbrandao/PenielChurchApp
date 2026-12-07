-- Plano "30 dias com os Salmos": uma leitura por dia (data de Londres),
-- sequencia de dias seguidos e "desfazer" a marcacao do dia.
-- O app novo usa as RPCs plano_salmos_*; versoes antigas continuam fazendo
-- update direto em dia_atual, e o trigger abaixo mantem os campos novos em dia.

alter table public.reading_plan_progress
  add column if not exists ultima_leitura     date,
  add column if not exists leitura_anterior   date,
  add column if not exists sequencia          int not null default 0,
  add column if not exists sequencia_anterior int not null default 0;

-- Quem ja tinha avancado: a ultima marcacao conta como a ultima leitura.
update public.reading_plan_progress
   set ultima_leitura = (atualizado_em at time zone 'Europe/London')::date,
       sequencia = 1
 where dia_atual > 1 and ultima_leitura is null;

create or replace function public.plano_salmos_hoje()
returns date language sql stable
as $$ select (now() at time zone 'Europe/London')::date $$;

-- Mantem ultima_leitura/sequencia quando dia_atual sobe 1 (app antigo e RPC).
create or replace function public.reading_plan_progress_dia()
returns trigger language plpgsql set search_path = public
as $$
declare hoje date := public.plano_salmos_hoje();
begin
  if new.dia_atual = old.dia_atual + 1
     and new.ultima_leitura is not distinct from old.ultima_leitura then
    new.leitura_anterior   := old.ultima_leitura;
    new.sequencia_anterior := old.sequencia;
    new.sequencia := case
      when old.ultima_leitura = hoje     then old.sequencia
      when old.ultima_leitura = hoje - 1 then old.sequencia + 1
      else 1 end;
    new.ultima_leitura := hoje;
  elsif new.dia_atual = 1 and old.dia_atual <> 1
     and new.ultima_leitura is not distinct from old.ultima_leitura then
    -- "Reiniciar plano" do app antigo
    new.ultima_leitura := null;  new.leitura_anterior := null;
    new.sequencia := 0;          new.sequencia_anterior := 0;
  end if;
  return new;
end $$;

drop trigger if exists reading_plan_progress_dia on public.reading_plan_progress;
create trigger reading_plan_progress_dia
  before update on public.reading_plan_progress
  for each row execute function public.reading_plan_progress_dia();

-- Estado que o app mostra. Sem linha = ainda nao comecou (Dia 1).
create or replace function public.plano_salmos_json(r public.reading_plan_progress)
returns jsonb language sql stable set search_path = public
as $$
  select jsonb_build_object(
    'dia_atual',    coalesce(r.dia_atual, 1),
    'lido_hoje',    coalesce(r.ultima_leitura = public.plano_salmos_hoje(), false),
    'sequencia',    case when r.ultima_leitura >= public.plano_salmos_hoje() - 1
                         then coalesce(r.sequencia, 0) else 0 end,
    'dias_sem_ler', case when r.ultima_leitura is null then null
                         else public.plano_salmos_hoje() - r.ultima_leitura end
  )
$$;

create or replace function public.plano_salmos_estado()
returns jsonb language plpgsql set search_path = public
as $$
declare r public.reading_plan_progress;
begin
  select * into r from public.reading_plan_progress where user_id = auth.uid();
  return public.plano_salmos_json(r);
end $$;

-- Marca a leitura do dia. So uma por dia; no dia 31 o plano esta concluido.
create or replace function public.plano_salmos_marcar()
returns jsonb language plpgsql set search_path = public
as $$
declare r public.reading_plan_progress;
begin
  if auth.uid() is null then raise exception 'login necessario'; end if;
  insert into public.reading_plan_progress (user_id) values (auth.uid())
    on conflict (user_id) do nothing;
  select * into r from public.reading_plan_progress where user_id = auth.uid() for update;
  if r.dia_atual <= 30 and r.ultima_leitura is distinct from public.plano_salmos_hoje() then
    update public.reading_plan_progress
       set dia_atual = dia_atual + 1, atualizado_em = now()
     where user_id = auth.uid()
     returning * into r;
  end if;
  return public.plano_salmos_json(r);
end $$;

-- Desfaz a marcacao feita hoje (toque sem querer).
create or replace function public.plano_salmos_desfazer()
returns jsonb language plpgsql set search_path = public
as $$
declare r public.reading_plan_progress;
begin
  select * into r from public.reading_plan_progress where user_id = auth.uid() for update;
  if found and r.dia_atual > 1 and r.ultima_leitura = public.plano_salmos_hoje() then
    update public.reading_plan_progress
       set dia_atual = dia_atual - 1,
           ultima_leitura = leitura_anterior, leitura_anterior = null,
           sequencia = sequencia_anterior,    sequencia_anterior = 0,
           atualizado_em = now()
     where user_id = auth.uid()
     returning * into r;
  end if;
  return public.plano_salmos_json(r);
end $$;

create or replace function public.plano_salmos_reiniciar()
returns jsonb language plpgsql set search_path = public
as $$
declare r public.reading_plan_progress;
begin
  update public.reading_plan_progress
     set dia_atual = 1, ultima_leitura = null, leitura_anterior = null,
         sequencia = 0, sequencia_anterior = 0, atualizado_em = now()
   where user_id = auth.uid()
   returning * into r;
  return public.plano_salmos_json(r);
end $$;

revoke execute on function public.plano_salmos_estado(), public.plano_salmos_marcar(),
  public.plano_salmos_desfazer(), public.plano_salmos_reiniciar() from public, anon;
grant execute on function public.plano_salmos_estado(), public.plano_salmos_marcar(),
  public.plano_salmos_desfazer(), public.plano_salmos_reiniciar() to authenticated;
