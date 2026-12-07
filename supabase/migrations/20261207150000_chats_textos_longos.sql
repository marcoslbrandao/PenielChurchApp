-- Textos longos nos chats (07/12/2026): o limite de 2000 caracteres cortava
-- textos colados de outro lugar (ex.: o Presente Diario no Chat da Igreja).
-- Passa para 10000 em todos os chats. As notificacoes continuam usando so o
-- comeco da mensagem (left(..., 120/140)), entao o push nao cresce.
--
-- Os checks de chat_geral_mensagens e conversa_mensagens tambem validam o
-- tipo/midia; por isso a definicao atual e lida do banco e so o numero muda.
do $$
declare r record; v_def text;
begin
  for r in
    select c.conname, c.conrelid::regclass::text as tabela, pg_get_constraintdef(c.oid) as def
      from pg_constraint c
     where c.conrelid in ('public.chat_geral_mensagens'::regclass,
                          'public.conversa_mensagens'::regclass,
                          'public.grupo_chat_mensagens'::regclass,
                          'public.banda_chat_mensagens'::regclass)
       and c.contype = 'c'
       and pg_get_constraintdef(c.oid) ~ 'char_length\(texto\) <= 2000'
  loop
    v_def := regexp_replace(r.def, 'char_length\(texto\) <= 2000', 'char_length(texto) <= 10000', 'g');
    execute format('alter table %s drop constraint %I', r.tabela, r.conname);
    execute format('alter table %s add constraint %I %s', r.tabela, r.conname, v_def);
    raise notice 'limite 10000: %.%', r.tabela, r.conname;
  end loop;
end $$;

-- Mensagens favoritas guardam uma copia do texto (eram 3000).
do $$
declare r record;
begin
  for r in
    select c.conname from pg_constraint c
     where c.conrelid = 'public.chat_favoritas'::regclass and c.contype = 'c'
       and pg_get_constraintdef(c.oid) ~ 'char_length\(texto\) <= 3000'
  loop
    execute format('alter table public.chat_favoritas drop constraint %I', r.conname);
  end loop;
end $$;
alter table public.chat_favoritas drop constraint if exists chat_favoritas_texto_10000;
alter table public.chat_favoritas add constraint chat_favoritas_texto_10000
  check (texto is null or char_length(texto) <= 10000);

-- Editar mensagem (RPC editar_mensagem) cortava em 2000: so o numero muda.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.editar_mensagem(text, uuid, text)'::regprocedure);
  if position('char_length(v_txt) > 2000 then v_txt := left(v_txt, 2000)' in d) = 0 then
    raise exception 'editar_mensagem mudou: conferir o limite a mao';
  end if;
  d := replace(d, 'char_length(v_txt) > 2000 then v_txt := left(v_txt, 2000)',
                  'char_length(v_txt) > 10000 then v_txt := left(v_txt, 10000)');
  execute d;
end $$;

-- Conferencia: deve listar as 4 tabelas com 10000.
-- select conrelid::regclass, conname from pg_constraint
--  where pg_get_constraintdef(oid) like '%char_length(texto) <= 10000%';
