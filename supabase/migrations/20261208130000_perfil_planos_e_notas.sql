-- Perfil (07/12/2026). Decisoes do Marcos: os tres numeros sao
--   Capitulos lidos · Notas · Planos concluidos (sai "Oracoes").
-- Cada numero abre a sua lista, com apagar item e "Zerar". Contam desde sempre.

-- Planos concluidos ficam registrados (reiniciar o plano nao apaga a conquista).
create table if not exists public.planos_concluidos (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  plano_id     text not null,
  titulo       text not null,
  dias         int  not null,
  concluido_em timestamptz not null default now()
);
create index if not exists planos_concluidos_user_idx on public.planos_concluidos (user_id, concluido_em desc);
alter table public.planos_concluidos enable row level security;
drop policy if exists "usuario ve seus planos concluidos" on public.planos_concluidos;
create policy "usuario ve seus planos concluidos" on public.planos_concluidos
  for select using (auth.uid() = user_id);
drop policy if exists "usuario apaga seus planos concluidos" on public.planos_concluidos;
create policy "usuario apaga seus planos concluidos" on public.planos_concluidos
  for delete using (auth.uid() = user_id);

-- Quem ja terminou algum plano entra na lista.
insert into public.planos_concluidos (user_id, plano_id, titulo, dias, concluido_em)
select g.user_id, g.plano_id, p.titulo, p.dias, g.atualizado_em
  from public.planos_progresso g join public.planos_leitura p on p.id = g.plano_id
 where g.dia_atual > p.dias
   and not exists (select 1 from public.planos_concluidos c where c.user_id = g.user_id and c.plano_id = g.plano_id);

-- Marcar leitura: ao terminar o ultimo dia, registra o plano concluido.
create or replace function public.plano_marcar()
returns jsonb language plpgsql security definer set search_path = public
as $$
declare r public.planos_progresso; v_total int; v_titulo text; hoje date := public.plano_salmos_hoje();
begin
  select * into r from public.planos_progresso where user_id = auth.uid() and ativo for update;
  if not found then return null; end if;
  select dias, titulo into v_total, v_titulo from public.planos_leitura where id = r.plano_id;
  if r.dia_atual <= v_total and r.ultima_leitura is distinct from hoje then
    update public.planos_progresso
       set dia_atual = dia_atual + 1,
           leitura_anterior = ultima_leitura, sequencia_anterior = sequencia,
           sequencia = case when ultima_leitura = hoje - 1 then sequencia + 1 else 1 end,
           ultima_leitura = hoje, atualizado_em = now()
     where user_id = r.user_id and plano_id = r.plano_id
     returning * into r;
    if r.dia_atual > v_total then
      insert into public.planos_concluidos (user_id, plano_id, titulo, dias)
      values (r.user_id, r.plano_id, v_titulo, v_total);
    end if;
  end if;
  return public.plano_json(r);
end $$;

-- Desfazer no dia em que concluiu tira o registro de hoje.
create or replace function public.plano_desfazer()
returns jsonb language plpgsql security definer set search_path = public
as $$
declare r public.planos_progresso; v_total int;
begin
  select * into r from public.planos_progresso where user_id = auth.uid() and ativo for update;
  if not found then return null; end if;
  select dias into v_total from public.planos_leitura where id = r.plano_id;
  if r.dia_atual > 1 and r.ultima_leitura = public.plano_salmos_hoje() then
    if r.dia_atual > v_total then
      delete from public.planos_concluidos
       where id = (select id from public.planos_concluidos
                    where user_id = r.user_id and plano_id = r.plano_id
                    order by concluido_em desc limit 1);
    end if;
    update public.planos_progresso
       set dia_atual = dia_atual - 1,
           ultima_leitura = leitura_anterior, leitura_anterior = null,
           sequencia = sequencia_anterior, sequencia_anterior = 0,
           atualizado_em = now()
     where user_id = r.user_id and plano_id = r.plano_id
     returning * into r;
  end if;
  return public.plano_json(r);
end $$;

-- Os tres numeros do Perfil (+ versiculos, usado em "Meus versiculos").
create or replace function public.meus_numeros_biblia()
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'capitulos', (select count(*) from (
        select distinct lower(btrim(livro)), capitulo
          from public.reading_history where user_id = auth.uid()) x),
    'notas', (select count(*) from public.biblia_marcacoes where user_id = auth.uid() and nota is not null),
    'planos', (select count(*) from public.planos_concluidos where user_id = auth.uid()),
    'versiculos', (select count(*) from public.saved_verses where user_id = auth.uid())
                + (select count(*) from public.biblia_marcacoes where user_id = auth.uid())
  )
$$;

-- Historico de leitura: apagar um item (capitulo naquele dia) ou zerar tudo.
create or replace function public.meu_historico_apagar(p_dia date, p_livro text, p_capitulo int)
returns void language sql security definer set search_path = public
as $$
  delete from public.reading_history
   where user_id = auth.uid() and capitulo = p_capitulo
     and lower(btrim(livro)) = lower(btrim(p_livro))
     and (lido_em at time zone 'Europe/London')::date = p_dia
$$;
create or replace function public.meu_historico_zerar()
returns void language sql security definer set search_path = public
as $$ delete from public.reading_history where user_id = auth.uid() $$;

revoke execute on function public.meu_historico_apagar(date, text, int), public.meu_historico_zerar() from public, anon;
grant execute on function public.meu_historico_apagar(date, text, int), public.meu_historico_zerar() to authenticated;
