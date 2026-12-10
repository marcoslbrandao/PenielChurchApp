-- ============================================================================
-- Evento criado pelo chat ("+" › Evento) com imagem (Marcos, 10/12/2026)
--   • qualquer membro pode pôr uma imagem no cartão de evento do chat
--     (bucket público 'eventos', pasta chat/<id da pessoa>/);
--   • no chat de um grupo, o líder do grupo (ou admin) pode criar o evento
--     já na aba do grupo (Próximos eventos) + Agenda da igreja + cartão no
--     chat, de uma vez — reaproveita publicar_evento_do_grupo (20261210150000).
-- ============================================================================

drop policy if exists "eventos: membro envia imagem do cartao do chat" on storage.objects;
create policy "eventos: membro envia imagem do cartao do chat"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'eventos'
    and (storage.foldername(name))[1] = 'chat'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

create or replace function public.criar_evento_do_grupo_pelo_chat(
  p_grupo text, p_titulo text, p_data date, p_hora text, p_local text,
  p_imagem text, p_cor text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare v_id uuid;
begin
  if auth.uid() is null or not (public.is_admin() or public.is_grupo_leader(p_grupo)) then
    raise exception 'peniel_sem_acesso';
  end if;
  if char_length(btrim(coalesce(p_titulo, ''))) = 0 or p_data is null then
    raise exception 'peniel_cartao_vazio';
  end if;
  insert into public.grupo_eventos (grupo, titulo, data, horario, local, tipo, imagem_url)
  values (p_grupo, left(btrim(p_titulo), 120), p_data,
          left(btrim(coalesce(p_hora, '')), 20), left(btrim(coalesce(p_local, '')), 200), 'presencial',
          case when p_imagem like 'https://%/storage/v1/object/public/eventos/%' then left(p_imagem, 500) end)
  returning id into v_id;
  return public.publicar_evento_do_grupo(v_id, true, true, p_cor) || jsonb_build_object('grupo_evento_id', v_id);
end;
$$;
revoke all on function public.criar_evento_do_grupo_pelo_chat(text, text, date, text, text, text, text) from public, anon;
grant execute on function public.criar_evento_do_grupo_pelo_chat(text, text, date, text, text, text, text) to authenticated;
