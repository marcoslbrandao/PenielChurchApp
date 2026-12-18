-- ============================================================================
-- Conversas: arquivar e marcar como não lida (pacote de 03/12/2026, feito em
-- 18/12/2026). Como no WhatsApp, vale só para quem fez:
--   • arquivada: some da lista principal e vai para "Arquivadas"; continua
--     arquivada mesmo com mensagem nova; não conta no número de não lidas.
--   • não lida: a conversa mostra a bolinha até a pessoa abrir de novo.
-- ============================================================================

create table if not exists public.conversa_estado (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  conversa_id uuid not null references public.conversas_privadas(id) on delete cascade,
  arquivada   boolean not null default false,
  nao_lida    boolean not null default false,
  primary key (user_id, conversa_id)
);
alter table public.conversa_estado enable row level security;
drop policy if exists "estado: so o meu" on public.conversa_estado;
create policy "estado: so o meu"
  on public.conversa_estado for select to authenticated
  using (user_id = auth.uid());

create or replace function public.conversa_arquivar(p_conversa uuid, p_arquivar boolean)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if not public.participo_da_conversa(p_conversa) then return false; end if;
  insert into public.conversa_estado (user_id, conversa_id, arquivada)
  values (auth.uid(), p_conversa, coalesce(p_arquivar, false))
  on conflict (user_id, conversa_id) do update set arquivada = excluded.arquivada;
  return true;
end;
$$;
revoke all on function public.conversa_arquivar(uuid, boolean) from public, anon;
grant execute on function public.conversa_arquivar(uuid, boolean) to authenticated;

create or replace function public.conversa_marcar_nao_lida(p_conversa uuid, p_nao_lida boolean)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if not public.participo_da_conversa(p_conversa) then return false; end if;
  insert into public.conversa_estado (user_id, conversa_id, nao_lida)
  values (auth.uid(), p_conversa, coalesce(p_nao_lida, false))
  on conflict (user_id, conversa_id) do update set nao_lida = excluded.nao_lida;
  return true;
end;
$$;
revoke all on function public.conversa_marcar_nao_lida(uuid, boolean) from public, anon;
grant execute on function public.conversa_marcar_nao_lida(uuid, boolean) to authenticated;

-- Abriu a conversa (conversa_marcar_lido grava em conversa_leituras): tira o
-- "não lida" manual.
create or replace function public.conversa_estado_ao_ler()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.conversa_estado set nao_lida = false
   where user_id = new.user_id and conversa_id = new.conversa_id and nao_lida;
  return new;
end;
$$;
drop trigger if exists conversa_estado_ao_ler_trg on public.conversa_leituras;
create trigger conversa_estado_ao_ler_trg
  after insert or update on public.conversa_leituras
  for each row execute function public.conversa_estado_ao_ler();

-- Estado das minhas conversas (o app junta com minhas_conversas()).
create or replace function public.meus_estados_de_conversa()
returns table (conversa_id uuid, arquivada boolean, nao_lida boolean)
language sql
stable
security definer
set search_path = public
as $$
  select e.conversa_id, e.arquivada, e.nao_lida
    from public.conversa_estado e
   where e.user_id = auth.uid() and (e.arquivada or e.nao_lida);
$$;
revoke all on function public.meus_estados_de_conversa() from public, anon;
grant execute on function public.meus_estados_de_conversa() to authenticated;

-- Número do ícone de Conversas: arquivadas não contam; "não lida" manual
-- conta 1 quando não há mensagem nova.
create or replace function public.conversas_nao_lidas()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(case when c.nao_lidas > 0 then c.nao_lidas
                           when e.nao_lida then 1 else 0 end), 0)::int
    from public.minhas_conversas() c
    left join public.conversa_estado e on e.conversa_id = c.conversa_id and e.user_id = auth.uid()
   where not c.silenciada and not coalesce(e.arquivada, false);
$$;
