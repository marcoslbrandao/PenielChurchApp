import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Modal, Alert,
  ActivityIndicator, TextInput, KeyboardAvoidingView, Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { supabase } from '../lib/supabase';
import { nomeCurto } from '../lib/nomeCurto';

// Checklist por area de escala (pedido do Marcos, 06/12/2026).
// Ve: quem esta em alguma area (todas as areas). Edita: lider da area ou admin.
// Marca: quem esta escalado na area no dia, o lider ou o admin. Cada marcacao
// fica presa a data do culto, entao no culto seguinte a lista aparece zerada.

const C = {
  bg: '#F7F4EE', surface: '#FFFFFF', surfaceAlt: '#F0EDE8',
  border: '#E5E0D8', primary: '#1A1740', accent: '#C8960A',
  text: '#1A1A2E', textMuted: '#6E6A63', textDim: '#A19B92',
  danger: '#DC2626', ok: '#059669',
};

type Momento = 'antes' | 'durante' | 'depois';
const MOMENTOS: Momento[] = ['antes', 'durante', 'depois'];
const ROTULO_MOMENTO: Record<Momento, string> = {
  antes: 'escalas.momentoAntes', durante: 'escalas.momentoDurante', depois: 'escalas.momentoDepois',
};

export type ChecklistArea = {
  id: string; nome: string; total: number; feitos: number;
  pode_editar: boolean; pode_marcar: boolean;
};
type Item = {
  id: string; momento: Momento; titulo: string; detalhe: string | null; horario: string | null;
  ordem: number; marcado: boolean; marcador_nome: string | null; marcador_sobrenome: string | null;
  marcado_em: string | null;
};

function formatDataLonga(iso: string, lng = 'pt-BR'): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(lng, { weekday: 'long', day: '2-digit', month: 'long' });
}

