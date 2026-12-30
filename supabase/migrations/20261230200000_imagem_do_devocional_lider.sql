-- ============================================================================
-- Devocional do grupo com imagem (pedido do Marcos, 30/12/2026)
--
-- O lider de cada grupo envia a imagem do devocional do PROPRIO grupo, na
-- pasta grupos/<grupo>/ do bucket `devocionais`. As tres regras (envio,
-- leitura e troca) sao necessarias porque o app envia com `upsert: true`
-- (licao de 26/12, imagem do evento). As regras do Admin nao mudam.
-- ============================================================================

drop policy if exists "devocionais: lider do grupo envia imagem" on storage.objects;
create policy "devocionais: lider do grupo envia imagem"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'devocionais'
    and (storage.foldername(name))[1] = 'grupos'
    and (public.is_admin() or public.is_grupo_leader((storage.foldername(name))[2]))
  );

drop policy if exists "devocionais: lider do grupo le imagem" on storage.objects;
create policy "devocionais: lider do grupo le imagem"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'devocionais'
    and (storage.foldername(name))[1] = 'grupos'
    and (public.is_admin() or public.is_grupo_leader((storage.foldername(name))[2]))
  );

drop policy if exists "devocionais: lider do grupo troca imagem" on storage.objects;
create policy "devocionais: lider do grupo troca imagem"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'devocionais'
    and (storage.foldername(name))[1] = 'grupos'
    and (public.is_admin() or public.is_grupo_leader((storage.foldername(name))[2]))
  );
