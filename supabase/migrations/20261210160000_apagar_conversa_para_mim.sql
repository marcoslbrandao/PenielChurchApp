-- ============================================================================
-- Apagar conversa só para mim (pedido do Marcos, 10/12/2026)
-- Na aba Conversas, arrastar a conversa para o lado e apagar. Como no
-- WhatsApp: some SÓ para quem apagou; a outra pessoa continua vendo tudo.
-- Se chegar mensagem nova depois, a conversa volta para a lista, mas só com
-- as mensagens de depois do "apagar" (as antigas continuam escondidas).
-- Supervisão de proteção e responsáveis não mudam (funções próprias).
-- ============================================================================

create table if not exists public.conversa_apagadas (
  user_id     uuid not null references auth.users(id) on delete cascade,
  conversa_id uuid not null references public.conversas_privadas(id) on delete cascade,
  apagada_em  timestamptz not null default now(),
  primary key (user_id, conversa_id)
);
alter table public.conversa_apagadas enable row level security;

drop policy if exists "conversa apagadas: so a propria" on public.conversa_apagadas;
create policy "conversa apagadas: so a propria"
  on public.conversa_apagadas for select to authenticated
  using (user_id = auth.uid());
-- Sem policy de escrita: só pela função abaixo.

create or replace function public.apagar_conversa_para_mim(p_conversa uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.participo_da_conversa(p_conversa) then return false; end if;
  insert into public.conversa_apagadas (user_id, conversa_id, apagada_em)
  values (auth.uid(), p_conversa, now())
  on conflict (user_id, conversa_id) do update set apagada_em = excluded.apagada_em;
  -- Nada fica "não lido" do que foi apagado.
  insert into public.conversa_leituras (user_id, conversa_id, lida_em)
  values (auth.uid(), p_conversa, now())
  on conflict (user_id, conversa_id) do update set lida_em = excluded.lida_em;
  return true;
end;
$$;
revoke all on function public.apagar_conversa_para_mim(uuid) from public, anon;
grant execute on function public.apagar_conversa_para_mim(uuid) to authenticated;

-- Mensagens de antes do "apagar" deixam de aparecer para quem apagou.
-- Restritiva: soma com as regras que já existem (só a conversa, bloqueio).
drop policy if exists "apagada para mim esconde as antigas" on public.conversa_mensagens;
create policy "apagada para mim esconde as antigas"
  on public.conversa_mensagens as restrictive for select to authenticated
  using (created_at > coalesce(
    (select a.apagada_em from public.conversa_apagadas a
      where a.user_id = auth.uid() and a.conversa_id = conversa_mensagens.conversa_id),
    '-infinity'::timestamptz));

-- Lista de conversas: mesma de 20261201150000, respeitando o "apagar".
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
    select mi.*, ap.apagada_em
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
        and m.created_at > coalesce(mi.apagada_em, '-infinity'::timestamptz)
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
       and m.created_at > coalesce(mi.apagada_em, '-infinity'::timestamptz)
     order by m.created_at desc
     limit 1
  ) u on true
  -- Apagada e sem mensagem nova: some da lista (grupo também).
  where u.created_at is not null
     or (mi.apagada_em is null and (mi.grupo or mi.created_at > now() - interval '1 day'))
  order by coalesce(u.created_at, mi.created_at) desc;
$$;
