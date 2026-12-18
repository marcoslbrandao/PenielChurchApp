// components/KidsSala.tsx
//
// Peniel Kids — check-in, chamar o responsável e retirada (18/12/2026).
// Regras e pushes no banco (20261218150000_kids_check_in.sql).
//   • KidsSalaModal — tela da EQUIPE (grupo 'infantil'): todas as crianças,
//     "Entrou", "Chamar responsável" (com motivo), "Saiu" (com o código que o
//     responsável mostra no app). Atualiza sozinha (Realtime).
//   • CartaoMeusNaSala — para o RESPONSÁVEL, no topo do Peniel Kids: o código
//     de retirada em letras grandes e, se a salinha chamou, "Estou indo".
import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Modal, FlatList, ActivityIndicator, Alert, TextInput,
  RefreshControl, KeyboardAvoidingView, Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../lib/supabase';

type Cores = {
  primary: string; accent: string; bg: string; surface: string; surfaceAlt: string;
  text: string; textMuted: string; textDim: string; border: string; alerta: string; alertaBg: string;
};

type NaSala = {
  crianca_id: string; nome: string; sobrenome: string; data_nascimento: string | null;
  alergias: string | null; necessidades_especiais: string | null; responsavel_nome: string;
  autoriza_fotos: boolean | null; entrada_em: string | null; saida_em: string | null;
  chamadas: number; ultima_chamada_em: string | null; ultimo_motivo: string | null;
  resposta: string | null; resposta_em: string | null;
};
type MeuNaSala = {
  crianca_id: string; nome: string; codigo: string; entrada_em: string; saida_em: string | null;
  ultima_chamada_em: string | null; ultimo_motivo: string | null; resposta: string | null;
};

const hora = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

