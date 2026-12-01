-- ============================================================================
-- Grupos de conversa criados pelos membros (pedido do Marcos, 01/12/2026)
--
-- Exemplo do Marcos: "vamos fazer o aniversário de alguém e criamos um grupo
-- para organizar a festa — lógico que a pessoa não pode estar lá dentro".
--
-- Regras de produto (decididas pelo Marcos em 01/12/2026):
--   • Qualquer MEMBRO cria um grupo, dá um nome e escolhe quem entra.
--   • Quem cria é o dono: adiciona, tira gente, muda o nome e, no fim,
--     APAGA o grupo com tudo dentro.
--   • Mensagens somem em 15 dias, como nos outros chats.
--   • Sem a proteção de menores da conversa privada: num grupo todos
--     acompanham a conversa, então ninguém fica sozinho com um adulto.
--     Só para GRUPOS — conversa a dois continua com a regra de sempre.
--     Por isso: se o grupo ficar só com um adulto e um menor (o resto
--     saiu), as mensagens param (vira conversa a dois).
--   • Bloquear, denunciar, suspensão e "o admin não lê" valem igual à
--     conversa privada.
--   • Toda mensagem notifica, como no WhatsApp.
--
-- Como foi feito: o grupo é uma conversa da MESMA tabela das privadas
-- (`conversas_privadas`, com `grupo = true`), com os participantes em
-- `conversa_membros`. Assim as mensagens, reações, "visto", anexos (bucket
-- `chat-privado`), denúncias, limpeza de 15 dias e Realtime são os mesmos —
-- e a tela do app também.
--
-- Pode rodar de novo sem estragar nada.
-- ============================================================================

begin;

-- ─── 1. Conversa em grupo ───────────────────────────────────────────────────
alter table public.conversas_privadas add column if not exists grupo boolean not null default false;
alter table public.conversas_privadas add column if not exists nome  text;
alter table public.conversas_privadas add column if not exists dono  uuid references auth.users(id) on delete set null;

alter table public.conversas_privadas alter column user_a drop not null;
alter table public.conversas_privadas alter column user_b drop not null;

alter table public.conversas_privadas drop constraint if exists conversas_privadas_forma;
alter table public.conversas_privadas add constraint conversas_privadas_forma check (
  (grupo and user_a is null and user_b is null and char_length(btrim(coalesce(nome, ''))) between 1 and 60)
  or (not grupo and user_a is not null and user_b is not null)
);

create table if not exists public.conversa_membros (
  conversa_id uuid not null references public.conversas_privadas(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  por         uuid references auth.users(id) on delete set null,
  entrou_em   timestamptz not null default now(),
  primary key (conversa_id, user_id)
);
create index if not exists conversa_membros_user_idx on public.conversa_membros (user_id);
alter table public.conversa_membros enable row level security;
-- Sem policy de escrita: entra e sai só pelas funções abaixo.


-- ─── 2. "Participo desta conversa?" passa a valer para grupos ──────────────
-- Tudo o que já usa esta função (mensagens, reações, leituras, Storage,
-- denúncias, "visto") passa a funcionar no grupo sem mais nada.
create or replace function public.participo_da_conversa(p_conversa uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.conversas_privadas c
                  where c.id = p_conversa and not c.grupo and auth.uid() in (c.user_a, c.user_b))
      or exists (select 1 from public.conversa_membros cm
                  where cm.conversa_id = p_conversa and cm.user_id = auth.uid());
$$;

create or replace function public.participo_da_mensagem(p_mensagem uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.conversa_mensagens m
                  where m.id = p_mensagem and public.participo_da_conversa(m.conversa_id));
$$;

drop policy if exists "conversas: os dois leem" on public.conversas_privadas;
create policy "conversas: os dois leem"
  on public.conversas_privadas for select to authenticated
  using (auth.uid() = user_a or auth.uid() = user_b or public.participo_da_conversa(id));

drop policy if exists "conversa membros: participantes veem" on public.conversa_membros;
create policy "conversa membros: participantes veem"
  on public.conversa_membros for select to authenticated
  using (public.participo_da_conversa(conversa_id));

create or replace function public.eh_grupo_conversa(p_conversa uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select grupo from public.conversas_privadas where id = p_conversa), false);
$$;
revoke all on function public.eh_grupo_conversa(uuid) from public, anon, authenticated;


-- ─── 3. Regras de envio ─────────────────────────────────────────────────────
create or replace function public.conversa_regras_de_envio()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_outro uuid;
  v_hora  int;
  v_n     int;
  v_a     uuid;
  v_b     uuid;
