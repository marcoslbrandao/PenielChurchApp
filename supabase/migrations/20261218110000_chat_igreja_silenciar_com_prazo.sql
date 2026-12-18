-- Chat da Igreja: silenciar por 8 horas / 1 semana respeita o prazo (18/12/2026).
-- O app desliga profiles.push_chat_igreja e guarda o "ate" em chat_mudos
-- (chave 'geral'). Aqui o servidor religa a chave quando o prazo vence.

create or replace function public.reativar_chat_igreja_vencido()
returns void
language sql
volatile
security definer
set search_path = public
as $$
  update public.profiles p
     set push_chat_igreja = true
    from public.chat_mudos m
   where m.chave = 'geral' and m.ate is not null and m.ate <= now()
     and m.user_id = p.id;
  delete from public.chat_mudos
   where chave = 'geral' and ate is not null and ate <= now();
$$;
revoke all on function public.reativar_chat_igreja_vencido() from public, anon, authenticated;

-- A limpeza diaria religa antes de apagar os prazos vencidos.
create or replace function public.limpar_enquetes_e_mudos()
returns void
language sql
volatile
security definer
set search_path = public
as $$
  select public.reativar_chat_igreja_vencido();
  delete from public.chat_enquetes e
   where e.created_at < now() - interval '15 days'
     and not exists (select 1 from public.conversa_mensagens m where m.enquete_id = e.id);
  delete from public.chat_mudos where ate is not null and ate < now();
$$;
revoke all on function public.limpar_enquetes_e_mudos() from public, anon, authenticated;

do $$
declare v_job bigint;
begin
  select jobid into v_job from cron.job where jobname = 'reativar-chat-igreja';
  if v_job is not null then perform cron.unschedule(v_job); end if;
end $$;
select cron.schedule('reativar-chat-igreja', '*/10 * * * *', $$ select public.reativar_chat_igreja_vencido(); $$);
