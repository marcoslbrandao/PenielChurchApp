// components/ChatAgendaETranscricao.tsx
//
// Pacote de 03/12/2026 (feito em 18/12/2026), igual em TODOS os chats:
//   • AgendarMensagemModal — segurar o botão de enviar: escolher quando a
//     mensagem sai (atalhos + DD/MM/AAAA e HH:MM, padrão do app). O servidor
//     envia na hora certa como se a pessoa tivesse mandado
//     (20261218160000_chat_transcricao_e_agendadas.sql).
//   • AgendadasModal — as minhas mensagens agendadas neste chat, com cancelar.
//   • TranscreverAudio — "Transcrever" embaixo de áudio (Edge Function
//     transcrever-audio, cache por arquivo).
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Modal, TextInput, Alert, ActivityIndicator, FlatList, KeyboardAvoidingView, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { supabase } from '../lib/supabase';

type Cores = { bg: string; sheetBg: string; text: string; textMuted: string; inputBarBorder: string; placeholder: string };
export type Agendada = { id: string; resumo: string; enviar_em: string; status: string };

const p2 = (n: number) => String(n).padStart(2, '0');
export const quandoTexto = (iso: string) => {
  const d = new Date(iso);
  return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
};

export async function agendarMensagem(chave: string, tabela: string, linha: Record<string, unknown>, resumo: string, quando: Date): Promise<string | null> {
  const { error } = await supabase.from('chat_agendadas').insert({
    chave, tabela, linha, resumo: resumo.slice(0, 200), enviar_em: quando.toISOString(),
  });
  return error ? error.message : null;
}
export async function minhasAgendadas(chave: string): Promise<Agendada[]> {
  const { data } = await supabase.from('chat_agendadas').select('id, resumo, enviar_em, status')
    .eq('chave', chave).eq('status', 'pendente').order('enviar_em');
  return (data as Agendada[]) ?? [];
}

