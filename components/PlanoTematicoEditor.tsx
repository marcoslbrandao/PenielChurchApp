// Painel Admin dos planos tematicos (07/12/2026, etapa 2): criar e editar um
// plano com titulo, descricao, numero de dias e, para cada dia, as leituras
// ("Isaias 9:1-7; Lucas 2") e um texto curto opcional. Salva tudo de uma vez
// pela RPC plano_salvar_tematico. Rascunho (nao publicado) so o Admin ve.

import { useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, Modal, ScrollView, Alert, StyleSheet, ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../lib/supabase';
import { lerLeituras, leiturasEmTexto, rotuloDia, type Trecho } from '../lib/planosLeitura';
import { nomeDoGrupo, type PaletaPlano } from './PlanosLeitura';

type DiaForm = { leituras: string; texto: string };
const DIAS_MAX = 400;

export default function PlanoTematicoEditor({ visivel, planoId, C, podeCriarEm, onFechar, onSalvo }: {
  visivel: boolean; planoId: string | null; C: PaletaPlano;
  /** 'igreja' (Admin) e/ou os grupos que a pessoa lidera. */
  podeCriarEm: string[];
  onFechar: () => void; onSalvo: () => void;
}) {
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const st = useMemo(() => estilos(C), [C]);
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [titulo, setTitulo] = useState('');
  const [descricao, setDescricao] = useState('');
  const [nDias, setNDias] = useState('7');
  const [publicado, setPublicado] = useState(false);
  const [dias, setDias] = useState<DiaForm[]>([]);
  // De quem e o plano: 'igreja' ou o id do grupo. Plano de grupo: so o grupo (padrao) ou aberto.
  const [dono, setDono] = useState<string>('igreja');
  const [soGrupo, setSoGrupo] = useState(true);

  useEffect(() => {
    if (!visivel) return;
    if (!planoId) {
      setTitulo(''); setDescricao(''); setNDias('7'); setPublicado(false);
      setDono(podeCriarEm.includes('igreja') ? 'igreja' : (podeCriarEm[0] ?? 'igreja')); setSoGrupo(true);
      setDias(Array.from({ length: 7 }, () => ({ leituras: '', texto: '' })));
      return;
    }
    setCarregando(true);
    Promise.all([
      supabase.from('planos_leitura').select('titulo, descricao, dias, ativo, grupo, so_grupo').eq('id', planoId).maybeSingle(),
      supabase.from('planos_leitura_dias').select('dia, trechos, texto').eq('plano_id', planoId).order('dia'),
    ]).then(([p, d]) => {
      setCarregando(false);
      if (!p.data) return;
      setTitulo(p.data.titulo ?? ''); setDescricao(p.data.descricao ?? '');
      setNDias(String(p.data.dias)); setPublicado(!!p.data.ativo);
      setDono(p.data.grupo ?? 'igreja'); setSoGrupo(p.data.grupo ? !!p.data.so_grupo : true);
      const lista: DiaForm[] = Array.from({ length: p.data.dias }, () => ({ leituras: '', texto: '' }));
      (d.data ?? []).forEach((x: any) => {
        if (x.dia >= 1 && x.dia <= lista.length) {
          lista[x.dia - 1] = { leituras: leiturasEmTexto((x.trechos ?? []) as Trecho[]), texto: x.texto ?? '' };
        }
      });
      setDias(lista);
    });
  }, [visivel, planoId]);

  // Mudou o numero de dias: aumenta ou corta a lista (sem perder o que ja foi escrito antes do corte).
  const mudarNDias = (v: string) => {
    const so = v.replace(/\D/g, '').slice(0, 3);
    setNDias(so);
    const n = Math.min(DIAS_MAX, Number(so) || 0);
    if (n < 1) return;
    setDias(prev => (n > prev.length
      ? [...prev, ...Array.from({ length: n - prev.length }, () => ({ leituras: '', texto: '' }))]
      : prev.slice(0, n)));
  };

  const mudarDia = (i: number, campo: keyof DiaForm, v: string) =>
    setDias(prev => prev.map((d, j) => (j === i ? { ...d, [campo]: v } : d)));

  const salvar = async () => {
    const n = Number(nDias);
    if (!titulo.trim()) { Alert.alert(t('planosAdmin.faltaTitulo')); return; }
    if (!n || n < 1 || n > DIAS_MAX) { Alert.alert(t('planosAdmin.diasInvalidos')); return; }
    const problemas: string[] = [];
    const vazios: number[] = [];
    const json = dias.slice(0, n).map((d, i) => {
      const r = lerLeituras(d.leituras);
      if (r.erros.length) problemas.push(`${t('biblia.diaCurto', { dia: i + 1 })}: ${r.erros.join(', ')}`);
      if (!r.trechos.length && !d.texto.trim()) vazios.push(i + 1);
      return { dia: i + 1, trechos: r.trechos, texto: d.texto.trim() || null };
    });
    if (problemas.length) {
      Alert.alert(t('planosAdmin.naoEntendi'), problemas.slice(0, 8).join('\n'));
      return;
    }
    if (publicado && vazios.length) {
      Alert.alert(t('planosAdmin.diasVazios'), vazios.slice(0, 20).map(d => t('biblia.diaCurto', { dia: d })).join(', '));
      return;
    }
    setSalvando(true);
    const { error } = await supabase.rpc('plano_salvar_tematico', {
      p_id: planoId, p_titulo: titulo.trim(), p_descricao: descricao.trim() || null,
      p_dias: n, p_ativo: publicado, p_dias_json: json,
      p_grupo: dono === 'igreja' ? null : dono, p_so_grupo: dono === 'igreja' ? false : soGrupo,
    });
    setSalvando(false);
    if (error) { Alert.alert(t('biblia.erroAoSalvar'), error.message); return; }
    onSalvo();
    onFechar();
  };

  const excluir = () => {
    if (!planoId) return;
    Alert.alert(t('planosAdmin.excluirTitulo'), t('planosAdmin.excluirMsg'), [
      { text: t('common.cancelar'), style: 'cancel' },
      { text: t('planosAdmin.excluir'), style: 'destructive', onPress: async () => {
        const { error } = await supabase.rpc('plano_excluir_tematico', { p_id: planoId });
        if (error) { Alert.alert(t('biblia.erroAoSalvar'), error.message); return; }
        onSalvo(); onFechar();
      } },
    ]);
  };

  return (
    <Modal visible={visivel} animationType="slide" onRequestClose={onFechar}>
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.cardBg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[st.topo, { paddingTop: insets.top + 10 }]}>
          <TouchableOpacity onPress={onFechar} hitSlop={10}><Ionicons name="close" size={24} color={C.textMuted} /></TouchableOpacity>
          <Text style={st.topoTitulo}>{planoId ? t('planosAdmin.editar') : t('planosAdmin.novo')}</Text>
          <TouchableOpacity onPress={salvar} disabled={salvando || carregando} style={st.salvar}>
            {salvando ? <ActivityIndicator color={C.ouroBotaoTexto} size="small" /> : <Text style={st.salvarTexto}>{t('common.salvar')}</Text>}
          </TouchableOpacity>
        </View>

        {carregando ? <ActivityIndicator color={C.planoMarca} style={{ marginTop: 40 }} /> : (
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40 }} keyboardShouldPersistTaps="handled">
            {(() => {
              const opcoes = Array.from(new Set([...podeCriarEm, dono]));
              return opcoes.length > 1 && (
                <>
                  <Text style={st.rotulo}>{t('planosAdmin.planoDe')}</Text>
                  <View style={st.chips}>
                    {opcoes.map(o => (
                      <TouchableOpacity key={o} style={[st.chip, dono === o && st.chipOn]} onPress={() => setDono(o)}>
                        <Text style={[st.chipTexto, dono === o && st.chipTextoOn]}>{o === 'igreja' ? t('planosAdmin.igreja') : nomeDoGrupo(t, o)}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </>
              );
            })()}
            {dono !== 'igreja' && (
              <>
                <Text style={st.rotulo}>{t('planosAdmin.quemVe')}</Text>
                <View style={st.chips}>
                  <TouchableOpacity style={[st.chip, soGrupo && st.chipOn]} onPress={() => setSoGrupo(true)}>
                    <Text style={[st.chipTexto, soGrupo && st.chipTextoOn]}>{t('planosAdmin.soGrupo', { grupo: nomeDoGrupo(t, dono) })}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[st.chip, !soGrupo && st.chipOn]} onPress={() => setSoGrupo(false)}>
                    <Text style={[st.chipTexto, !soGrupo && st.chipTextoOn]}>{t('planosAdmin.abertoTodos')}</Text>
                  </TouchableOpacity>
                </View>
                {publicado && <Text style={st.ajuda}>{t('planosAdmin.avisoGrupo')}</Text>}
              </>
            )}

            <Text style={st.rotulo}>{t('planosAdmin.titulo')}</Text>
            <TextInput style={st.campo} value={titulo} onChangeText={setTitulo} maxLength={80}
              placeholder={t('planosAdmin.tituloEx')} placeholderTextColor={C.iconeSuave} />

            <Text style={st.rotulo}>{t('planosAdmin.descricao')}</Text>
            <TextInput style={[st.campo, { minHeight: 64, textAlignVertical: 'top' }]} value={descricao} onChangeText={setDescricao}
              maxLength={400} multiline placeholder={t('planosAdmin.descricaoEx')} placeholderTextColor={C.iconeSuave} />

            <View style={st.linha}>
              <View style={{ flex: 1 }}>
                <Text style={st.rotulo}>{t('planosAdmin.numeroDias')}</Text>
                <TextInput style={[st.campo, { width: 90 }]} value={nDias} onChangeText={mudarNDias} keyboardType="number-pad" maxLength={3} />
              </View>
              <TouchableOpacity style={[st.publicar, publicado && st.publicarOn]} onPress={() => setPublicado(v => !v)}>
                <Ionicons name={publicado ? 'eye' : 'eye-off'} size={16} color={publicado ? C.ouroBotaoTexto : C.textMuted} />
                <Text style={[st.publicarTexto, publicado && { color: C.ouroBotaoTexto }]}>
                  {publicado ? t('planosAdmin.publicado') : t('planosAdmin.rascunho')}
                </Text>
              </TouchableOpacity>
            </View>
            <Text style={st.ajuda}>{t('planosAdmin.ajudaLeituras')}</Text>

            {dias.map((d, i) => {
              const r = d.leituras.trim() ? lerLeituras(d.leituras) : null;
              return (
                <View key={i} style={st.dia}>
                  <Text style={st.diaTitulo}>{t('biblia.diaCurto', { dia: i + 1 })}</Text>
                  <TextInput style={st.campo} value={d.leituras} onChangeText={v => mudarDia(i, 'leituras', v)}
                    placeholder="Isaías 9:1-7; Lucas 2" placeholderTextColor={C.iconeSuave} autoCapitalize="words" />
                  {!!r && (r.erros.length
                    ? <Text style={st.erro}>{t('planosAdmin.naoEntendiTrecho', { trecho: r.erros.join(', ') })}</Text>
                    : <Text style={st.previa}>✓ {rotuloDia(r.trechos, i18n.language)}</Text>)}
                  <TextInput style={[st.campo, { minHeight: 56, textAlignVertical: 'top', marginTop: 8 }]} value={d.texto}
                    onChangeText={v => mudarDia(i, 'texto', v)} multiline maxLength={5000}
                    placeholder={t('planosAdmin.textoDia')} placeholderTextColor={C.iconeSuave} />
                </View>
              );
            })}

            {!!planoId && (
              <TouchableOpacity onPress={excluir} style={{ alignSelf: 'center', paddingVertical: 16 }}>
                <Text style={st.excluirTexto}>{t('planosAdmin.excluir')}</Text>
              </TouchableOpacity>
            )}
          </ScrollView>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

function estilos(C: PaletaPlano) { return StyleSheet.create({
  topo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 0.5, borderBottomColor: C.cardBorder },
  topoTitulo: { fontSize: 16, fontWeight: '600', color: C.textPrimary },
  salvar: { backgroundColor: C.ouro, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 8, minWidth: 70, alignItems: 'center' },
  salvarTexto: { fontSize: 13, fontWeight: '700', color: C.ouroBotaoTexto },
  rotulo: { fontSize: 12, fontWeight: '600', color: C.textMuted, marginTop: 14, marginBottom: 6 },
  campo: { backgroundColor: C.chipBg, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: C.textPrimary },
  linha: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  publicar: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 10, backgroundColor: C.chipBg },
  publicarOn: { backgroundColor: C.ouro },
  publicarTexto: { fontSize: 13, fontWeight: '700', color: C.textMuted },
  ajuda: { fontSize: 12, color: C.textMuted, lineHeight: 17, marginTop: 14 },
  dia: { marginTop: 16, paddingTop: 12, borderTopWidth: 0.5, borderTopColor: C.linha },
  diaTitulo: { fontSize: 13, fontWeight: '700', color: C.planoMarca, marginBottom: 6 },
  previa: { fontSize: 12, color: C.textMuted, marginTop: 5 },
  erro: { fontSize: 12, color: '#C0392B', marginTop: 5 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 14, backgroundColor: C.chipBg },
  chipOn: { backgroundColor: C.planoMarca },
  chipTexto: { fontSize: 13, fontWeight: '600', color: C.textPrimary },
  chipTextoOn: { color: C.cardBg },
  excluirTexto: { fontSize: 13, fontWeight: '600', color: '#C0392B', textDecorationLine: 'underline' },
}); }
