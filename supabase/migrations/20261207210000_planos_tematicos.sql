-- Planos tematicos montados pelo Painel Admin (07/12/2026, etapa 2).
-- O Admin ve tambem os rascunhos (ativo = false) no catalogo, salva tudo de
-- uma vez pela RPC plano_salvar_tematico e pode excluir um plano tematico.

create or replace function public.planos_catalogo()
returns jsonb language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'titulo', p.titulo, 'descricao', p.descricao, 'dias', p.dias,
      'tipo', p.tipo, 'da_igreja', p.da_igreja, 'ativo', p.ativo,
      'leitores', (select count(*) from public.planos_progresso g
                    where g.plano_id = p.id and g.ativo
                      and g.atualizado_em > now() - interval '14 days'),
      'meu_dia', (select g.dia_atual from public.planos_progresso g
                   where g.plano_id = p.id and g.user_id = auth.uid())
    ) order by p.da_igreja desc, p.ativo desc, p.ordem, p.titulo), '[]'::jsonb)
  from public.planos_leitura p
  where p.ativo or public.is_admin()
$$;

-- p_dias_json: [{ "dia": 1, "trechos": [{livro, de, ate, v1?, v2?}], "texto": "..." }, ...]
-- p_id null = plano novo (o id sai do titulo). Devolve o id.
create or replace function public.plano_salvar_tematico(
  p_id text, p_titulo text, p_descricao text, p_dias int, p_ativo boolean, p_dias_json jsonb)
returns text language plpgsql security definer set search_path = public
as $$
declare v_id text := p_id; v_base text; v_n int := 1; d jsonb;
begin
  if not public.is_admin() then raise exception 'sem permissao'; end if;
  if p_dias is null or p_dias < 1 or p_dias > 400 then raise exception 'dias invalidos'; end if;

  if v_id is null then
    v_base := left(trim(both '-' from regexp_replace(lower(
      translate(btrim(p_titulo), 'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
                                 'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN')),
      '[^a-z0-9]+', '-', 'g')), 50);
    if char_length(v_base) < 2 then v_base := 'plano'; end if;
    v_id := v_base;
    while exists (select 1 from public.planos_leitura where id = v_id) loop
      v_n := v_n + 1; v_id := v_base || '-' || v_n;
    end loop;
    insert into public.planos_leitura (id, titulo, descricao, dias, tipo, ordem, ativo, criado_por)
    values (v_id, btrim(p_titulo), nullif(btrim(coalesce(p_descricao, '')), ''), p_dias, 'tematico', 5, coalesce(p_ativo, false), auth.uid());
  else
    if not exists (select 1 from public.planos_leitura where id = v_id and tipo = 'tematico') then
      raise exception 'so planos tematicos podem ser editados';
    end if;
    update public.planos_leitura
       set titulo = btrim(p_titulo), descricao = nullif(btrim(coalesce(p_descricao, '')), ''),
           dias = p_dias, ativo = coalesce(p_ativo, false),
           da_igreja = case when coalesce(p_ativo, false) then da_igreja else false end
     where id = v_id;
  end if;

  delete from public.planos_leitura_dias where plano_id = v_id;
  for d in select * from jsonb_array_elements(coalesce(p_dias_json, '[]'::jsonb)) loop
    if (d ->> 'dia')::int between 1 and p_dias then
      insert into public.planos_leitura_dias (plano_id, dia, trechos, texto)
      values (v_id, (d ->> 'dia')::int, coalesce(d -> 'trechos', '[]'::jsonb),
              nullif(btrim(coalesce(d ->> 'texto', '')), ''))
      on conflict (plano_id, dia) do update set trechos = excluded.trechos, texto = excluded.texto;
    end if;
  end loop;

  -- Quem ja passou do novo ultimo dia fica como "concluido".
  update public.planos_progresso set dia_atual = p_dias + 1 where plano_id = v_id and dia_atual > p_dias + 1;
  return v_id;
end $$;