function useAtualizaKids(atualizar: () => void, ativo: boolean) {
  useEffect(() => {
    if (!ativo) return;
    atualizar();
    const canal = supabase
      .channel(`kids_presencas_${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'kids_presencas' }, () => atualizar())
      .subscribe();
    return () => { supabase.removeChannel(canal); };
  }, [ativo, atualizar]);
}

// ── Equipe ─────────────────────────────────────────────────────────────────
export function KidsSalaModal({ visivel, C, onFechar }: { visivel: boolean; C: Cores; onFechar: () => void }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [lista, setLista] = useState<NaSala[] | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [saindo, setSaindo] = useState<NaSala | null>(null);
  const [codigo, setCodigo] = useState('');
  const [chamando, setChamando] = useState<NaSala | null>(null);

  const atualizar = useCallback(async () => {
    const { data } = await supabase.rpc('kids_sala_hoje');
    setLista((data as NaSala[]) ?? []);
  }, []);
  useAtualizaKids(atualizar, visivel);

  const erro = (e: any) => {
    const m = String(e?.message ?? '');
    Alert.alert(t('kidsSala.titulo'), m.includes('peniel_sem_checkin') ? t('kidsSala.semCheckin') : t('kidsSala.erro'));
  };

  const checkin = async (c: NaSala) => {
    setOcupado(c.crianca_id);
    const { error } = await supabase.rpc('kids_checkin', { p_crianca: c.crianca_id });
    setOcupado(null);
    if (error) erro(error); else atualizar();
  };

  const chamar = async (c: NaSala, motivo: string | null) => {
    setChamando(null);
    setOcupado(c.crianca_id);
    const { error } = await supabase.rpc('kids_chamar_responsavel', { p_crianca: c.crianca_id, p_motivo: motivo });
    setOcupado(null);
    if (error) erro(error);
    else { Alert.alert(t('kidsSala.titulo'), t('kidsSala.chamado', { nome: c.responsavel_nome || c.nome })); atualizar(); }
  };

  const checkout = async () => {
    if (!saindo) return;
    const c = saindo;
    setOcupado(c.crianca_id);
    const { data, error } = await supabase.rpc('kids_checkout', { p_crianca: c.crianca_id, p_codigo: codigo.trim() });
    setOcupado(null);
    if (error) { erro(error); return; }
    if (data === 'codigo_errado') { Alert.alert(t('kidsSala.titulo'), t('kidsSala.codigoErrado')); return; }
    setSaindo(null); setCodigo(''); atualizar();
  };

  const motivos = [t('kidsSala.motivoChorando'), t('kidsSala.motivoBanheiro'), t('kidsSala.motivoMalEstar'), t('kidsSala.motivoOutro')];
  const naSala = (lista ?? []).filter(c => c.entrada_em && !c.saida_em).length;

  return (
    <Modal visible={visivel} animationType="slide" onRequestClose={onFechar}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <View style={[st.topo, { paddingTop: insets.top + 8, backgroundColor: C.primary }]}>
          <TouchableOpacity onPress={onFechar} hitSlop={10}><Ionicons name="close" size={26} color="#fff" /></TouchableOpacity>
          <View style={{ alignItems: 'center' }}>
            <Text style={st.topoTitulo}>{t('kidsSala.titulo')}</Text>
            <Text style={st.topoSub}>{t('kidsSala.naSalaAgora', { n: naSala })}</Text>
          </View>
          <View style={{ width: 26 }} />
        </View>
        {lista === null ? <ActivityIndicator color={C.accent} style={{ marginTop: 40 }} /> : (
          <FlatList
            data={lista}
            keyExtractor={c => c.crianca_id}
            contentContainerStyle={{ padding: 14, gap: 10, paddingBottom: insets.bottom + 24 }}
            refreshControl={<RefreshControl refreshing={false} onRefresh={atualizar} tintColor={C.accent} />}
            ListEmptyComponent={<Text style={{ color: C.textMuted, textAlign: 'center', marginTop: 30 }}>{t('kidsSala.vazio')}</Text>}
            renderItem={({ item: c }) => {
              const dentro = !!c.entrada_em && !c.saida_em;
              const saiu = !!c.saida_em;
              const chamadoAberto = dentro && !!c.ultima_chamada_em;
              return (
                <View style={[st.card, { backgroundColor: C.surface, borderColor: dentro ? C.accent : C.border }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <View style={[st.bola, { backgroundColor: dentro ? C.accent : C.surfaceAlt }]}>
                      <Text style={{ color: dentro ? '#fff' : C.textMuted, fontWeight: '800' }}>{c.nome.charAt(0)}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: C.text, fontWeight: '800', fontSize: 15.5 }}>{c.nome} {c.sobrenome}</Text>
                      <Text style={{ color: C.textMuted, fontSize: 12.5 }}>
                        {t('kidsSala.responsavel')}: {c.responsavel_nome || '—'}
                      </Text>
                      <Text style={{ color: dentro ? C.accent : C.textDim, fontSize: 12.5, fontWeight: '700', marginTop: 2 }}>
                        {dentro ? t('kidsSala.entrouAs', { h: hora(c.entrada_em) })
                          : saiu ? t('kidsSala.saiuAs', { h: hora(c.saida_em) })
                          : t('kidsSala.fora')}
                      </Text>
                    </View>
                    {ocupado === c.crianca_id && <ActivityIndicator color={C.accent} />}
                  </View>
                  {(!!c.alergias || !!c.necessidades_especiais || c.autoriza_fotos !== true) && (
                    <View style={[st.alerta, { backgroundColor: C.alertaBg }]}>
                      {!!c.alergias && <Text style={{ color: C.alerta, fontWeight: '800', fontSize: 12.5 }}>⚠️ {t('kidsSala.alergia')}: {c.alergias}</Text>}
                      {!!c.necessidades_especiais && <Text style={{ color: C.alerta, fontSize: 12.5 }}>{t('kidsSala.necessidade')}: {c.necessidades_especiais}</Text>}
                      {c.autoriza_fotos !== true && <Text style={{ color: C.alerta, fontSize: 12.5 }}>📵 {t('kidsSala.semFotos')}</Text>}
                    </View>
                  )}
                  {chamadoAberto && (
                    <Text style={{ color: c.resposta === 'indo' ? '#1DAA61' : C.alerta, fontSize: 12.5, fontWeight: '700' }}>
                      {c.resposta === 'indo'
                        ? t('kidsSala.estaIndo', { h: hora(c.resposta_em) })
                        : t('kidsSala.chamadoAs', { h: hora(c.ultima_chamada_em), n: c.chamadas })}
                    </Text>
                  )}
                  <View style={st.botoes}>
                    {!dentro ? (
                      <TouchableOpacity disabled={!!ocupado} onPress={() => checkin(c)} style={[st.botao, { backgroundColor: C.accent }]}>
                        <Ionicons name="log-in-outline" size={17} color="#fff" />
                        <Text style={st.botaoTexto}>{saiu ? t('kidsSala.entrouDeNovo') : t('kidsSala.entrou')}</Text>
                      </TouchableOpacity>
                    ) : (
                      <>
                        <TouchableOpacity disabled={!!ocupado} onPress={() => setChamando(c)} style={[st.botao, { backgroundColor: C.alerta }]}>
                          <Ionicons name="notifications" size={17} color="#fff" />
                          <Text style={st.botaoTexto}>{t('kidsSala.chamar')}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity disabled={!!ocupado} onPress={() => { setSaindo(c); setCodigo(''); }}
                          style={[st.botao, { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: C.border }]}>
                          <Ionicons name="log-out-outline" size={17} color={C.text} />
                          <Text style={[st.botaoTexto, { color: C.text }]}>{t('kidsSala.saiu')}</Text>
                        </TouchableOpacity>
                      </>
                    )}
                  </View>
                </View>
              );
            }}
          />
        )}

        {/* Motivo da chamada */}
        <Modal visible={!!chamando} transparent animationType="fade" onRequestClose={() => setChamando(null)}>
          <View style={st.fundo}>
            <View style={[st.caixa, { backgroundColor: C.surface }]}>
              <Text style={[st.caixaTitulo, { color: C.text }]}>{t('kidsSala.chamarQuem', { nome: chamando?.responsavel_nome || '' })}</Text>
              <Text style={{ color: C.textMuted, fontSize: 13, marginBottom: 10 }}>{t('kidsSala.chamarExplica')}</Text>
              {motivos.map((m, i) => (
                <TouchableOpacity key={i} onPress={() => chamando && chamar(chamando, i === motivos.length - 1 ? null : m)}
                  style={[st.opcao, { borderColor: C.border }]}>
                  <Text style={{ color: C.text, fontSize: 15 }}>{m}</Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity onPress={() => setChamando(null)} style={{ alignSelf: 'center', marginTop: 8 }}>
                <Text style={{ color: C.textMuted, fontWeight: '700' }}>{t('common.cancelar')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

        {/* Código da retirada */}
        <Modal visible={!!saindo} transparent animationType="fade" onRequestClose={() => setSaindo(null)}>
          <KeyboardAvoidingView style={st.fundo} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={[st.caixa, { backgroundColor: C.surface }]}>
              <Text style={[st.caixaTitulo, { color: C.text }]}>{t('kidsSala.retiradaDe', { nome: saindo?.nome ?? '' })}</Text>
              <Text style={{ color: C.textMuted, fontSize: 13, marginBottom: 12 }}>{t('kidsSala.pecaCodigo')}</Text>
              <TextInput value={codigo} onChangeText={v => setCodigo(v.replace(/\D/g, '').slice(0, 3))}
                keyboardType="number-pad" maxLength={3} autoFocus placeholder="000" placeholderTextColor={C.textDim}
                style={[st.codigo, { color: C.text, borderColor: C.border }]} />
              <TouchableOpacity disabled={codigo.length !== 3 || !!ocupado} onPress={checkout}
                style={[st.botao, { backgroundColor: codigo.length === 3 ? C.accent : C.surfaceAlt, marginTop: 14, alignSelf: 'stretch' }]}>
                <Text style={st.botaoTexto}>{t('kidsSala.confirmarSaida')}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setSaindo(null)} style={{ alignSelf: 'center', marginTop: 10 }}>
                <Text style={{ color: C.textMuted, fontWeight: '700' }}>{t('common.cancelar')}</Text>
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </Modal>
      </View>
    </Modal>
  );
}

// ── Responsável ────────────────────────────────────────────────────────────
export function CartaoMeusNaSala({ C }: { C: Cores }) {
  const { t } = useTranslation();
  const [meus, setMeus] = useState<MeuNaSala[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const atualizar = useCallback(async () => {
    const { data } = await supabase.rpc('kids_meus_na_sala');
    setMeus((data as MeuNaSala[]) ?? []);
  }, []);
  useAtualizaKids(atualizar, true);

  const indo = async (c: MeuNaSala) => {
    setOcupado(true);
    const { error } = await supabase.rpc('kids_estou_indo', { p_crianca: c.crianca_id });
    setOcupado(false);
    if (error) Alert.alert(t('kidsSala.titulo'), t('kidsSala.erro')); else atualizar();
  };

  const dentro = meus.filter(m => !m.saida_em);
  if (!dentro.length) return null;
  return (
    <View style={{ gap: 10, marginBottom: 14 }}>
      {dentro.map(c => {
        const chamado = !!c.ultima_chamada_em && c.resposta !== 'indo';
        return (
          <View key={c.crianca_id} style={[st.cartao, { backgroundColor: chamado ? C.alertaBg : C.surface, borderColor: chamado ? C.alerta : C.accent }]}>
            <Text style={{ color: chamado ? C.alerta : C.accent, fontSize: 11.5, fontWeight: '800', letterSpacing: 0.8 }}>
              {chamado ? t('kidsSala.salaChamou').toUpperCase() : t('kidsSala.naSalinha').toUpperCase()}
            </Text>
            <Text style={{ color: C.text, fontSize: 16, fontWeight: '800', marginTop: 4 }}>
              {t('kidsSala.estaNaSala', { nome: c.nome, h: hora(c.entrada_em) })}
            </Text>
            {chamado && !!c.ultimo_motivo && <Text style={{ color: C.alerta, fontSize: 14, marginTop: 2 }}>{c.ultimo_motivo}</Text>}
            <Text style={{ color: C.textMuted, fontSize: 12.5, marginTop: 10 }}>{t('kidsSala.seuCodigo')}</Text>
            <Text style={{ color: C.text, fontSize: 44, fontWeight: '900', letterSpacing: 10 }}>{c.codigo}</Text>
            {chamado ? (
              <TouchableOpacity disabled={ocupado} onPress={() => indo(c)} style={[st.botao, { backgroundColor: C.alerta, marginTop: 8 }]}>
                <Ionicons name="walk" size={18} color="#fff" />
                <Text style={st.botaoTexto}>{t('kidsSala.estouIndo')}</Text>
              </TouchableOpacity>
            ) : c.resposta === 'indo' ? (
              <Text style={{ color: '#1DAA61', fontWeight: '700', marginTop: 6 }}>{t('kidsSala.avisamosEquipe')}</Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const st = StyleSheet.create({
  topo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 12 },
  topoTitulo: { color: '#fff', fontSize: 17, fontWeight: '800' },
  topoSub: { color: 'rgba(255,255,255,0.75)', fontSize: 12, marginTop: 1 },
  card: { borderWidth: 1.5, borderRadius: 14, padding: 12, gap: 8 },
  bola: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  alerta: { borderRadius: 10, padding: 8, gap: 2 },
  botoes: { flexDirection: 'row', gap: 8 },
  botao: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 22, paddingVertical: 10, paddingHorizontal: 12 },
  botaoTexto: { color: '#fff', fontWeight: '800', fontSize: 14 },
  fundo: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 24 },
  caixa: { borderRadius: 18, padding: 18 },
  caixaTitulo: { fontSize: 17, fontWeight: '800', marginBottom: 4 },
  opcao: { borderWidth: 1, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, marginTop: 8 },
  codigo: { borderWidth: 1.5, borderRadius: 14, fontSize: 34, fontWeight: '900', letterSpacing: 12, textAlign: 'center', paddingVertical: 10 },
  cartao: { borderWidth: 2, borderRadius: 16, padding: 14, alignItems: 'center' },
});