begin
  if not public.participo_da_conversa(new.conversa_id) then
    raise exception 'peniel_sem_acesso';
  end if;

  -- Grupo: só membros da igreja, sem a proteção de menores — exceto quando
  -- sobram só duas pessoas, aí vale a regra da conversa a dois.
  if public.eh_grupo_conversa(new.conversa_id) then
    if not public.eh_membro_conta(new.autor_id) then raise exception 'peniel_sem_acesso'; end if;
    if public.estou_suspenso_dos_chats() then raise exception 'peniel_suspenso'; end if;
    select count(*), min(user_id::text)::uuid, max(user_id::text)::uuid into v_n, v_a, v_b
      from public.conversa_membros where conversa_id = new.conversa_id;
    if v_n = 2 and public.par_protegido(v_a, v_b) then
      raise exception 'peniel_grupo_dois';
    end if;
    new.protegida := false;
    new.created_at := now();
    return new;
  end if;

  -- Conversa a dois: igual a antes (20261111220000).
  v_outro := public.outro_da_conversa(new.conversa_id, new.autor_id);
  if not public.eh_membro_conta(new.autor_id) or not public.eh_membro_conta(v_outro) then
    raise exception 'peniel_sem_acesso';
  end if;
  if public.estou_suspenso_dos_chats() then
    raise exception 'peniel_suspenso';
  end if;
  if public.bloqueio_entre(new.autor_id, v_outro) then
    raise exception 'peniel_bloqueado';
  end if;
  if not coalesce((select aceita_privadas from public.profiles where id = v_outro), true) then
    raise exception 'peniel_nao_aceita';
  end if;

  new.protegida := public.par_protegido(new.autor_id, v_outro);
  if new.protegida then
    v_hora := extract(hour from (now() at time zone 'Europe/London'))::int;
    if v_hora >= 22 or v_hora < 7 then
      raise exception 'peniel_fora_do_horario';
    end if;
  end if;
  new.created_at := now();
  return new;
end;
$$;


-- ─── 4. Push ────────────────────────────────────────────────────────────────
-- Conversa a dois: igual a 20261111230000 (toda mensagem notifica).
-- Grupo: todos os participantes menos o autor e quem bloqueou o autor.
-- Título com o nome do grupo; corpo "Nome: mensagem", como no WhatsApp.
create or replace function public.conversa_push()
returns trigger
language plpgsql
security definer
set search_path = public, net
as $$
declare
  v_grupo boolean;
  v_nome  text;
  v_corpo text;
  v_msgs  jsonb;
begin
  select c.grupo, c.nome into v_grupo, v_nome from public.conversas_privadas c where c.id = new.conversa_id;

  v_corpo := case new.tipo
    when 'imagem'  then '📷 Foto'
    when 'audio'   then '🎤 Mensagem de voz'
    when 'video'   then '🎬 Vídeo'
    when 'arquivo' then '📎 ' || coalesce(new.midia_nome, 'Arquivo')
    else new.texto end;

  if coalesce(v_grupo, false) then
    select jsonb_agg(jsonb_build_object(
             'to', t.token,
             'title', '👥 ' || coalesce(v_nome, 'Grupo'),
             'body', left(new.autor_nome || ': ' || coalesce(v_corpo, ''), 140),
             'sound', 'default',
             'channelId', 'default',
             'data', jsonb_build_object('type', 'conversa', 'id', new.conversa_id)))
      into v_msgs
      from (select distinct pt.token
              from public.conversa_membros cm
              join public.push_tokens pt on pt.user_id = cm.user_id
             where cm.conversa_id = new.conversa_id
               and cm.user_id <> new.autor_id
               and not public.bloqueio_entre(cm.user_id, new.autor_id)) t;
  else
    select jsonb_agg(jsonb_build_object(
             'to', t.token,
             'title', '💬 ' || new.autor_nome,
             'body', left(coalesce(v_corpo, ''), 140),
             'sound', 'default',
             'channelId', 'default',
             'data', jsonb_build_object('type', 'conversa', 'id', new.conversa_id)))
      into v_msgs
      from (select distinct pt.token from public.push_tokens pt
             where pt.user_id = public.outro_da_conversa(new.conversa_id, new.autor_id)) t;
  end if;

  if v_msgs is not null then
    perform net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      body := v_msgs,
      headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
      timeout_milliseconds := 15000
    );
  end if;
  return new;
exception when others then
  -- Push nunca derruba o envio da mensagem.
  return new;
end;
$$;