-- Exclui um plano tematico (o progresso de quem estava nele vai junto).
create or replace function public.plano_excluir_tematico(p_id text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'sem permissao'; end if;
  delete from public.planos_leitura where id = p_id and tipo = 'tematico';
end $$;

revoke execute on function public.plano_salvar_tematico(text, text, text, int, boolean, jsonb),
  public.plano_excluir_tematico(text) from public, anon;
grant execute on function public.plano_salvar_tematico(text, text, text, int, boolean, jsonb),
  public.plano_excluir_tematico(text) to authenticated;

-- Primeiro plano tematico: rumo ao Natal. Fica como RASCUNHO (ativo = false):
-- o Marcos/pastor confere e publica pelo app.
insert into public.planos_leitura (id, titulo, descricao, dias, tipo, ordem, ativo)
values ('rumo-ao-natal', 'Rumo ao Natal: 18 dias',
        'Das promessas do Antigo Testamento ao nascimento de Jesus. Uma leitura curta por dia até o Natal.',
        18, 'tematico', 5, false)
on conflict (id) do nothing;

insert into public.planos_leitura_dias (plano_id, dia, trechos) values
  ('rumo-ao-natal',  1, '[{"livro":"genesis","de":3,"ate":3,"v1":8,"v2":15}]'),
  ('rumo-ao-natal',  2, '[{"livro":"genesis","de":12,"ate":12,"v1":1,"v2":3}]'),
  ('rumo-ao-natal',  3, '[{"livro":"2+samuel","de":7,"ate":7,"v1":8,"v2":16}]'),
  ('rumo-ao-natal',  4, '[{"livro":"isaiah","de":7,"ate":7,"v1":10,"v2":14}]'),
  ('rumo-ao-natal',  5, '[{"livro":"isaiah","de":9,"ate":9,"v1":1,"v2":7}]'),
  ('rumo-ao-natal',  6, '[{"livro":"isaiah","de":11,"ate":11,"v1":1,"v2":10}]'),
  ('rumo-ao-natal',  7, '[{"livro":"isaiah","de":40,"ate":40,"v1":1,"v2":11}]'),
  ('rumo-ao-natal',  8, '[{"livro":"isaiah","de":53,"ate":53,"v1":1,"v2":12}]'),
  ('rumo-ao-natal',  9, '[{"livro":"micah","de":5,"ate":5,"v1":2,"v2":5}]'),
  ('rumo-ao-natal', 10, '[{"livro":"malachi","de":3,"ate":3,"v1":1,"v2":4}]'),
  ('rumo-ao-natal', 11, '[{"livro":"luke","de":1,"ate":1,"v1":5,"v2":25}]'),
  ('rumo-ao-natal', 12, '[{"livro":"luke","de":1,"ate":1,"v1":26,"v2":38}]'),
  ('rumo-ao-natal', 13, '[{"livro":"luke","de":1,"ate":1,"v1":39,"v2":56}]'),
  ('rumo-ao-natal', 14, '[{"livro":"matthew","de":1,"ate":1,"v1":18,"v2":25}]'),
  ('rumo-ao-natal', 15, '[{"livro":"luke","de":1,"ate":1,"v1":57,"v2":80}]'),
  ('rumo-ao-natal', 16, '[{"livro":"luke","de":2,"ate":2,"v1":1,"v2":7}]'),
  ('rumo-ao-natal', 17, '[{"livro":"luke","de":2,"ate":2,"v1":8,"v2":20}]'),
  ('rumo-ao-natal', 18, '[{"livro":"john","de":1,"ate":1,"v1":1,"v2":14}]')
on conflict (plano_id, dia) do nothing;

-- O Admin pode entrar num rascunho para conferir antes de publicar.
create or replace function public.plano_escolher(p_plano text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare r public.planos_progresso;
begin
  if auth.uid() is null then raise exception 'login necessario'; end if;
  if not exists (select 1 from public.planos_leitura where id = p_plano and (ativo or public.is_admin())) then
    raise exception 'plano inexistente';
  end if;
  update public.planos_progresso set ativo = false where user_id = auth.uid() and ativo and plano_id <> p_plano;
  insert into public.planos_progresso (user_id, plano_id, ativo) values (auth.uid(), p_plano, true)
    on conflict (user_id, plano_id) do update set ativo = true, atualizado_em = now()
    returning * into r;
  return public.plano_json(r);
end $$;
