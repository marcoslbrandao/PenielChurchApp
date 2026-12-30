-- ============================================================================
-- Escala de janeiro a marco: notificacao aos voluntarios (Marcos, 30/12/2026)
--
-- 1. Aviso registrado, so para os voluntarios: fixo no topo da Home e no
--    sininho ate o fim do prazo (06/01).
-- 2. Notificacao no celular, com o nome de cada um. O toque abre Escalas.
-- 3. Em 07/01 o aviso sai do topo sozinho.
-- Nao repete: se o aviso ja existe, ou se o prazo passou, nao faz nada.
-- ============================================================================
do $$
declare v_msgs jsonb;
begin
  if (now() at time zone 'Europe/London')::date > date '2027-01-06'
     or exists (select 1 from public.avisos where publico = 'escala' and titulo = '📅 Escala de janeiro a março') then
    raise notice 'Notificacao da escala: nada a enviar.';
    return;
  end if;

  insert into public.avisos (titulo, texto, tipo, data, grupo, apenas_membros, publico, destaque_home, fixo)
  values ('📅 Escala de janeiro a março',
    'Graça e paz! Vamos montar a escala de janeiro, fevereiro e março. Se você não puder servir em algum domingo, marque até quarta-feira (06/01) em Membros › Escalas › Minha escala › "Dias em que não posso servir". Que Deus te abençoe! 🙏',
    'geral', now(), null, true, 'escala', true, true);

  select jsonb_agg(jsonb_build_object(
      'to', t.token, 'sound', 'default',
      'title', '📅 Escala de janeiro a março',
      'body', 'Graça e paz, ' || split_part(btrim(v.nome), ' ', 1) || '! Vamos montar a escala de janeiro, fevereiro e março. Se você não puder servir em algum domingo, marque até quarta-feira (06/01) em Membros › Escalas › Minha escala › "Dias em que não posso servir". Que Deus te abençoe! 🙏',
      'data', jsonb_build_object('type', 'escala')))
    into v_msgs
    from (select distinct m.id, m.nome, m.profile_id
            from public.escala_area_voluntarios ev join public.members m on m.id = ev.membro_id) v
    join public.push_tokens t on t.user_id = v.profile_id;

  if jsonb_array_length(coalesce(v_msgs, '[]')) > 100 then
    raise exception 'Mais de 100 aparelhos: o Expo recusa o lote inteiro.';
  end if;
  if v_msgs is not null then
    perform net.http_post(url := 'https://exp.host/--/api/v2/push/send', body := v_msgs, timeout_milliseconds := 20000);
  end if;

  perform cron.schedule('aviso-escala-jan-mar-sai', '5 0 7 1 *', $c$
    update public.avisos set destaque_home = false, fixo = false where publico = 'escala' and titulo = '📅 Escala de janeiro a março';
    select cron.unschedule('aviso-escala-jan-mar-sai'); $c$);
end $$;
