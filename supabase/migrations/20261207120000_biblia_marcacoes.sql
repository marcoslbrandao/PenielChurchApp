-- Marcacoes (cor) e notas pessoais em versiculos, na Biblia toda.
-- Privadas: cada pessoa so ve as proprias. Valem para qualquer versao
-- (a chave e livro/capitulo/versiculo, nao o texto).

create table if not exists public.biblia_marcacoes (
  user_id       uuid not null references auth.users(id) on delete cascade,
  livro         text not null,          -- slug de lib/bibliaLivros.ts (ex.: 'psalms')
  capitulo      int  not null check (capitulo >= 1),
  versiculo     int  not null check (versiculo >= 1),
  cor           text check (cor in ('amarelo', 'verde', 'azul', 'rosa')),
  nota          text check (char_length(nota) <= 2000),
  atualizado_em timestamptz not null default now(),
  primary key (user_id, livro, capitulo, versiculo),
  check (cor is not null or nota is not null)
);

alter table public.biblia_marcacoes enable row level security;

drop policy if exists "usuario ve suas marcacoes" on public.biblia_marcacoes;
create policy "usuario ve suas marcacoes" on public.biblia_marcacoes
  for select using (auth.uid() = user_id);

drop policy if exists "usuario cria suas marcacoes" on public.biblia_marcacoes;
create policy "usuario cria suas marcacoes" on public.biblia_marcacoes
  for insert with check (auth.uid() = user_id);

drop policy if exists "usuario atualiza suas marcacoes" on public.biblia_marcacoes;
create policy "usuario atualiza suas marcacoes" on public.biblia_marcacoes
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "usuario apaga suas marcacoes" on public.biblia_marcacoes;
create policy "usuario apaga suas marcacoes" on public.biblia_marcacoes
  for delete using (auth.uid() = user_id);
