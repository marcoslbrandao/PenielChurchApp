// components/MiniCalendario.tsx
//
// Calendário pequeno para escolher o dia de um compromisso do pastor
// (pedido do Marcos, 01/01/2027). Os dias que já têm compromisso aparecem com
// bolinhas (a cor é a do tipo). Tocar num dia já escolhe a data; os
// compromissos daquele dia aparecem embaixo, antes de marcar outro.
// Fica aberto DENTRO da folha, sem outro Modal por cima (no iPhone, trocar
// dois Modals juntos trava).
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import type { ThemeColors } from '../lib/theme';
import { chaveDia, horaDe, tipoDe, type Compromisso } from '../lib/pastor';

const p2 = (n: number) => String(n).padStart(2, '0');
const chave = (a: number, m: number, d: number) => `${a}-${p2(m + 1)}-${p2(d)}`;

/** "DD/MM/AAAA" ↔ "AAAA-MM-DD" */
export const diaDeBR = (br: string) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(br); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const brDeDia = (k: string) => `${k.slice(8, 10)}/${k.slice(5, 7)}/${k.slice(0, 4)}`;

/** Compromissos por dia, sem os cancelados e sem o que está sendo editado. */
export function useOcupados(compromissos: Compromisso[], menosEste?: string) {
  return useMemo(() => {
    const mapa = new Map<string, Compromisso[]>();
    for (const c of compromissos) {
      if (c.status === 'cancelado' || c.id === menosEste) continue;
      const k = chaveDia(c.inicio);
      const l = mapa.get(k);
      if (l) l.push(c); else mapa.set(k, [c]);
    }
    for (const l of mapa.values()) l.sort((a, b) => a.inicio.localeCompare(b.inicio));
    return mapa;
  }, [compromissos, menosEste]);
}

/** O que já está marcado num dia. Nada marcado = não mostra nada. */
export function JaMarcados({ itens, C }: { itens: Compromisso[] | undefined; C: ThemeColors }) {
  const { t } = useTranslation();
  if (!itens?.length) return null;
  return (
    <View style={[st.marcados, { backgroundColor: C.surfaceAlt }]}>
      <Text style={[st.marcadosTitulo, { color: C.textMuted }]}>{t('pastor.jaMarcado')}</Text>
      {itens.map(c => (
        <Text key={c.id} style={[st.marcado, { color: C.text }]} numberOfLines={1}>
          {tipoDe(c.tipo).emoji} <Text style={{ fontWeight: '800' }}>{horaDe(c.inicio)}{c.fim ? `–${horaDe(c.fim)}` : ''}</Text> {c.titulo}
        </Text>
      ))}
    </View>
  );
}