// ─── Aba Checklist: um card por area, com o progresso do culto escolhido ──────
export function ChecklistAba({ datas, corDaArea, icone, onAbrir, versao }: {
  datas: string[];                       // proximos cultos (YYYY-MM-DD), ja ordenados
  corDaArea: Record<string, string>;
  icone: (nome: string) => keyof typeof Ionicons.glyphMap;
  onAbrir: (area: ChecklistArea, data: string) => void;
  versao: number;                        // muda quando o modal fecha -> recarrega o progresso
}) {
  const { t, i18n } = useTranslation();
  const [idx, setIdx] = useState(0);
  const [areas, setAreas] = useState<ChecklistArea[] | null>(null);
  const data = datas[Math.min(idx, datas.length - 1)];

  const carregar = useCallback(async () => {
    if (!data) { setAreas([]); return; }
    const { data: rows, error } = await supabase.rpc('checklist_areas', { p_data: data });
    if (error) { Alert.alert(t('common.erro'), error.message); setAreas([]); return; }
    setAreas((rows ?? []) as ChecklistArea[]);
  }, [data, t]);

  useEffect(() => { carregar(); }, [carregar, versao]);

  if (!data) {
    return (
      <View style={s.emptyCard}>
        <Ionicons name="checkbox-outline" size={28} color={C.textDim} />
        <Text style={s.emptyMsg}>{t('escalas.semDesignacoesGeral')}</Text>
      </View>
    );
  }

  return (
    <View>
      <View style={s.dataBanner}>
        <TouchableOpacity onPress={() => setIdx(i => Math.max(0, i - 1))} disabled={idx === 0} hitSlop={10}>
          <Ionicons name="chevron-back" size={18} color={idx === 0 ? '#ffffff44' : '#fff'} />
        </TouchableOpacity>
        <Ionicons name="calendar" size={16} color={C.accent} style={{ marginLeft: 6 }} />
        <Text style={s.dataBannerText}>{formatDataLonga(data, i18n.language)}</Text>
        <TouchableOpacity onPress={() => setIdx(i => Math.min(datas.length - 1, i + 1))} disabled={idx >= datas.length - 1} hitSlop={10}>
          <Ionicons name="chevron-forward" size={18} color={idx >= datas.length - 1 ? '#ffffff44' : '#fff'} />
        </TouchableOpacity>
      </View>
      <Text style={s.intro}>{t('escalas.checklistIntro')}</Text>

      {areas === null ? (
        <ActivityIndicator color={C.primary} style={{ marginTop: 20 }} />
      ) : (
        <View style={s.areaGrid}>
          {areas.map(a => {
            const cor = corDaArea[a.nome] ?? C.primary;
            const completo = a.total > 0 && a.feitos >= a.total;
            return (
              <TouchableOpacity
                key={a.id}
                activeOpacity={0.8}
                onPress={() => onAbrir(a, data)}
                style={[s.areaCard, { borderTopColor: cor, backgroundColor: cor + '0D' }]}
              >
                <View style={s.areaCardHead}>
                  <View style={[s.areaIcon, { backgroundColor: cor }]}>
                    <Ionicons name={icone(a.nome)} size={13} color="#fff" />
                  </View>
                  <Text style={[s.areaCardNome, { color: cor }]} numberOfLines={2}>{a.nome}</Text>
                </View>
                {a.total === 0 ? (
                  <Text style={s.semItens}>{t('escalas.checklistSemItens')}</Text>
                ) : (
                  <>
                    <View style={s.progressoRow}>
                      <Text style={[s.progressoTexto, completo && { color: C.ok }]}>
                        {t('escalas.checklistProgresso', { feitos: a.feitos, total: a.total })}
                      </Text>
                      {completo && <Ionicons name="checkmark-circle" size={16} color={C.ok} />}
                    </View>
                    <View style={s.barra}>
                      <View style={[s.barraCheia, { width: `${Math.round((a.feitos / a.total) * 100)}%`, backgroundColor: completo ? C.ok : cor }]} />
                    </View>
                  </>
                )}
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </View>
  );
}

// ─── Checklist de uma area num dia (marcar / editar) ──────────────────────────
export function ChecklistAreaModal({ area, data, cor, onClose }: {
  area: { id: string; nome: string; pode_editar: boolean; pode_marcar: boolean } | null;
  data: string; cor: string; onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [itens, setItens] = useState<Item[] | null>(null);
  const [editando, setEditando] = useState(false);
  const [form, setForm] = useState<{ id?: string; momento: Momento; titulo: string; detalhe: string; horario: string } | null>(null);
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(async () => {
    if (!area) return;
    const { data: rows, error } = await supabase.rpc('checklist_do_dia', { p_area: area.id, p_data: data });
    if (error) { Alert.alert(t('common.erro'), error.message); setItens([]); return; }
    setItens((rows ?? []) as Item[]);
  }, [area, data, t]);

  useEffect(() => {
    if (area) { setItens(null); setEditando(false); setForm(null); carregar(); }
  }, [area, carregar]);

  // Otimista: marca na hora e desfaz se o banco recusar.
  const alternar = async (item: Item) => {
    if (!area?.pode_marcar || editando) return;
    const anterior = itens;
    setItens(prev => (prev ?? []).map(i => (i.id === item.id ? { ...i, marcado: !i.marcado } : i)));
    const { error } = item.marcado
      ? await supabase.from('checklist_marcacoes').delete().eq('item_id', item.id).eq('data', data)
      : await supabase.from('checklist_marcacoes').insert({ item_id: item.id, data });
    if (error) { setItens(anterior); Alert.alert(t('common.erro'), error.message); return; }
    carregar(); // traz quem marcou e a hora
  };

  const salvarItem = async () => {
    if (!area || !form) return;
    const titulo = form.titulo.trim();
    if (!titulo) { Alert.alert(t('common.atencao'), t('escalas.checklistTituloObrigatorio')); return; }
    setSalvando(true);
    const campos = {
      momento: form.momento, titulo,
      detalhe: form.detalhe.trim() || null, horario: form.horario.trim() || null,
    };
    let error;
    if (form.id) {
      ({ error } = await supabase.from('checklist_itens')
        .update({ ...campos, updated_at: new Date().toISOString() }).eq('id', form.id));
    } else {
      const ordem = Math.max(-1, ...(itens ?? []).filter(i => i.momento === form.momento).map(i => i.ordem)) + 1;
      ({ error } = await supabase.from('checklist_itens').insert({ ...campos, area_id: area.id, ordem }));
    }
    setSalvando(false);
    if (error) { Alert.alert(t('common.erro'), error.message); return; }
    setForm(null);
    carregar();
  };

  // "Remover" so desliga o item: as marcacoes antigas continuam no historico.
  const removerItem = (item: Item) => {
    Alert.alert(
      t('escalas.checklistRemoverTitulo'),
      t('escalas.checklistRemoverMsg', { titulo: item.titulo }),
      [
        { text: t('common.cancelar'), style: 'cancel' },
        {
          text: t('common.remover'), style: 'destructive',
          onPress: async () => {
            const { error } = await supabase.from('checklist_itens').update({ ativo: false }).eq('id', item.id);
            if (error) { Alert.alert(t('common.erro'), error.message); return; }
            carregar();
          },
        },
      ],
    );
  };

  // Sobe/desce dentro do mesmo momento (troca a ordem com o vizinho).
  const mover = async (item: Item, dir: -1 | 1) => {
    const lista = (itens ?? []).filter(i => i.momento === item.momento);
    const pos = lista.findIndex(i => i.id === item.id);
    const vizinho = lista[pos + dir];
    if (!vizinho) return;
    // Reescreve a ordem do momento inteiro (evita empate quando dois itens tem a mesma ordem).
    const nova = [...lista];
    [nova[pos], nova[pos + dir]] = [nova[pos + dir], nova[pos]];
    setItens(prev => {
      const outros = (prev ?? []).filter(i => i.momento !== item.momento);
      return [...outros, ...nova.map((i, k) => ({ ...i, ordem: k }))];
    });
    const results = await Promise.all(nova.map((i, k) =>
      supabase.from('checklist_itens').update({ ordem: k }).eq('id', i.id)));
    const erro = results.find(r => r.error)?.error;
    if (erro) Alert.alert(t('common.erro'), erro.message);
    carregar();
  };

  const hora = (iso: string | null) =>
    iso ? new Date(iso).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' }) : '';

  const total = itens?.length ?? 0;
  const feitos = itens?.filter(i => i.marcado).length ?? 0;

  return (
    <Modal visible={!!area} animationType="slide" transparent onRequestClose={form ? () => setForm(null) : onClose}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={md.overlay}>
          <View style={md.sheet}>
            <View style={[md.header, { borderBottomColor: cor }]}>
              <View style={{ flex: 1 }}>
                <Text style={[md.title, { color: cor }]} numberOfLines={1}>{area?.nome}</Text>
                <Text style={md.sub}>{formatDataLonga(data, i18n.language)}{total > 0 ? ` · ${feitos}/${total}` : ''}</Text>
              </View>
              {area?.pode_editar && !form && (
                <TouchableOpacity onPress={() => setEditando(e => !e)} style={[md.editarBtn, editando && { backgroundColor: C.primary }]}>
                  <Ionicons name={editando ? 'checkmark' : 'create-outline'} size={15} color={editando ? '#fff' : C.primary} />
                  <Text style={[md.editarTexto, editando && { color: '#fff' }]}>
                    {editando ? t('escalas.checklistConcluir') : t('escalas.checklistEditar')}
                  </Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={form ? () => setForm(null) : onClose} hitSlop={8} style={{ marginLeft: 10 }}>
                <Ionicons name="close" size={22} color={C.textMuted} />
              </TouchableOpacity>
            </View>

            {form ? (
              <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled">
                <Text style={md.formTitulo}>{form.id ? t('escalas.checklistEditarItem') : t('escalas.checklistNovoItem')}</Text>
                <View style={md.chips}>
                  {MOMENTOS.map(m => (
                    <TouchableOpacity key={m} onPress={() => setForm({ ...form, momento: m })}
                      style={[md.chip, form.momento === m && { backgroundColor: cor, borderColor: cor }]}>
                      <Text style={[md.chipTexto, form.momento === m && { color: '#fff' }]}>{t(ROTULO_MOMENTO[m])}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={md.label}>{t('escalas.checklistCampoTitulo')}</Text>
                <TextInput style={md.input} value={form.titulo} onChangeText={v => setForm({ ...form, titulo: v })}
                  placeholderTextColor={C.textDim} autoFocus={!form.id} />
                <Text style={md.label}>{t('escalas.checklistCampoDetalhe')}</Text>
                <TextInput style={[md.input, { minHeight: 70, textAlignVertical: 'top' }]} multiline
                  value={form.detalhe} onChangeText={v => setForm({ ...form, detalhe: v })} />
                <Text style={md.label}>{t('escalas.checklistCampoHorario')}</Text>
                <TextInput style={md.input} value={form.horario} onChangeText={v => setForm({ ...form, horario: v })}
                  placeholder={t('escalas.checklistPlaceholderHorario')} placeholderTextColor={C.textDim} />
                <View style={md.formBotoes}>
                  <TouchableOpacity style={md.btnSec} onPress={() => setForm(null)}>
                    <Text style={md.btnSecTexto}>{t('common.cancelar')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[md.btnPri, { backgroundColor: cor }]} onPress={salvarItem} disabled={salvando}>
                    <Text style={md.btnPriTexto}>{salvando ? t('common.salvando') : t('common.salvar')}</Text>
                  </TouchableOpacity>
                </View>
                <View style={{ height: 20 }} />
              </ScrollView>
            ) : itens === null ? (
              <ActivityIndicator color={C.primary} style={{ marginVertical: 30 }} />
            ) : (
              <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>
                {!area?.pode_marcar && total > 0 && !editando && (
                  <View style={md.aviso}>
                    <Ionicons name="information-circle-outline" size={16} color={C.textMuted} />
                    <Text style={md.avisoTexto}>{t('escalas.checklistSoLeitura')}</Text>
                  </View>
                )}
                {total === 0 && (
                  <Text style={md.vazio}>
                    {area?.pode_editar ? t('escalas.checklistVazioAreaLider') : t('escalas.checklistVazioArea')}
                  </Text>
                )}
                {MOMENTOS.map(m => {
                  const doMomento = (itens ?? []).filter(i => i.momento === m).sort((a, b) => a.ordem - b.ordem);
                  if (doMomento.length === 0) return null;
                  return (
                    <View key={m} style={{ marginTop: 14 }}>
                      <Text style={[md.momento, { color: cor }]}>{t(ROTULO_MOMENTO[m])}</Text>
                      {doMomento.map((item, k) => (
                        <TouchableOpacity
                          key={item.id}
                          activeOpacity={area?.pode_marcar && !editando ? 0.6 : 1}
                          onPress={() => (editando
                            ? setForm({ id: item.id, momento: item.momento, titulo: item.titulo, detalhe: item.detalhe ?? '', horario: item.horario ?? '' })
                            : alternar(item))}
                          style={md.itemRow}
                        >
                          {editando ? (
                            <Ionicons name="create-outline" size={22} color={C.textMuted} />
                          ) : (
                            <Ionicons
                              name={item.marcado ? 'checkbox' : 'square-outline'}
                              size={24}
                              color={item.marcado ? C.ok : area?.pode_marcar ? C.textMuted : C.border}
                            />
                          )}
                          <View style={{ flex: 1, marginLeft: 10 }}>
                            <Text style={[md.itemTitulo, item.marcado && !editando && md.itemFeito]}>
                              {item.titulo}
                              {!!item.horario && <Text style={md.horario}>{`  ${item.horario}`}</Text>}
                            </Text>
                            {!!item.detalhe && <Text style={md.detalhe}>{item.detalhe}</Text>}
                            {item.marcado && !editando && (
                              <Text style={md.marcadoPor}>
                                {t('escalas.checklistMarcadoPor', {
                                  nome: nomeCurto(item.marcador_nome, item.marcador_sobrenome),
                                  hora: hora(item.marcado_em),
                                })}
                              </Text>
                            )}
                          </View>
                          {editando && (
                            <View style={md.acoes}>
                              <TouchableOpacity onPress={() => mover(item, -1)} disabled={k === 0} hitSlop={6}>
                                <Ionicons name="arrow-up" size={18} color={k === 0 ? C.border : C.textMuted} />
                              </TouchableOpacity>
                              <TouchableOpacity onPress={() => mover(item, 1)} disabled={k === doMomento.length - 1} hitSlop={6}>
                                <Ionicons name="arrow-down" size={18} color={k === doMomento.length - 1 ? C.border : C.textMuted} />
                              </TouchableOpacity>
                              <TouchableOpacity onPress={() => removerItem(item)} hitSlop={6}>
                                <Ionicons name="trash-outline" size={18} color={C.danger} />
                              </TouchableOpacity>
                            </View>
                          )}
                        </TouchableOpacity>
                      ))}
                    </View>
                  );
                })}
                {area?.pode_editar && (
                  <TouchableOpacity
                    style={[md.addBtn, { borderColor: cor }]}
                    onPress={() => setForm({ momento: 'antes', titulo: '', detalhe: '', horario: '' })}
                  >
                    <Ionicons name="add" size={18} color={cor} />
                    <Text style={[md.addTexto, { color: cor }]}>{t('escalas.checklistAdicionar')}</Text>
                  </TouchableOpacity>
                )}
                <View style={{ height: 24 }} />
              </ScrollView>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  emptyCard: { alignItems: 'center', gap: 8, padding: 30, backgroundColor: C.surface, borderRadius: 14, borderWidth: 1, borderColor: C.border, marginTop: 20 },
  emptyMsg: { fontSize: 13, color: C.textMuted, textAlign: 'center', lineHeight: 19 },
  dataBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.primary, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 8 },
  dataBannerText: { fontSize: 15, fontWeight: '800', color: '#fff', textTransform: 'capitalize', flex: 1 },
  intro: { fontSize: 12, color: C.textMuted, lineHeight: 17, marginBottom: 12 },
  areaGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  areaCard: { width: '48.5%', backgroundColor: C.surface, borderRadius: 12, borderWidth: 1, borderColor: C.border, borderTopWidth: 4, padding: 10, minHeight: 86 },
  areaCardHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  areaIcon: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  areaCardNome: { flex: 1, fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.3 },
  semItens: { fontSize: 12, color: C.textDim, fontStyle: 'italic' },
  progressoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 },
  progressoTexto: { fontSize: 14, fontWeight: '800', color: C.text },
  barra: { height: 6, borderRadius: 3, backgroundColor: C.surfaceAlt, overflow: 'hidden' },
  barraCheia: { height: 6, borderRadius: 3 },
});

const md = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, maxHeight: '92%', flexShrink: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingBottom: 12, borderBottomWidth: 2, marginBottom: 4 },
  title: { fontSize: 18, fontWeight: '800', textTransform: 'uppercase' },
  sub: { fontSize: 12, color: C.textMuted, marginTop: 2, textTransform: 'capitalize' },
  editarBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: C.primary, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 5 },
  editarTexto: { fontSize: 12, fontWeight: '700', color: C.primary },
  aviso: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.surfaceAlt, borderRadius: 10, padding: 10, marginTop: 10 },
  avisoTexto: { flex: 1, fontSize: 12, color: C.textMuted, lineHeight: 17 },
  vazio: { fontSize: 13, color: C.textMuted, textAlign: 'center', marginVertical: 24, lineHeight: 19 },
  momento: { fontSize: 11, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 4 },
  itemRow: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.border },
  itemTitulo: { fontSize: 15, fontWeight: '600', color: C.text, lineHeight: 21 },
  itemFeito: { color: C.textMuted, textDecorationLine: 'line-through' },
  horario: { fontSize: 12, fontWeight: '700', color: C.accent },
  detalhe: { fontSize: 13, color: C.textMuted, marginTop: 2, lineHeight: 18 },
  marcadoPor: { fontSize: 11, color: C.ok, marginTop: 3, fontWeight: '600' },
  acoes: { flexDirection: 'row', alignItems: 'center', gap: 12, marginLeft: 8, paddingTop: 2 },
  addBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1.5, borderStyle: 'dashed', borderRadius: 12, paddingVertical: 12, marginTop: 18 },
  addTexto: { fontSize: 14, fontWeight: '700' },
  formTitulo: { fontSize: 15, fontWeight: '800', color: C.text, marginTop: 12, marginBottom: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6 },
  chip: { borderWidth: 1, borderColor: C.border, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: C.surfaceAlt },
  chipTexto: { fontSize: 12, fontWeight: '700', color: C.textMuted },
  label: { fontSize: 11, color: C.textMuted, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase', marginTop: 12, marginBottom: 5 },
  input: { borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: C.text, backgroundColor: C.bg },
  formBotoes: { flexDirection: 'row', gap: 10, marginTop: 18 },
  btnSec: { flex: 1, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: C.border, alignItems: 'center' },
  btnSecTexto: { fontSize: 14, fontWeight: '700', color: C.textMuted },
  btnPri: { flex: 1, paddingVertical: 12, borderRadius: 12, alignItems: 'center' },
  btnPriTexto: { fontSize: 14, fontWeight: '800', color: '#fff' },
});
