-- Numeros do Perfil (07/12/2026). Decisoes do Marcos:
--  - "Estudos" vira "Capitulos lidos": cada capitulo conta uma vez so
--    (o reading_history grava toda vez que um capitulo carrega, com repeticao).
--  - "Versiculos" conta os salvos + os marcados com cor ou nota.

create or replace function public.meus_numeros_biblia()
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'capitulos', (select count(*) from (
        select distinct lower(btrim(livro)), capitulo
          from public.reading_history where user_id = auth.uid()) x),
    'versiculos', (select count(*) from public.saved_verses where user_id = auth.uid())
                + (select count(*) from public.biblia_marcacoes where user_id = auth.uid())
  )
$$;

-- Historico sem repeticao: cada capitulo uma vez por dia (data de Londres),
-- do mais recente para o mais antigo.
create or replace function public.meu_historico_leitura(p_limite int default 500)
returns jsonb language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('dia', dia, 'livro', livro, 'capitulo', capitulo, 'versao', versao)
                            order by dia desc, ultimo desc), '[]'::jsonb)
  from (
    select * from (
      select distinct on ((lido_em at time zone 'Europe/London')::date, lower(btrim(livro)), capitulo)
             (lido_em at time zone 'Europe/London')::date as dia, btrim(livro) as livro, capitulo, versao,
             lido_em as ultimo
        from public.reading_history
       where user_id = auth.uid()
       order by (lido_em at time zone 'Europe/London')::date, lower(btrim(livro)), capitulo, lido_em desc
    ) d
    order by dia desc, ultimo desc
    limit greatest(1, least(coalesce(p_limite, 500), 2000))
  ) h
$$;

revoke execute on function public.meus_numeros_biblia(), public.meu_historico_leitura(int) from public, anon;
grant execute on function public.meus_numeros_biblia(), public.meu_historico_leitura(int) to authenticated;
