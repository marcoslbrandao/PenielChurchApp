-- ============================================================================
-- Chats: transcrição de áudio e mensagem agendada (pacote de 03/12/2026,
-- feito em 18/12/2026). Iguais em TODOS os chats (Igreja, grupos, Banda,
-- conversas privadas e grupos de conversa).
-- ============================================================================

-- ─── 1. Transcrição de áudio ────────────────────────────────────────────────
-- Cache por arquivo, escrito só pela Edge Function `transcrever-audio` (que
-- confere com o token de quem pediu se a pessoa vê a mensagem). Ninguém lê
-- direto: a função devolve o texto.
create table if not exists public.chat_transcricoes (
  midia_path text primary key,
  texto      text not null,
  created_at timestamptz not null default now()
);
alter table public.chat_transcricoes enable row level security;
-- (sem policies: só o service role)

-- ─── 2. Mensagem agendada ───────────────────────────────────────────────────
-- O app monta a linha da mensagem exatamente como mandaria agora
-- (lib/chatFonte.ts paraLinha) e guarda aqui com a hora. Um cron a cada
-- minuto envia COMO o autor: as regras de cada chat (horário de menor,
-- bloqueio, suspenso, quem pode escrever) e os pushes valem do mesmo jeito.
create table if not exists public.chat_agendadas (
  id         uuid primary key default gen_random_uuid(),
  autor_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  chave      text not null,
  tabela     text not null check (tabela in ('chat_geral_mensagens', 'grupo_chat_mensagens', 'banda_chat_mensagens', 'conversa_mensagens')),
  linha      jsonb not null check (octet_length(linha::text) <= 12000),
  resumo     text not null check (char_length(resumo) <= 200),
  enviar_em  timestamptz not null,
  status     text not null default 'pendente' check (status in ('pendente', 'enviada', 'falhou')),
  erro       text,
  created_at timestamptz not null default now()
);
create index if not exists chat_agendadas_pendentes_idx on public.chat_agendadas (enviar_em) where status = 'pendente';
alter table public.chat_agendadas enable row level security;

drop policy if exists "agendadas: so as minhas (ver)" on public.chat_agendadas;
create policy "agendadas: so as minhas (ver)"
  on public.chat_agendadas for select to authenticated
  using (autor_id = auth.uid());

drop policy if exists "agendadas: so as minhas (criar)" on public.chat_agendadas;
create policy "agendadas: so as minhas (criar)"
  on public.chat_agendadas for insert to authenticated
  with check (autor_id = auth.uid() and status = 'pendente'
              and public.eu_vejo_chave(chave)
              and enviar_em > now() and enviar_em < now() + interval '60 days'
              and (select count(*) from public.chat_agendadas a where a.autor_id = auth.uid() and a.status = 'pendente') < 30);

drop policy if exists "agendadas: so as minhas (cancelar)" on public.chat_agendadas;
create policy "agendadas: so as minhas (cancelar)"
  on public.chat_agendadas for delete to authenticated
  using (autor_id = auth.uid() and status = 'pendente');

create or replace function public.enviar_mensagens_agendadas()
returns int
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  a record; v_cols text; n int := 0;
begin
  for a in
    select * from public.chat_agendadas
     where status = 'pendente' and enviar_em <= now()
     order by enviar_em
     limit 200
     for update skip locked
  loop
    begin
      -- Age como o autor: auth.uid() devolve ele nos gatilhos e regras.
      perform set_config('request.jwt.claims', json_build_object('sub', a.autor_id, 'role', 'authenticated')::text, true);
      perform set_config('request.jwt.claim.sub', a.autor_id::text, true);
      if not public.eu_vejo_chave(a.chave) then raise exception 'peniel_sem_acesso'; end if;
      if public.estou_suspenso_dos_chats() then raise exception 'peniel_suspenso'; end if;
      select string_agg(quote_ident(k), ', ') into v_cols
        from jsonb_object_keys(a.linha - 'id' - 'created_at' - 'autor_id') k
       where exists (select 1 from information_schema.columns c
                      where c.table_schema = 'public' and c.table_name = a.tabela and c.column_name = k);
      execute format('insert into public.%I (%s, autor_id) select %s, $2 from jsonb_populate_record(null::public.%I, $1)',
                     a.tabela, v_cols, v_cols, a.tabela)
        using a.linha, a.autor_id;
      update public.chat_agendadas set status = 'enviada', erro = null where id = a.id;
      n := n + 1;
    exception when others then
      update public.chat_agendadas set status = 'falhou', erro = left(sqlerrm, 200) where id = a.id;
    end;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  -- Limpeza: enviadas/falhas com mais de 30 dias.
  delete from public.chat_agendadas where status <> 'pendente' and enviar_em < now() - interval '30 days';
  delete from public.chat_transcricoes where created_at < now() - interval '130 days';
  return n;
end;
$$;
revoke all on function public.enviar_mensagens_agendadas() from public, anon, authenticated;

do $$
declare v_job bigint;
begin
  select jobid into v_job from cron.job where jobname = 'enviar-mensagens-agendadas';
  if v_job is not null then perform cron.unschedule(v_job); end if;
end $$;
select cron.schedule('enviar-mensagens-agendadas', '* * * * *', $$ select public.enviar_mensagens_agendadas(); $$);
