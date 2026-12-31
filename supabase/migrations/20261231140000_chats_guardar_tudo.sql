-- ============================================================================
-- Chats: guardar tudo + limpeza so do meu lado (pedido do Marcos, 31/12/2026)
--
--   * As mensagens e os arquivos de todos os chats deixam de ser apagados em
--     15 dias. Ficam no arquivo geral da igreja (o proprio banco e o Storage).
--   * Cada pessoa pode ligar uma limpeza so do lado dela: 7, 15 ou 30 dias.
--     Sem linha em `chat_limpeza` = desligada = ve tudo.
--     E um filtro de leitura: nada e apagado do arquivo da igreja, e desligar
--     mostra de novo as mensagens antigas.
--   * Conversa protegida (adulto e menor de 18): continua com 4 meses.
--   * "Apagar para todos" continua apagando de verdade.
--   * O periodo para a igreja apagar o arquivo geral sera decidido depois.
--
-- ANTES de rodar: a politica de privacidade nova tem de estar no ar.
-- Pode rodar mais de uma vez.
-- ============================================================================

begin;

-- 1. A escolha de cada pessoa -------------------------------------------------
create table if not exists public.chat_limpeza (
  user_id       uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  dias          integer not null check (dias in (7, 15, 30)),
  atualizado_em timestamptz not null default now()
);
alter table public.chat_limpeza enable row level security;
revoke all on public.chat_limpeza from anon;
grant select, insert, update, delete on public.chat_limpeza to authenticated;

drop policy if exists "limpeza: so a minha" on public.chat_limpeza;
create policy "limpeza: so a minha"
  on public.chat_limpeza for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Mensagens de antes desta hora nao aparecem para mim.
create or replace function public.chat_meu_corte()
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select now() - make_interval(days => l.dias) from public.chat_limpeza l where l.user_id = auth.uid()),
    '-infinity'::timestamptz);
$$;
revoke all on function public.chat_meu_corte() from public, anon;
grant execute on function public.chat_meu_corte() to authenticated;

-- 2. Filtro nos quatro lugares onde moram mensagens ---------------------------
-- Restritiva: soma com as regras que ja existem. O `(select ...)` faz o
-- Postgres calcular a hora uma vez por consulta, nao uma vez por linha.
-- Excecao: mensagem com denuncia aberta continua visivel para o admin, senao
-- ele nao conseguiria apaga-la (o DELETE tambem passa por esta regra).
do $$
declare t text;
begin
  foreach t in array array['chat_geral_mensagens', 'grupo_chat_mensagens', 'banda_chat_mensagens'] loop
    execute format('drop policy if exists "minha limpeza esconde as antigas" on public.%I', t);
    execute format($p$
      create policy "minha limpeza esconde as antigas"
        on public.%1$I as restrictive for select to authenticated
        using (created_at > (select public.chat_meu_corte())
               or ((select public.is_admin()) and exists (
                     select 1 from public.chat_denuncias d
                      where d.mensagem_id = %1$I.id and d.status = 'aberta')))
    $p$, t);
  end loop;
end $$;

drop policy if exists "minha limpeza esconde as antigas" on public.conversa_mensagens;
create policy "minha limpeza esconde as antigas"
  on public.conversa_mensagens as restrictive for select to authenticated
  using (created_at > (select public.chat_meu_corte()));

