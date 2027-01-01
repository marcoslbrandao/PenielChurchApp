// screens/ConviteScreen.tsx
//
// O que o convidado vê quando o pastor marca um compromisso com ele
// (pedido do Marcos, 01/01/2027): dia, hora e local, "pôr no calendário do
// celular" e o próprio lembrete. Abre pelo toque na notificação ou pela
// Agenda › Calendário. Rota do Stack (modal): navigate('Convite', { id }).
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Alert, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, type ThemeColors } from '../lib/theme';
import { adicionarUmaData, diaLocal, horaCurta } from '../lib/calendario';
import { dataBR } from '../lib/eventos';
import { umConvite, escolherLembrete, conviteComoData, OPCOES_LEMBRETE, type Convite } from '../lib/convites';
import { tipoDe } from '../lib/pastor';

const COR = '#3B2E8C';

export default function ConviteScreen({ navigation, route }: { navigation: any; route: any }) {
  const { t } = useTranslation();
  const { colors: C } = useTheme();
  const s = useMemo(() => estilos(C), [C]);
  const insets = useSafeAreaInsets();
  const id: string = route?.params?.id;
  const [c, setC] = useState<Convite | null>(null);
  const [estado, setEstado] = useState<'carregando' | 'ok' | 'sumiu' | 'erro'>('carregando');

  const carregar = useCallback(async () => {
    setEstado('carregando');
    const r = await umConvite(id);
    setC(r.convite);
    setEstado(r.erro ? 'erro' : r.convite ? 'ok' : 'sumiu');
  }, [id]);
  useEffect(() => { carregar(); }, [carregar]);

  const mudarLembrete = async (min: number | null) => {
    if (!c) return;
    const antes = c.lembrete_min;
    setC({ ...c, lembrete_min: min });
    const r = await escolherLembrete(c.id, min);
    if (r === 'ok') return;
    setC(x => (x ? { ...x, lembrete_min: antes } : x));
    Alert.alert(r === 'passou' ? t('convitePastor.lembretePassou') : t('common.erro'), r === 'passou' ? undefined : t('convitePastor.semConexao'));
  };

  const dias = t('agenda.diasSemana', { returnObjects: true }) as string[];
  const tp = c ? tipoDe(c.tipo) : null;
  const aberto = !!c && c.status === 'agendado' && new Date(c.inicio).getTime() > Date.now();

  return (
    <View style={s.tela}>
      <View style={[s.header, { paddingTop: Platform.OS === 'ios' ? 16 : insets.top + 12 }]}>
        <Text style={s.headerTitulo}>{t('convitePastor.tituloTela')}</Text>
        <TouchableOpacity onPress={() => navigation.goBack()} style={s.fechar} hitSlop={10} accessibilityLabel={t('convitePastor.fechar')}>
          <Ionicons name="close" size={22} color="#fff" />
        </TouchableOpacity>
      </View>

      {estado === 'carregando' && <ActivityIndicator color={COR} style={{ marginTop: 40 }} />}
      {(estado === 'sumiu' || estado === 'erro') && (
        <View style={{ padding: 30, alignItems: 'center', gap: 14 }}>
          <Ionicons name={estado === 'erro' ? 'cloud-offline-outline' : 'calendar-clear-outline'} size={46} color={C.textDim} />
          <Text style={[s.sub, { textAlign: 'center', fontSize: 15 }]}>{t(estado === 'erro' ? 'convitePastor.semConexao' : 'convitePastor.sumiu')}</Text>
          {estado === 'erro' && <TouchableOpacity onPress={carregar} style={[s.botao, { paddingHorizontal: 24 }]}><Text style={s.botaoTexto}>{t('convitePastor.tentarDeNovo')}</Text></TouchableOpacity>}
        </View>
      )}

      {estado === 'ok' && c && tp && (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 30 }}>
          <View style={s.cartao}>
            <View style={[s.bolha, { backgroundColor: tp.cor + '22' }]}><Text style={{ fontSize: 28 }}>{tp.emoji}</Text></View>
            <Text style={[s.titulo, c.status === 'cancelado' && { textDecorationLine: 'line-through' }]}>{c.titulo}</Text>
            {c.status === 'cancelado' && <Text style={s.cancelado}>{t('convitePastor.cancelado')}</Text>}
            <Linha icone="calendar-outline" texto={`${dias[diaLocal(c.data_inicio).getDay()] ?? ''}, ${dataBR(c.data_inicio)}`} s={s} />
            <Linha icone="time-outline" texto={`${horaCurta(c.hora_inicio)}${c.hora_fim ? ` – ${horaCurta(c.hora_fim)}` : ''}`} s={s} />
            {!!c.local && <Linha icone="location-outline" texto={c.local} s={s} />}
            <Linha icone="person-outline" texto={t('convitePastor.com', { nome: c.pastor })} s={s} />
          </View>

          {aberto && !c.sou_dono && (
            <>
              <TouchableOpacity style={s.botao} activeOpacity={0.85}
                onPress={() => adicionarUmaData(conviteComoData(c)).catch(() => Alert.alert(t('common.erro'), t('calendario.erroAbrir')))}>
                <Ionicons name="calendar" size={18} color="#fff" />
                <Text style={s.botaoTexto}>{t('convitePastor.porNoCelular')}</Text>
              </TouchableOpacity>
              <Text style={[s.sub, { textAlign: 'center', marginTop: 8 }]}>{t('convitePastor.jaNoApp')}</Text>

              <View style={[s.cartao, { marginTop: 18, alignItems: 'stretch' }]}>
                <Text style={s.forte}>🔔 {t('convitePastor.lembrar')}</Text>
                <Text style={[s.sub, { marginBottom: 10 }]}>{t('convitePastor.lembrarSub')}</Text>
                <View style={s.chips}>
                  {OPCOES_LEMBRETE.map(m => {
                    const on = c.lembrete_min === m;
                    return (
                      <TouchableOpacity key={String(m)} onPress={() => mudarLembrete(m)}
                        style={[s.chip, on && { backgroundColor: COR, borderColor: COR }]}>
                        <Text style={{ color: on ? '#fff' : C.text, fontWeight: '700', fontSize: 13.5 }}>{t(`pastor.lembrete_${m ?? 'nao'}`)}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            </>
          )}
          <TouchableOpacity style={{ alignSelf: 'center', padding: 14 }}
            onPress={() => { navigation.goBack(); navigation.navigate('MainTabs', { screen: 'Agenda', params: { aba: 'mes' } }); }}>
            <Text style={{ color: C.icone, fontWeight: '800' }}>{t('convitePastor.verAgenda')}</Text>
          </TouchableOpacity>
        </ScrollView>
      )}
    </View>
  );
}

function Linha({ icone, texto, s }: { icone: keyof typeof Ionicons.glyphMap; texto: string; s: ReturnType<typeof estilos> }) {
  return (
    <View style={s.linha}>
      <Ionicons name={icone} size={18} color="#8C8799" />
      <Text style={s.linhaTexto}>{texto}</Text>
    </View>
  );
}

function estilos(C: ThemeColors) {
  return StyleSheet.create({
    tela: { flex: 1, backgroundColor: C.bg },
    header: { backgroundColor: COR, paddingHorizontal: 16, paddingBottom: 16, flexDirection: 'row', alignItems: 'center' },
    headerTitulo: { color: '#fff', fontSize: 18, fontWeight: '800', flex: 1 },
    fechar: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' },
    cartao: { backgroundColor: C.surface, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 18, alignItems: 'center' },
    bolha: { width: 58, height: 58, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
    titulo: { fontSize: 20, fontWeight: '800', color: C.text, textAlign: 'center', marginTop: 10, marginBottom: 8 },
    cancelado: { color: C.danger, fontWeight: '800', marginBottom: 6 },
    linha: { flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'stretch', paddingVertical: 7 },
    linhaTexto: { fontSize: 15.5, color: C.text, flex: 1 },
    forte: { fontSize: 15.5, fontWeight: '800', color: C.text },
    sub: { fontSize: 13, color: C.textMuted, marginTop: 3, lineHeight: 18 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, borderWidth: 1, borderColor: C.border },
    botao: { backgroundColor: COR, borderRadius: 14, paddingVertical: 15, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
    botaoTexto: { color: '#fff', fontWeight: '800', fontSize: 15 },
  });
}
