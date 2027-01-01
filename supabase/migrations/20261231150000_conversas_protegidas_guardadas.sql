-- ============================================================================
-- Conversas protegidas tambem ficam guardadas (decisao do Marcos, 31/12/2026)
--
-- Ate aqui a conversa entre um adulto e um menor de 18 era apagada depois de
-- 4 meses. Agora fica guardada sem prazo, como as outras.
-- NAO muda: quem pode ler (so os supervisores de protecao, com motivo, registro
-- e aviso aos admins), o horario das 22h as 7h e o que os pais veem.
-- Pode rodar mais de uma vez.
-- ============================================================================
create or replace function public.limpar_conversas_privadas()
returns void
language sql
volatile
security definer
set search_path = public
as $$
  delete from public.conversas_privadas c
   where not c.grupo
     and c.ultima_em < now() - interval '15 days'
     and not exists (select 1 from public.conversa_mensagens m where m.conversa_id = c.id);
  delete from public.conversas_privadas c
   where c.grupo
     and not exists (select 1 from public.conversa_membros cm where cm.conversa_id = c.id);
  delete from public.codigos_vinculo where expira_em < now();
$$;
revoke all on function public.limpar_conversas_privadas() from public, anon, authenticated;

-- Conferencia: tem de dar false (nenhuma limpeza apaga mensagens privadas).
select pg_get_functiondef('public.limpar_conversas_privadas()'::regprocedure) ~* 'delete from public\.conversa_mensagens' as ainda_apaga;