-- 3. Lista de conversas: mesma de 20261210160000, respeitando a limpeza --------
create or replace function public.minhas_conversas()
returns table (
  conversa_id   uuid,
  outro_id      uuid,
  outro_nome    text,
  outro_foto    text,
  ultima_tipo   text,
  ultima_texto  text,
  ultima_minha  boolean,
  ultima_em     timestamptz,
  nao_lidas     integer,
  protegida     boolean,
  grupo         boolean,
  membros       integer,
  dono          boolean,
  ultima_autor  text,
  grupo_foto    text,
  silenciada    boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with minhas as (
    select c.id,
           case when c.user_a = auth.uid() then c.user_b else c.user_a end as outro,
           c.created_at, c.ultima_em, false as grupo, null::text as nome, false as dono, null::text as foto
      from public.conversas_privadas c
     where not c.grupo
       and auth.uid() in (c.user_a, c.user_b)
       and public.is_membro()
    union all
    select c.id, null::uuid, c.created_at, c.ultima_em, true, c.nome, c.dono = auth.uid(), c.foto_path
      from public.conversas_privadas c
      join public.conversa_membros cm on cm.conversa_id = c.id and cm.user_id = auth.uid()
     where c.grupo
       and public.is_membro()
  ),
  minhas_ap as (
    select mi.*, ap.apagada_em,
           greatest(coalesce(ap.apagada_em, '-infinity'::timestamptz), public.chat_meu_corte()) as desde
      from minhas mi
      left join public.conversa_apagadas ap on ap.conversa_id = mi.id and ap.user_id = auth.uid()
  )
  select
    mi.id,
    mi.outro,
    case when mi.grupo then coalesce(mi.nome, 'Grupo')
         else coalesce(nullif(btrim(p.full_name), ''), 'Membro') end,
    case when mi.grupo then null else p.avatar_url end,
    u.tipo,
    u.texto,
    u.autor_id = auth.uid(),
    coalesce(u.created_at, mi.created_at),
    (select count(*)::int from public.conversa_mensagens m
      where m.conversa_id = mi.id
        and m.autor_id <> auth.uid()
        and not public.eu_bloqueei(m.autor_id)
        and m.created_at > mi.desde
        and m.created_at > coalesce((select l.lida_em from public.conversa_leituras l
                                       where l.user_id = auth.uid() and l.conversa_id = mi.id), 'epoch'::timestamptz)),
    case when mi.grupo then false else public.par_protegido(auth.uid(), mi.outro) end,
    mi.grupo,
    case when mi.grupo then (select count(*)::int from public.conversa_membros x where x.conversa_id = mi.id) else 2 end,
    mi.dono,
    u.autor_nome,
    mi.foto,
    exists (select 1 from public.chat_mudos cmu where cmu.user_id = auth.uid()
             and cmu.chave = 'privada:' || mi.id::text and (cmu.ate is null or cmu.ate > now()))
  from minhas_ap mi
  left join public.profiles p on p.id = mi.outro
  left join lateral (
    select m.tipo, m.texto, m.autor_id, m.autor_nome, m.created_at
      from public.conversa_mensagens m
     where m.conversa_id = mi.id and not public.eu_bloqueei(m.autor_id)
       and m.created_at > mi.desde
     order by m.created_at desc
     limit 1
  ) u on true
  -- Apagada e sem mensagem nova: some da lista (grupo também).
  where u.created_at is not null
     or (mi.apagada_em is null and (mi.grupo or mi.created_at > now() - interval '1 day'))
  order by coalesce(u.created_at, mi.created_at) desc;
$$;

-- 4. Param as limpezas por tempo ----------------------------------------------
do $$
declare j record;
begin
  for j in select jobid from cron.job
            where jobname in ('limpar-chat-geral', 'limpar-chat-grupos-antigo', 'limpar-chat-banda') loop
    perform cron.unschedule(j.jobid);
  end loop;
end $$;

-- Conversas privadas: so a protegida continua com prazo (4 meses).
create or replace function public.limpar_conversas_privadas()
returns void
language sql
volatile
security definer
set search_path = public
as $$
  delete from public.conversa_mensagens
   where protegida and created_at < now() - interval '4 months';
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

-- Enquete e cartao agora saem junto com a mensagem, nunca pela idade.
create index if not exists chat_geral_enquete_idx on public.chat_geral_mensagens (enquete_id) where enquete_id is not null;
create index if not exists grupo_chat_enquete_idx on public.grupo_chat_mensagens (enquete_id) where enquete_id is not null;
create index if not exists banda_chat_enquete_idx on public.banda_chat_mensagens (enquete_id) where enquete_id is not null;
create index if not exists conversa_enquete_idx   on public.conversa_mensagens   (enquete_id) where enquete_id is not null;
create index if not exists chat_geral_cartao_idx  on public.chat_geral_mensagens (cartao_id) where cartao_id is not null;
create index if not exists grupo_chat_cartao_idx  on public.grupo_chat_mensagens (cartao_id) where cartao_id is not null;
create index if not exists banda_chat_cartao_idx  on public.banda_chat_mensagens (cartao_id) where cartao_id is not null;
create index if not exists conversa_cartao_idx    on public.conversa_mensagens   (cartao_id) where cartao_id is not null;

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
     and not exists (select 1 from public.chat_geral_mensagens m where m.enquete_id = e.id)
     and not exists (select 1 from public.grupo_chat_mensagens m where m.enquete_id = e.id)
     and not exists (select 1 from public.banda_chat_mensagens m where m.enquete_id = e.id)
     and not exists (select 1 from public.conversa_mensagens   m where m.enquete_id = e.id);
  delete from public.chat_mudos where ate is not null and ate < now();
$$;
revoke all on function public.limpar_enquetes_e_mudos() from public, anon, authenticated;

-- "Apagar so para mim": antes a marca vencia em 130 dias. Com tudo guardado,
-- a mensagem escondida voltaria a aparecer; agora a marca so sai quando a
-- mensagem nao existe mais.
create or replace function public.limpar_cartoes_e_ocultas()
returns void
language sql
volatile
security definer
set search_path = public
as $$
  delete from public.chat_cartoes c
   where c.created_at < now() - interval '15 days'
     and not exists (select 1 from public.chat_geral_mensagens m where m.cartao_id = c.id)
     and not exists (select 1 from public.grupo_chat_mensagens m where m.cartao_id = c.id)
     and not exists (select 1 from public.banda_chat_mensagens m where m.cartao_id = c.id)
     and not exists (select 1 from public.conversa_mensagens   m where m.cartao_id = c.id);
  delete from public.chat_ocultas o
   where not exists (select 1 from public.chat_geral_mensagens m where m.id = o.mensagem_id)
     and not exists (select 1 from public.grupo_chat_mensagens m where m.id = o.mensagem_id)
     and not exists (select 1 from public.banda_chat_mensagens m where m.id = o.mensagem_id)
     and not exists (select 1 from public.conversa_mensagens   m where m.id = o.mensagem_id);
$$;
revoke all on function public.limpar_cartoes_e_ocultas() from public, anon, authenticated;

commit;

-- Conferencia: tem de dar 4 regras e 0 limpezas por tempo.
select (select count(*) from pg_policies where policyname = 'minha limpeza esconde as antigas') as regras,
       (select count(*) from cron.job where command ~* 'delete from public\.(chat_geral|grupo_chat|banda_chat)_mensagens') as limpezas_por_tempo;
