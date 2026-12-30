-- ============================================================================
-- Escalas: voluntario marca os dias ate o fim do 3o mes seguinte (28/12/2026)
--
-- Pedido do Marcos: a escala passa a ser trimestral. Em dezembro da para
-- marcar janeiro, fevereiro e marco (antes ia so ate o fim do 2o mes seguinte).
-- Mesma janela de `limiteDaJanela` em screens/EscalasScreen.tsx.
-- ============================================================================

drop policy if exists "Marca os proprios dias de escala" on public.escala_indisponibilidade;
create policy "Marca os proprios dias de escala"
  on public.escala_indisponibilidade for insert
  with check (
    public.e_minha_ficha(membro_id)
    and data >= current_date
    and data < (date_trunc('month', current_date) + interval '4 months')::date
  );