export function AgendarMensagemModal({ visivel, cor, C, previa, onFechar, onAgendar }: {
  visivel: boolean; cor: string; C: Cores; previa: string; onFechar: () => void;
  onAgendar: (quando: Date) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [data, setData] = useState('');
  const [hora, setHora] = useState('');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!visivel) return;
    const d = new Date(Date.now() + 60 * 60 * 1000);
    setData(`${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`);
    setHora(`${p2(d.getHours())}:${p2(d.getMinutes())}`);
  }, [visivel]);

  const atalho = (d: Date) => {
    setData(`${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`);
    setHora(`${p2(d.getHours())}:${p2(d.getMinutes())}`);
  };
  const hoje18 = () => { const d = new Date(); d.setHours(18, 0, 0, 0); if (d.getTime() < Date.now() + 120000) d.setDate(d.getDate() + 1); return d; };
  const amanha8 = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0); return d; };
  const domingo10 = () => { const d = new Date(); d.setDate(d.getDate() + ((7 - d.getDay()) % 7 || 7)); d.setHours(10, 0, 0, 0); return d; };

  const confirmar = async () => {
    const md = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(data.trim());
    const mh = /^(\d{1,2}):(\d{2})$/.exec(hora.trim());
    if (!md || !mh) { Alert.alert(t('agendar.titulo'), t('agendar.formato')); return; }
    const q = new Date(Number(md[3]), Number(md[2]) - 1, Number(md[1]), Number(mh[1]), Number(mh[2]));
    if (isNaN(q.getTime()) || q.getDate() !== Number(md[1])) { Alert.alert(t('agendar.titulo'), t('agendar.formato')); return; }
    if (q.getTime() < Date.now() + 60000) { Alert.alert(t('agendar.titulo'), t('agendar.passado')); return; }
    if (q.getTime() > Date.now() + 59 * 86400000) { Alert.alert(t('agendar.titulo'), t('agendar.longe')); return; }
    setSalvando(true);
    const ok = await onAgendar(q);
    setSalvando(false);
    if (ok) onFechar();
  };

  return (
    <Modal visible={visivel} transparent animationType="fade" onRequestClose={onFechar}>
      <KeyboardAvoidingView style={st.fundo} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[st.caixa, { backgroundColor: C.sheetBg }]}>
          <Text style={[st.titulo, { color: C.text }]}>{t('agendar.titulo')}</Text>
          <Text style={{ color: C.textMuted, fontSize: 13 }} numberOfLines={2}>“{previa}”</Text>
          <View style={st.atalhos}>
            {[
              { r: t('agendar.em1h'), f: () => new Date(Date.now() + 3600000) },
              { r: t('agendar.hoje18'), f: hoje18 },
              { r: t('agendar.amanha8'), f: amanha8 },
              { r: t('agendar.domingo10'), f: domingo10 },
            ].map(a => (
              <TouchableOpacity key={a.r} onPress={() => atalho(a.f())} style={[st.chip, { borderColor: cor }]}>
                <Text style={{ color: cor, fontWeight: '700', fontSize: 13 }}>{a.r}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
            <TextInput value={data} onChangeText={setData} placeholder="DD/MM/AAAA" placeholderTextColor={C.placeholder}
              keyboardType="numbers-and-punctuation" style={[st.campo, { flex: 1.4, color: C.text, borderColor: C.inputBarBorder }]} />
            <TextInput value={hora} onChangeText={setHora} placeholder="HH:MM" placeholderTextColor={C.placeholder}
              keyboardType="numbers-and-punctuation" style={[st.campo, { flex: 1, color: C.text, borderColor: C.inputBarBorder }]} />
          </View>
          <TouchableOpacity disabled={salvando} onPress={confirmar} style={[st.botao, { backgroundColor: cor }]}>
            {salvando ? <ActivityIndicator color="#fff" /> : (
              <>
                <Ionicons name="time" size={18} color="#fff" />
                <Text style={st.botaoTexto}>{t('agendar.confirmar')}</Text>
              </>
            )}
          </TouchableOpacity>
          <TouchableOpacity onPress={onFechar} style={{ alignSelf: 'center', marginTop: 10 }}>
            <Text style={{ color: C.textMuted, fontWeight: '700' }}>{t('common.cancelar')}</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function AgendadasModal({ visivel, chave, cor, C, onFechar, onMudou }: {
  visivel: boolean; chave: string; cor: string; C: Cores; onFechar: () => void; onMudou: () => void;
}) {
  const { t } = useTranslation();
  const [lista, setLista] = useState<Agendada[] | null>(null);
  const ler = async () => setLista(await minhasAgendadas(chave));
  useEffect(() => { if (visivel) ler(); }, [visivel, chave]);
  const cancelar = (a: Agendada) => Alert.alert(t('agendar.cancelarTitulo'), a.resumo, [
    { text: t('common.cancelar'), style: 'cancel' },
    { text: t('agendar.cancelar'), style: 'destructive', onPress: async () => {
      await supabase.from('chat_agendadas').delete().eq('id', a.id);
      await ler(); onMudou();
    } },
  ]);
  return (
    <Modal visible={visivel} transparent animationType="fade" onRequestClose={onFechar}>
      <View style={st.fundo}>
        <View style={[st.caixa, { backgroundColor: C.sheetBg, maxHeight: '70%' }]}>
          <Text style={[st.titulo, { color: C.text }]}>{t('agendar.lista')}</Text>
          {lista === null ? <ActivityIndicator color={cor} /> : (
            <FlatList
              data={lista}
              keyExtractor={a => a.id}
              ListEmptyComponent={<Text style={{ color: C.textMuted, paddingVertical: 12 }}>{t('agendar.nenhuma')}</Text>}
              renderItem={({ item: a }) => (
                <View style={[st.linha, { borderBottomColor: C.inputBarBorder }]}>
                  <Ionicons name="time-outline" size={18} color={cor} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: C.text, fontSize: 14.5 }} numberOfLines={2}>{a.resumo}</Text>
                    <Text style={{ color: C.textMuted, fontSize: 12.5 }}>{quandoTexto(a.enviar_em)}</Text>
                  </View>
                  <TouchableOpacity onPress={() => cancelar(a)} hitSlop={8}>
                    <Ionicons name="trash-outline" size={20} color="#E53935" />
                  </TouchableOpacity>
                </View>
              )}
            />
          )}
          <TouchableOpacity onPress={onFechar} style={{ alignSelf: 'center', marginTop: 12 }}>
            <Text style={{ color: C.textMuted, fontWeight: '700' }}>{t('common.fechar')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

export function TranscreverAudio({ tabela, mensagemId, cor, corTexto, corSuave }: {
  tabela: string; mensagemId: string; cor: string; corTexto: string; corSuave: string;
}) {
  const { t } = useTranslation();
  const [estado, setEstado] = useState<'nada' | 'carregando' | 'pronto' | 'erro'>('nada');
  const [texto, setTexto] = useState('');
  const transcrever = async () => {
    setEstado('carregando');
    const { data, error } = await supabase.functions.invoke('transcrever-audio', { body: { tabela, mensagem_id: mensagemId } });
    const r = data as { texto?: string; erro?: string } | null;
    if (error || !r || r.erro || r.texto == null) { setEstado('erro'); return; }
    setTexto(r.texto || t('transcricao.vazia'));
    setEstado('pronto');
  };
  if (estado === 'pronto') {
    return <Text style={{ color: corTexto, fontSize: 13.5, fontStyle: 'italic', marginTop: 4, maxWidth: 240 }} selectable>{texto}</Text>;
  }
  return (
    <TouchableOpacity onPress={transcrever} disabled={estado === 'carregando'} style={st.transcrever} hitSlop={6}>
      {estado === 'carregando' ? <ActivityIndicator size="small" color={cor} /> : <Ionicons name="text" size={13} color={cor} />}
      <Text style={{ color: estado === 'erro' ? corSuave : cor, fontSize: 12.5, fontWeight: '700' }}>
        {estado === 'erro' ? t('transcricao.erro') : estado === 'carregando' ? t('transcricao.carregando') : t('transcricao.transcrever')}
      </Text>
    </TouchableOpacity>
  );
}

const st = StyleSheet.create({
  fundo: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 22 },
  caixa: { borderRadius: 18, padding: 18 },
  titulo: { fontSize: 17, fontWeight: '800', marginBottom: 6 },
  atalhos: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  chip: { borderWidth: 1.5, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  campo: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, textAlign: 'center' },
  botao: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 22, paddingVertical: 12, marginTop: 14 },
  botaoTexto: { color: '#fff', fontWeight: '800', fontSize: 15 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  transcrever: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4, alignSelf: 'flex-start' },
});
