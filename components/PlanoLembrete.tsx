// Lembrete diario do plano de leitura (07/12/2026, etapa 3). A pessoa liga ou
// desliga e escolhe o horario (de 15 em 15 min, hora de Londres). O envio e
// feito pelo job planos-lembrete-diario no Supabase.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, Modal, ScrollView, Alert, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { supabase } from '../lib/supabase';
import type { PaletaPlano } from './PlanosLeitura';

type Lembrete = { hora: number; minuto: number; ativo: boolean };
const HORAS = Array.from({ length: 19 }, (_, i) => i + 5); // 05h a 23h
const MINUTOS = [0, 15, 30, 45];
const hhmm = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;

export default function PlanoLembrete({ userId, C }: { userId: string; C: PaletaPlano }) {
  const { t } = useTranslation();
  const st = useMemo(() => estilos(C), [C]);
  const [lembrete, setLembrete] = useState<Lembrete | null>(null);
  const [aberto, setAberto] = useState(false);
  const [hora, setHora] = useState(7);
  const [minuto, setMinuto] = useState(0);

  const carregar = useCallback(() => {
    supabase.from('planos_lembrete').select('hora, minuto, ativo').eq('user_id', userId).maybeSingle()
      .then(({ data }) => setLembrete(data ? (data as Lembrete) : null));
  }, [userId]);
  useEffect(() => { carregar(); }, [carregar]);

  const abrir = () => {
    setHora(lembrete?.hora ?? 7);
    setMinuto(lembrete?.minuto ?? 0);
    setAberto(true);
  };

  const salvar = async (ativo: boolean) => {
    const { error } = await supabase.from('planos_lembrete').upsert({
      user_id: userId, hora, minuto, ativo, atualizado_em: new Date().toISOString(),
    });
    if (error) { Alert.alert(t('biblia.erroAoSalvar'), t('biblia.planoErro')); return; }
    setLembrete({ hora, minuto, ativo });
    setAberto(false);
  };

  const ligado = !!lembrete?.ativo;
  return (
    <>
      <TouchableOpacity style={st.linha} onPress={abrir}>
        <Ionicons name={ligado ? 'notifications' : 'notifications-outline'} size={16} color={ligado ? C.ouroTexto : C.textMuted} />
        <Text style={[st.linhaTexto, ligado && { color: C.textPrimary }]}>
          {ligado ? t('planos.lembreteAs', { hora: hhmm(lembrete!.hora, lembrete!.minuto) }) : t('planos.lembreteAtivar')}
        </Text>
        <Ionicons name="chevron-forward" size={14} color={C.iconeSuave} />
      </TouchableOpacity>

      <Modal visible={aberto} transparent animationType="slide" onRequestClose={() => setAberto(false)}>
        <View style={st.fundo}>
          <View style={st.caixa}>
            <View style={st.topo}>
              <Text style={st.titulo}>{t('planos.lembreteTitulo')}</Text>
              <TouchableOpacity onPress={() => setAberto(false)} hitSlop={10}><Ionicons name="close" size={22} color={C.textMuted} /></TouchableOpacity>
            </View>
            <Text style={st.ajuda}>{t('planos.lembreteAjuda')}</Text>

            <Text style={st.rotulo}>{t('planos.lembreteHora')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.chips}>
              {HORAS.map(h => (
                <TouchableOpacity key={h} style={[st.chip, h === hora && st.chipOn]} onPress={() => setHora(h)}>
                  <Text style={[st.chipTexto, h === hora && st.chipTextoOn]}>{String(h).padStart(2, '0')}h</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <Text style={st.rotulo}>{t('planos.lembreteMinuto')}</Text>
            <View style={st.chips}>
              {MINUTOS.map(m => (
                <TouchableOpacity key={m} style={[st.chip, m === minuto && st.chipOn]} onPress={() => setMinuto(m)}>
                  <Text style={[st.chipTexto, m === minuto && st.chipTextoOn]}>:{String(m).padStart(2, '0')}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity style={st.botao} onPress={() => salvar(true)}>
              <Ionicons name="notifications" size={16} color={C.ouroBotaoTexto} />
              <Text style={st.botaoTexto}>{t('planos.lembreteSalvar', { hora: hhmm(hora, minuto) })}</Text>
            </TouchableOpacity>
            {ligado && (
              <TouchableOpacity onPress={() => salvar(false)} style={{ alignSelf: 'center', paddingVertical: 12 }}>
                <Text style={st.desligar}>{t('planos.lembreteDesligar')}</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </Modal>
    </>
  );
}

function estilos(C: PaletaPlano) { return StyleSheet.create({
  linha: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 14, marginBottom: 12, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, backgroundColor: C.chipBg },
  linhaTexto: { flex: 1, fontSize: 13, fontWeight: '600', color: C.textMuted },
  fundo: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  caixa: { backgroundColor: C.cardBg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 34 },
  topo: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  titulo: { fontSize: 16, fontWeight: '600', color: C.textPrimary },
  ajuda: { fontSize: 12, color: C.textMuted, lineHeight: 17 },
  rotulo: { fontSize: 12, fontWeight: '600', color: C.textMuted, marginTop: 16, marginBottom: 8 },
  chips: { flexDirection: 'row', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 14, backgroundColor: C.chipBg },
  chipOn: { backgroundColor: C.planoMarca },
  chipTexto: { fontSize: 13, fontWeight: '600', color: C.textPrimary },
  chipTextoOn: { color: C.cardBg },
  botao: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: C.ouro, borderRadius: 12, paddingVertical: 13, marginTop: 22 },
  botaoTexto: { fontSize: 14, fontWeight: '700', color: C.ouroBotaoTexto },
  desligar: { fontSize: 13, fontWeight: '600', color: C.textMuted, textDecorationLine: 'underline' },
}); }
