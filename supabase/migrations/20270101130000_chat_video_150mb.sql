-- Video nos chats (01/01/2027, pedido do Marcos): a pessoa pode escolher video
-- de ate 500 MB; o app compacta no celular (720p, 2,5 Mbps) e sobe o resultado.
-- 5 min compactados dao uns 100 MB, entao os buckets dos chats passam de 50
-- para 150 MB por arquivo. O limite geral do Storage ja e 300 MB (Shorts).
-- Os outros anexos continuam em 25 MB (checks das tabelas).
update storage.buckets
   set file_size_limit = 157286400
 where id in ('chat-geral', 'chat-audio', 'chat-privado');

-- Conferencia: select id, file_size_limit from storage.buckets where id like 'chat-%';
