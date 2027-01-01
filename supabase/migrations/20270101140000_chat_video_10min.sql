-- Video nos chats: ate 10 minutos, como nos Shorts (decisao do Marcos,
-- 01/01/2027; eram 5). Vale para Igreja, grupos, Banda e conversas privadas.
--
-- Os checks tambem validam tipo, caminho e tamanho; por isso a definicao atual
-- e lida do banco e so o numero muda (305000 -> 605000 ms).
do $$
declare r record; n int := 0;
begin
  for r in
    select c.conname, c.conrelid::regclass::text as tabela, pg_get_constraintdef(c.oid) as def
      from pg_constraint c
     where c.conrelid in ('public.chat_geral_mensagens'::regclass,
                          'public.conversa_mensagens'::regclass,
                          'public.grupo_chat_mensagens'::regclass,
                          'public.banda_chat_mensagens'::regclass)
       and c.contype = 'c'
       and pg_get_constraintdef(c.oid) ~ '\m305000\M'
  loop
    execute format('alter table %s drop constraint %I', r.tabela, r.conname);
    execute format('alter table %s add constraint %I %s', r.tabela, r.conname,
                   regexp_replace(r.def, '\m305000\M', '605000', 'g'));
    n := n + 1;
  end loop;
  if n <> 4 then
    raise exception 'esperava mudar 4 tabelas, achei %: conferir os checks a mao', n;
  end if;
end $$;

-- 10 min compactados (720p, 2,5 Mbps) dao uns 200 MB: 250 MB por arquivo.
-- O limite geral do Storage e 300 MB.
update storage.buckets
   set file_size_limit = 262144000
 where id in ('chat-geral', 'chat-audio', 'chat-privado');
