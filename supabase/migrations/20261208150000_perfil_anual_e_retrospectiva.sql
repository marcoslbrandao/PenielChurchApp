-- Perfil anual + retrospectiva (07/12/2026). Decisoes do Marcos:
--  - "Capitulos lidos" e "Planos concluidos" contam o ANO atual (Londres).
--    Na virada do ano recomecam sozinhos; nada e apagado — o historico de
--    cada ano continua visivel no app.
--  - 1o de janeiro, 10h (Londres): notificacao de retrospectiva do ano que
--    terminou. Quem nao leu nada recebe um convite gentil para comecar.
-- "Notas" continua contando desde sempre.

create or replace function public.ano_londres(t timestamptz default now())
returns int language sql stable as $$ select extract(year from (t at time zone 'Europe/London'))::int $$;

drop function if exists public.meus_numeros_biblia();
create or replace function public.meus_numeros_biblia(p_ano int default null)
returns jsonb language sql stable security definer set search_path = public
as $$
  with a as (select coalesce(p_ano, public.ano_londres()) as ano)
  select jsonb_build_object(
    'ano', (select ano from a),
    'capitulos', (select count(*) from (
        select distinct lower(btrim(livro)), capitulo
          from public.reading_history
         where user_id = auth.uid() and public.ano_londres(lido_em) = (select ano from a)) x),
    'planos', (select count(*) from public.planos_concluidos
                where user_id = auth.uid() and public.ano_londres(concluido_em) = (select ano from a)),
    'notas', (select count(*) from public.biblia_marcacoes where user_id = auth.uid() and nota is not null),
    'versiculos', (select count(*) from public.saved_verses where user_id = auth.uid())
                + (select count(*) from public.biblia_marcacoes where user_id = auth.uid())
  )
$$;

-- Anos com leitura ou plano concluido (o ano atual sempre aparece), do mais novo ao mais antigo.
create or replace function public.meus_anos_biblia()
returns jsonb language sql stable security definer set search_path = public
as $$
  with anos as (
    select public.ano_londres() as ano
    union select public.ano_londres(lido_em) from public.reading_history where user_id = auth.uid()
    union select public.ano_londres(concluido_em) from public.planos_concluidos where user_id = auth.uid()
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'ano', ano,
      'capitulos', (select count(*) from (select distinct lower(btrim(livro)), capitulo from public.reading_history
                     where user_id = auth.uid() and public.ano_londres(lido_em) = anos.ano) x),
      'planos', (select count(*) from public.planos_concluidos
                  where user_id = auth.uid() and public.ano_londres(concluido_em) = anos.ano)
    ) order by ano desc), '[]'::jsonb)
  from anos
$$;

drop function if exists public.meu_historico_leitura(int);
create or replace function public.meu_historico_leitura(p_limite int default 500, p_ano int default null)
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
         and (p_ano is null or public.ano_londres(lido_em) = p_ano)
       order by (lido_em at time zone 'Europe/London')::date, lower(btrim(livro)), capitulo, lido_em desc
    ) d
    order by dia desc, ultimo desc
    limit greatest(1, least(coalesce(p_limite, 500), 3000))
  ) h
$$;

revoke execute on function public.meus_numeros_biblia(int), public.meus_anos_biblia(),
  public.meu_historico_leitura(int, int) from public, anon;
grant execute on function public.meus_numeros_biblia(int), public.meus_anos_biblia(),
  public.meu_historico_leitura(int, int) to authenticated;

-- ── Retrospectiva de 1o de janeiro ────────────────────────────────────────
create table if not exists public.retrospectivas_enviadas (
  ano        int primary key,
  enviado_em timestamptz not null default now(),
  mensagens  int
);
alter table public.retrospectivas_enviadas enable row level security;  -- sem policy: so o banco

create or replace function public.enviar_retrospectiva_anual(p_ano int default null)
returns int language plpgsql security definer set search_path = public, net
as $$
declare
  v_ano int := coalesce(p_ano, public.ano_londres() - 1);
  v_msgs jsonb; v_lote jsonb; v_i int := 0; v_total int;