export default function MiniCalendario({ data, ocupados, cor, C, onEscolher, onFechar }: {
  /** Data escolhida, em DD/MM/AAAA. */
  data: string;
  ocupados: Map<string, Compromisso[]>;
  cor: string;
  C: ThemeColors;
  onEscolher: (br: string) => void;
  onFechar: () => void;
}) {
  const { t } = useTranslation();
  const meses = t('agenda.mesesLongos', { returnObjects: true }) as string[];
  const dias = t('calendario.diasCurtos', { returnObjects: true }) as string[];
  const sel = diaDeBR(data);
  const hoje = chaveDia(new Date().toISOString());
  const [mes, setMes] = useState(() => { const k = sel ?? hoje; return { a: Number(k.slice(0, 4)), m: Number(k.slice(5, 7)) - 1 }; });
  useEffect(() => { if (sel) setMes({ a: Number(sel.slice(0, 4)), m: Number(sel.slice(5, 7)) - 1 }); }, [sel]);
  const andar = (n: number) => setMes(x => { const d = new Date(x.a, x.m + n, 1); return { a: d.getFullYear(), m: d.getMonth() }; });

  const celulas: (number | null)[] = [
    ...Array(new Date(mes.a, mes.m, 1).getDay()).fill(null),
    ...Array.from({ length: new Date(mes.a, mes.m + 1, 0).getDate() }, (_, i) => i + 1),
  ];
  while (celulas.length % 7) celulas.push(null);
  const nome = meses[mes.m] ?? '';

  return (
    <View style={[st.caixa, { borderColor: C.border, backgroundColor: C.bg }]}>
      <View style={st.topo}>
        <TouchableOpacity onPress={() => andar(-1)} hitSlop={10} style={st.seta} accessibilityLabel={t('pastor.mesAnterior')}><Ionicons name="chevron-back" size={20} color={C.text} /></TouchableOpacity>
        <Text style={[st.mes, { color: C.text }]}>{nome.charAt(0).toLocaleUpperCase() + nome.slice(1)} {mes.a}</Text>
        <TouchableOpacity onPress={() => andar(1)} hitSlop={10} style={st.seta} accessibilityLabel={t('pastor.mesSeguinte')}><Ionicons name="chevron-forward" size={20} color={C.text} /></TouchableOpacity>
      </View>
      <View style={st.semana}>
        {dias.map((d, i) => <Text key={i} maxFontSizeMultiplier={1.15} style={[st.diaSemana, { color: C.textMuted }]}>{d}</Text>)}
      </View>
      {Array.from({ length: celulas.length / 7 }, (_, s) => (
        <View key={s} style={st.semana}>
          {celulas.slice(s * 7, s * 7 + 7).map((d, i) => {
            if (!d) return <View key={i} style={st.celula} />;
            const k = chave(mes.a, mes.m, d);
            const itens = ocupados.get(k) ?? [];
            const on = k === sel;
            return (
              <TouchableOpacity key={i} style={st.celula} activeOpacity={0.6} onPress={() => onEscolher(brDeDia(k))}
                accessibilityLabel={`${brDeDia(k)}${itens.length ? `, ${t('pastor.nMarcados', { n: itens.length })}` : ''}`} accessibilityState={{ selected: on }}>
                <View style={[st.bola, k === hoje && { borderWidth: 1.5, borderColor: cor }, on && { backgroundColor: cor }]}>
                  <Text maxFontSizeMultiplier={1.15} style={{ fontSize: 14.5, fontWeight: on || itens.length ? '800' : '500', color: on ? '#fff' : k < hoje ? C.textDim : C.text }}>{d}</Text>
                </View>
                <View style={st.pontos}>
                  {itens.slice(0, 3).map(c => <View key={c.id} style={[st.ponto, { backgroundColor: tipoDe(c.tipo).cor }]} />)}
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      ))}
      <TouchableOpacity onPress={onFechar} style={st.pronto}><Text style={{ color: C.icone, fontWeight: '800', fontSize: 14 }}>{t('pastor.pronto')}</Text></TouchableOpacity>
    </View>
  );
}

const st = StyleSheet.create({
  caixa: { borderWidth: 1, borderRadius: 14, padding: 10, marginTop: 8 },
  topo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  seta: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  mes: { fontSize: 15.5, fontWeight: '800' },
  semana: { flexDirection: 'row' },
  diaSemana: { flex: 1, textAlign: 'center', fontSize: 11, fontWeight: '700', paddingBottom: 4 },
  celula: { flex: 1, alignItems: 'center', paddingVertical: 2, minHeight: 44 },
  bola: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  pontos: { flexDirection: 'row', gap: 3, height: 6, marginTop: 2 },
  ponto: { width: 6, height: 6, borderRadius: 3 },
  pronto: { alignSelf: 'flex-end', paddingHorizontal: 12, paddingVertical: 8 },
  marcados: { borderRadius: 12, padding: 10, marginTop: 8, gap: 4 },
  marcadosTitulo: { fontSize: 11.5, fontWeight: '800' },
  marcado: { fontSize: 13.5 },
});
