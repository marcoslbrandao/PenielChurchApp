-- Capa do evento: lider e membro nao conseguiam enviar (26/12/2026).
-- "new row violates row-level security policy" no Admin do Grupo (Peniel Alive).
--
-- Causa: o app envia com `upsert: true`, e nesse modo o Postgres exige tambem
-- regra de LEITURA e de TROCA sobre o arquivo, nao so a de envio. So o admin
-- tinha as tres, por isso o erro nao aparecia nos testes com conta de admin.
-- Mesma falha na imagem do cartao de evento criado pelo chat (pasta chat/).
-- Nao precisa de atualizacao do app.

drop policy if exists "eventos: lider do grupo le capa" on storage.objects;
create policy "eventos: lider do grupo le capa"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'eventos'
    and (storage.foldername(name))[1] = 'grupos'
    and (public.is_admin() or public.is_grupo_leader((storage.foldername(name))[2]))
  );

drop policy if exists "eventos: membro le imagem do cartao do chat" on storage.objects;
create policy "eventos: membro le imagem do cartao do chat"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'eventos'
    and (storage.foldername(name))[1] = 'chat'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

drop policy if exists "eventos: membro troca imagem do cartao do chat" on storage.objects;
create policy "eventos: membro troca imagem do cartao do chat"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'eventos'
    and (storage.foldername(name))[1] = 'chat'
    and (storage.foldername(name))[2] = auth.uid()::text
  );