begin
  if exists (select 1 from public.retrospectivas_enviadas where ano = v_ano) then return 0; end if;

  with leitores as (
    select pt.user_id, pt.token, coalesce(pt.idioma, 'pt') as idioma,
           (select count(*) from (select distinct lower(btrim(livro)), capitulo from public.reading_history r
             where r.user_id = pt.user_id and public.ano_londres(r.lido_em) = v_ano) x) as caps,
           (select count(*) from public.planos_concluidos c
             where c.user_id = pt.user_id and public.ano_londres(c.concluido_em) = v_ano) as planos
      from public.push_tokens pt
     where pt.user_id is not null
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'to', token,
      'title', case
        when caps = 0 and planos = 0 then case idioma
          when 'en' then '📖 A new year with the Word'
          when 'es' then '📖 Un año nuevo con la Palabra'
          when 'fr' then '📖 Une nouvelle année avec la Parole'
          else '📖 Um ano novo com a Palavra' end
        else case idioma
          when 'en' then '🎉 Your ' || v_ano || ' in the Word'
          when 'es' then '🎉 Tu ' || v_ano || ' en la Palabra'
          when 'fr' then '🎉 Votre ' || v_ano || ' dans la Parole'
          else '🎉 Seu ' || v_ano || ' na Palavra' end
        end,
      'body', case
        when caps = 0 and planos = 0 then case idioma
          when 'en' then 'How about starting ' || (v_ano + 1) || ' with a reading plan? A little each day goes a long way. God bless you! 🙏'
          when 'es' then '¿Qué tal empezar ' || (v_ano + 1) || ' con un plan de lectura? Un poco cada día llega lejos. ¡Dios te bendiga! 🙏'
          when 'fr' then 'Et si vous commenciez ' || (v_ano + 1) || ' avec un plan de lecture ? Un peu chaque jour mène loin. Que Dieu vous bénisse ! 🙏'
          else 'Que tal começar ' || (v_ano + 1) || ' com um plano de leitura? Um pouco por dia vai longe. Deus abençoe! 🙏' end
        else case idioma
          when 'en' then 'Congratulations! This year you read ' || caps || ' chapter' || case when caps = 1 then '' else 's' end || ' of the Bible'
                         || case when planos > 0 then ' and completed ' || planos || ' reading plan' || case when planos = 1 then '' else 's' end else '' end
                         || '. May we go even further in ' || (v_ano + 1) || '. God bless you! 🙏'
          when 'es' then '¡Felicidades! Este año leíste ' || caps || ' capítulo' || case when caps = 1 then '' else 's' end || ' de la Biblia'
                         || case when planos > 0 then ' y completaste ' || planos || ' plan' || case when planos = 1 then '' else 'es' end || ' de lectura' else '' end
                         || '. Que en ' || (v_ano + 1) || ' lleguemos aún más lejos. ¡Dios te bendiga! 🙏'
          when 'fr' then 'Félicitations ! Cette année, vous avez lu ' || caps || ' chapitre' || case when caps = 1 then '' else 's' end || ' de la Bible'
                         || case when planos > 0 then ' et terminé ' || planos || ' plan' || case when planos = 1 then '' else 's' end || ' de lecture' else '' end
                         || '. Allons encore plus loin en ' || (v_ano + 1) || '. Que Dieu vous bénisse ! 🙏'
          else 'Parabéns! Este ano você leu ' || caps || ' capítulo' || case when caps = 1 then '' else 's' end || ' da Bíblia'
               || case when planos > 0 then ' e concluiu ' || planos || ' plano' || case when planos = 1 then '' else 's' end || ' de leitura' else '' end
               || '. Que em ' || (v_ano + 1) || ' a gente vá ainda mais longe. Deus abençoe! 🙏' end
        end,
      'sound', 'default', 'channelId', 'default',
      'data', jsonb_build_object('type', 'retrospectiva', 'id', v_ano::text, 'leu', (caps + planos) > 0)
    )), '[]'::jsonb)
    into v_msgs
    from leitores;

  v_total := jsonb_array_length(v_msgs);
  insert into public.retrospectivas_enviadas (ano, mensagens) values (v_ano, v_total);

  while v_i < v_total loop
    select jsonb_agg(e) into v_lote
      from (select e from jsonb_array_elements(v_msgs) with ordinality as x(e, n)
             where n > v_i and n <= v_i + 100) s;
    begin
      perform net.http_post(
        url := 'https://exp.host/--/api/v2/push/send',
        body := v_lote,
        headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
        timeout_milliseconds := 15000);
    exception when others then null;
    end;
    v_i := v_i + 100;
  end loop;
  return v_total;
end $$;
revoke execute on function public.enviar_retrospectiva_anual(int) from public, anon, authenticated;

-- 1o de janeiro: roda as 9h e 10h UTC e so envia quando sao 10h em Londres
-- (em janeiro Londres esta em GMT, entao e o das 10h UTC). Uma vez por ano.
select cron.unschedule('retrospectiva-anual') where exists (select 1 from cron.job where jobname = 'retrospectiva-anual');
select cron.schedule('retrospectiva-anual', '0 9,10 1 1 *', $job$
  select public.enviar_retrospectiva_anual()
   where extract(hour from (now() at time zone 'Europe/London')) = 10;
$job$);