-- "Você foi adicionado ao grupo X" (criar e adicionar).
create or replace function public.grupo_avisar_adicionados(p_conversa uuid, p_users uuid[])
returns void
language plpgsql
security definer
set search_path = public, net
as $$
declare v_nome text; v_quem text; v_msgs jsonb;
begin
  select nome into v_nome from public.conversas_privadas where id = p_conversa;
  select coalesce(nullif(btrim(full_name), ''), 'Um membro') into v_quem from public.profiles where id = auth.uid();
  select jsonb_agg(jsonb_build_object(
           'to', t.token,
           'title', '👥 ' || coalesce(v_nome, 'Grupo'),
           'body', coalesce(v_quem, 'Um membro') || ' adicionou você ao grupo.',
           'sound', 'default',
           'channelId', 'default',
           'data', jsonb_build_object('type', 'conversa', 'id', p_conversa)))
    into v_msgs
    from (select distinct pt.token from public.push_tokens pt where pt.user_id = any(p_users)) t;
  if v_msgs is not null then
    perform net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      body := v_msgs,
      headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
      timeout_milliseconds := 15000
    );
  end if;
exception when others then
  return;
end;
$$;
revoke all on function public.grupo_avisar_adicionados(uuid, uuid[]) from public, anon, authenticated;


-- ─── 5. RPCs do app ─────────────────────────────────────────────────────────

