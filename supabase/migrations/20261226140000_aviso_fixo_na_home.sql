-- Aviso fixo na Home (26/12/2026): enquanto estiver em destaque, nao tem "x" e
-- continua aparecendo (Home e sininho) para quem ja fechou. Sai do destaque =
-- volta a ser um aviso comum. UPDATE nao manda notificacao.
alter table public.avisos add column if not exists fixo boolean not null default false;
comment on column public.avisos.fixo is
  'Com destaque_home: a pessoa nao consegue fechar o aviso na Home do app.';

update public.avisos set fixo = true
 where destaque_home and titulo = 'Domingo, 27/12, não teremos culto';