-- Quem pode entrar num grupo meu: membro da igreja, sem bloqueio comigo e
-- que aceita mensagens (a mesma lista do "Nova conversa").
create or replace function public.pode_entrar_no_grupo(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user is not null
     and p_user <> auth.uid()
     and public.eh_membro_conta(p_user)
     and not public.bloqueio_entre(auth.uid(), p_user)
     and coalesce((select aceita_privadas from public.profiles where id = p_user), true);
$$;
revoke all on function public.pode_entrar_no_grupo(uuid) from public, anon, authenticated;

create or replace function public.sou_dono_do_grupo(p_conversa uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.conversas_privadas c
                  where c.id = p_conversa and c.grupo and c.dono = auth.uid())
     and exists (select 1 from public.conversa_membros cm
                  where cm.conversa_id = p_conversa and cm.user_id = auth.uid());
$$;
revoke all on function public.sou_dono_do_grupo(uuid) from public, anon, authenticated;

-- Criar grupo. Devolve { status, conversa_id }.
-- status: ok | sem_acesso | nome | poucos (precisa de pelo menos 2 pessoas
-- além de quem cria — com uma só, é conversa privada).
create or replace function public.criar_grupo_conversa(p_nome text, p_membros uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_eu   uuid := auth.uid();
  v_nome text := btrim(coalesce(p_nome, ''));
  v_ok   uuid[];
  v_id   uuid;
begin
  if v_eu is null or not public.is_membro() then
    return jsonb_build_object('status', 'sem_acesso');
  end if;
  if public.estou_suspenso_dos_chats() then
    return jsonb_build_object('status', 'sem_acesso');
  end if;
  if char_length(v_nome) not between 1 and 60 then
    return jsonb_build_object('status', 'nome');
  end if;

  select coalesce(array_agg(distinct u), '{}') into v_ok
    from unnest(coalesce(p_membros, '{}')) u
   where public.pode_entrar_no_grupo(u);
  if coalesce(array_length(v_ok, 1), 0) < 2 then
    return jsonb_build_object('status', 'poucos');
  end if;
  if array_length(v_ok, 1) > 255 then
    v_ok := v_ok[1:255];
  end if;

  insert into public.conversas_privadas (grupo, nome, dono, user_a, user_b)
  values (true, v_nome, v_eu, null, null)
  returning id into v_id;

  insert into public.conversa_membros (conversa_id, user_id, por) values (v_id, v_eu, v_eu);
  insert into public.conversa_membros (conversa_id, user_id, por)
  select v_id, u, v_eu from unnest(v_ok) u
  on conflict do nothing;

  perform public.grupo_avisar_adicionados(v_id, v_ok);
  return jsonb_build_object('status', 'ok', 'conversa_id', v_id);
end;
$$;
revoke all on function public.criar_grupo_conversa(text, uuid[]) from public, anon;
grant execute on function public.criar_grupo_conversa(text, uuid[]) to authenticated;

-- Participantes do grupo (para a tela "Dados do grupo").
create or replace function public.grupo_conversa_membros(p_conversa uuid)
returns table (user_id uuid, nome text, foto text, dono boolean)
language sql
stable
security definer
set search_path = public
as $$
  select cm.user_id,
         coalesce(nullif(btrim(p.full_name), ''), 'Membro'),
         p.avatar_url,
         c.dono = cm.user_id
    from public.conversa_membros cm
    join public.conversas_privadas c on c.id = cm.conversa_id
    left join public.profiles p on p.id = cm.user_id
   where cm.conversa_id = p_conversa
     and public.participo_da_conversa(p_conversa)
   order by (c.dono = cm.user_id) desc, p.full_name;
$$;
revoke all on function public.grupo_conversa_membros(uuid) from public, anon;
grant execute on function public.grupo_conversa_membros(uuid) to authenticated;

-- Adicionar pessoas (só o dono). Devolve quantas entraram.
create or replace function public.grupo_conversa_adicionar(p_conversa uuid, p_membros uuid[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare v_novos uuid[]; v_total int;
begin
  if not public.sou_dono_do_grupo(p_conversa) then return 0; end if;
  select count(*) into v_total from public.conversa_membros where conversa_id = p_conversa;

  select coalesce(array_agg(distinct u), '{}') into v_novos
    from unnest(coalesce(p_membros, '{}')) u
   where public.pode_entrar_no_grupo(u)
     and not exists (select 1 from public.conversa_membros cm where cm.conversa_id = p_conversa and cm.user_id = u);
  if coalesce(array_length(v_novos, 1), 0) = 0 then return 0; end if;
  if v_total + array_length(v_novos, 1) > 256 then
    v_novos := v_novos[1:greatest(0, 256 - v_total)];
    if coalesce(array_length(v_novos, 1), 0) = 0 then return 0; end if;
  end if;

  insert into public.conversa_membros (conversa_id, user_id, por)
  select p_conversa, u, auth.uid() from unnest(v_novos) u
  on conflict do nothing;

  perform public.grupo_avisar_adicionados(p_conversa, v_novos);
  return array_length(v_novos, 1);
end;
$$;
revoke all on function public.grupo_conversa_adicionar(uuid, uuid[]) from public, anon;
grant execute on function public.grupo_conversa_adicionar(uuid, uuid[]) to authenticated;

-- Tirar alguém (só o dono; para sair do grupo é grupo_conversa_sair).
create or replace function public.grupo_conversa_remover(p_conversa uuid, p_user uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.sou_dono_do_grupo(p_conversa) or p_user = auth.uid() then return false; end if;
  delete from public.conversa_membros where conversa_id = p_conversa and user_id = p_user;
  if not found then return false; end if;
  delete from public.conversa_leituras where conversa_id = p_conversa and user_id = p_user;
  return true;
end;
$$;
revoke all on function public.grupo_conversa_remover(uuid, uuid) from public, anon;
grant execute on function public.grupo_conversa_remover(uuid, uuid) to authenticated;

-- Sair do grupo. Se o dono sai, quem está há mais tempo vira dono. Se não
-- sobra ninguém, o grupo é apagado.
create or replace function public.grupo_conversa_sair(p_conversa uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare v_novo uuid;
begin
  if not public.eh_grupo_conversa(p_conversa) then return false; end if;
  delete from public.conversa_membros where conversa_id = p_conversa and user_id = auth.uid();
  if not found then return false; end if;
  delete from public.conversa_leituras where conversa_id = p_conversa and user_id = auth.uid();

  select cm.user_id into v_novo from public.conversa_membros cm
   where cm.conversa_id = p_conversa order by cm.entrou_em, cm.user_id limit 1;
  if v_novo is null then
    delete from public.conversas_privadas where id = p_conversa;
  else
    update public.conversas_privadas set dono = v_novo
     where id = p_conversa and (dono is null or dono = auth.uid());
  end if;
  return true;
end;
$$;
revoke all on function public.grupo_conversa_sair(uuid) from public, anon;
grant execute on function public.grupo_conversa_sair(uuid) to authenticated;

create or replace function public.grupo_conversa_renomear(p_conversa uuid, p_nome text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare v_nome text := btrim(coalesce(p_nome, ''));
begin
  if not public.sou_dono_do_grupo(p_conversa) then return false; end if;
  if char_length(v_nome) not between 1 and 60 then return false; end if;
  update public.conversas_privadas set nome = v_nome where id = p_conversa;
  return true;
end;
$$;
revoke all on function public.grupo_conversa_renomear(uuid, text) from public, anon;
grant execute on function public.grupo_conversa_renomear(uuid, text) to authenticated;

-- Apagar o grupo com TUDO dentro (só o dono). As mensagens, reações e
-- leituras saem em cascata; fotos, vídeos e áudios viram órfãos e a
-- limpar-audios-chat (3h30) apaga do Storage. Denúncia aberta guarda a cópia.
create or replace function public.grupo_conversa_apagar(p_conversa uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.sou_dono_do_grupo(p_conversa) then return false; end if;
  delete from public.conversas_privadas where id = p_conversa and grupo;
  return found;
end;
$$;
revoke all on function public.grupo_conversa_apagar(uuid) from public, anon;
grant execute on function public.grupo_conversa_apagar(uuid) to authenticated;


-- ─── 6. Lista da aba Conversas (privadas + grupos) ──────────────────────────
-- Colunas novas no fim (o app antigo ignora): grupo, membros, dono,
-- ultima_autor. No grupo, `outro_nome` é o nome do grupo e `outro_id` é nulo.
drop function if exists public.minhas_conversas();
create function public.minhas_conversas()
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
  ultima_autor  text
)
language sql
stable
security definer
set search_path = public
as $$
  with minhas as (
    select c.id,
           case when c.user_a = auth.uid() then c.user_b else c.user_a end as outro,
           c.created_at, c.ultima_em, false as grupo, null::text as nome, false as dono
      from public.conversas_privadas c
     where not c.grupo
       and auth.uid() in (c.user_a, c.user_b)
       and public.is_membro()
    union all
    select c.id, null::uuid, c.created_at, c.ultima_em, true, c.nome, c.dono = auth.uid()
      from public.conversas_privadas c
      join public.conversa_membros cm on cm.conversa_id = c.id and cm.user_id = auth.uid()
     where c.grupo
       and public.is_membro()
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
        and m.created_at > coalesce((select l.lida_em from public.conversa_leituras l
                                       where l.user_id = auth.uid() and l.conversa_id = mi.id), 'epoch'::timestamptz)),
    case when mi.grupo then false else public.par_protegido(auth.uid(), mi.outro) end,
    mi.grupo,
    case when mi.grupo then (select count(*)::int from public.conversa_membros x where x.conversa_id = mi.id) else 2 end,
    mi.dono,
    u.autor_nome
  from minhas mi
  left join public.profiles p on p.id = mi.outro
  left join lateral (
    select m.tipo, m.texto, m.autor_id, m.autor_nome, m.created_at
      from public.conversa_mensagens m
     where m.conversa_id = mi.id and not public.eu_bloqueei(m.autor_id)
     order by m.created_at desc
     limit 1
  ) u on true
  -- Privada vazia só aparece no dia em que foi aberta; grupo aparece sempre.
  where mi.grupo or u.created_at is not null or mi.created_at > now() - interval '1 day'
  order by coalesce(u.created_at, mi.created_at) desc;
$$;
revoke all on function public.minhas_conversas() from public, anon;
grant execute on function public.minhas_conversas() to authenticated;

create or replace function public.conversas_nao_lidas()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(nao_lidas), 0)::int from public.minhas_conversas();
$$;
revoke all on function public.conversas_nao_lidas() from public, anon;
grant execute on function public.conversas_nao_lidas() to authenticated;


-- ─── 7. Denúncia diz se foi em grupo ────────────────────────────────────────
-- Mesmo texto do aviso ao admin, só trocando "conversa privada" por
-- "grupo de conversa" quando for o caso. O resto da função não muda.
do $$
declare v_def text;
begin
  select pg_get_functiondef('public.denunciar_mensagem(text, uuid, text)'::regprocedure) into v_def;
  if v_def is not null and position('grupo de conversa' in v_def) = 0 then
    v_def := replace(v_def,
      $r$v_onde := 'conversa privada';$r$,
      $r$v_onde := case when public.eh_grupo_conversa(v_grupo::uuid) then 'grupo de conversa' else 'conversa privada' end;$r$);
    execute v_def;
  end if;
end $$;


-- ─── 8. Limpeza ─────────────────────────────────────────────────────────────
-- Igual a antes, mas o grupo vazio NÃO é apagado sozinho (quem apaga é o
-- dono). Grupo sem ninguém dentro sai.
create or replace function public.limpar_conversas_privadas()
returns void
language sql
volatile
security definer
set search_path = public
as $$
  delete from public.conversa_mensagens
   where (not protegida and created_at < now() - interval '15 days')
      or (protegida and created_at < now() - interval '4 months');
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


-- ─── 9. Realtime: lista ao vivo quando alguém me põe num grupo ──────────────
do $$
begin
  begin alter publication supabase_realtime add table public.conversa_membros; exception when duplicate_object then null; end;
end $$;

commit;

select 'ok: grupos de conversa' as resultado;
