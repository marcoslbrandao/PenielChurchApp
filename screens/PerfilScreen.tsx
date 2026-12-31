import React, { useState, useEffect, useMemo } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  Switch, Image, Alert, StatusBar, ActivityIndicator,
  Modal, TextInput, KeyboardAvoidingView, Platform, Linking, AppState,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { decode } from 'base64-arraybuffer';
import { useTranslation } from 'react-i18next';
import { useNavigation, useRoute } from '@react-navigation/native';
import Constants from 'expo-constants';
import { versaoDoBinario } from '../lib/recursosNativos';
import * as Updates from 'expo-updates';
import { supabase } from '../lib/supabase';
import { apagarLinha } from '../lib/db';
import { useAuth } from '../lib/useAuth';
import { useAcesso } from '../lib/acesso';
import { mascaraDataBR, dataBRparaISO, isoParaDataBR } from '../lib/datas';
import { IDIOMAS, trocarIdioma } from '../lib/i18n';
import { useTheme, ThemeMode } from '../lib/theme';
import { pushEstaAtivo, definirPush, removerTokenDesteAparelho, ativarNotificacoesComAjuda } from '../lib/useNotifications';
import RegrasDoChat from '../components/RegrasDoChat';
import BloqueadosModal from '../components/BloqueadosModal';
import { lerLimpeza, salvarLimpeza, type Limpeza } from '../lib/limpezaDosChats';
import { LeitorModal, versaoPadraoDoIdioma } from './BibleScreen';
import { livrosAT, livrosNT, type Livro } from '../lib/bibliaLivros';
import { segmentarReferencias } from '../lib/referenciasBiblicas';
import { tituloDoPlano } from '../components/PlanosLeitura';

// Versão real do app.json (não mais um texto fixo desatualizado), + info de
// qual atualização OTA (EAS Update) está rodando agora — útil pra confirmar
// se uma atualização remota já chegou nesse aparelho ou não.
// Versão do app instalado da loja — ver `versaoDoBinario()`. A do OTA
// (`Constants.expoConfig.version`) mostrava 1.4.1 em quem ainda tinha a 1.4.0.
const APP_VERSION = versaoDoBinario() ?? Constants.expoConfig?.version ?? '—';
function infoAtualizacaoOTA(): string {
  if (Updates.isEmbeddedLaunch || !Updates.createdAt) {
    return 'Sem atualização remota aplicada (versão instalada da loja)';
  }
  const data = new Date(Updates.createdAt);
  const dataFormatada = data.toLocaleDateString('pt-BR');
  const horaFormatada = data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `Atualizado remotamente em ${dataFormatada} às ${horaFormatada}`;
}

interface MenuItem {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress?: () => void;
  rightElement?: React.ReactNode;
  color?: string;
}
interface MenuSection { title: string; items: MenuItem[]; }

// Paleta calculada a partir do tema global (claro/escuro/sistema) — os
// mesmos nomes de campo de sempre, só que agora com uma variante escura.
function paleta(isDark: boolean) {
  return isDark ? {
    primary: '#1C1916', primaryLight: '#3B2E7A',
    // `primary` é cor de FUNDO (cabeçalho, botão cheio). Usada como cor de
    // ícone ou número sobre `surface` (#1F1C19) no tema escuro ela dá 1,14:1
    // de contraste — o ícone some. `icone` é a versão legível para desenhar
    // por cima da superfície: 7,4:1, passa em AA e AAA.
    icone: '#B9A9FF',
    accent: '#F5C842', accentLight: '#FFD873',
    bg: '#141210', surface: '#1F1C19', surfaceAlt: '#2A2622',
    text: '#F3EEE6', textMuted: '#B5ACA0', textDim: '#7F776C',
    border: '#34302B', danger: '#FF6B6B', success: '#4ADE80',
  } : {
    primary: '#1A1740', primaryLight: '#2D2870',
    icone: '#1A1740', // no claro é o próprio primary: 13,9:1 sobre o branco

    accent: '#C8960A', accentLight: '#F5C842',
    bg: '#F7F4EE', surface: '#FFFFFF', surfaceAlt: '#F0EDE8',
    text: '#1A1A2E', textMuted: '#6E6A63', textDim: '#A19B92',
    border: '#E5E0D8', danger: '#C0392B', success: '#27AE60',
  };
}
type Paleta = ReturnType<typeof paleta>;

// ─── Edit Profile Modal ───────────────────────────────────────────────────────
function EditProfileModal({ visible, profile, userId, onClose, onSaved, mostrarAniversario }: {
  visible: boolean; profile: any; userId: string | undefined;
  onClose: () => void; onSaved: () => void;
  /** Visitante: pede a data de aniversário (o membro já tem em Meu Cadastro). */
  mostrarAniversario?: boolean;
}) {
  const { t } = useTranslation();
  const { isDark } = useTheme();
  const C = useMemo(() => paleta(isDark), [isDark]);
  const em = useMemo(() => buildEm(C), [C]);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [aniversario, setAniversario] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setFullName(profile?.full_name ?? '');
    setPhone(profile?.phone ?? '');
    setAniversario(isoParaDataBR(profile?.data_nascimento));
  }, [profile, visible]);

  // Quem tem ficha de membro: o nome vem do Meu Cadastro (18/10/2026). O
  // banco mantém a conta igual à ficha, então aqui o campo fica só de leitura.
  const [nomeDaFicha, setNomeDaFicha] = useState(false);
  useEffect(() => {
    if (!visible || !userId) return;
    supabase.from('members').select('id').eq('profile_id', userId).is('responsavel_id', null).limit(1)
      .then(({ data }) => setNomeDaFicha((data ?? []).length > 0));
  }, [visible, userId]);

  const handleSave = async () => {
    if (!fullName.trim()) { Alert.alert(t('common.atencao'), t('perfil.nomeObrigatorio')); return; }
    const mudancas: Record<string, any> = { full_name: fullName.trim(), phone: phone.trim(), updated_at: new Date().toISOString() };
    if (mostrarAniversario) {
      // Vazio = apagar. Preenchido tem de ser uma data real em DD/MM/AAAA.
      if (aniversario.trim()) {
        const iso = dataBRparaISO(aniversario);
        if (!iso || iso > new Date().toISOString().slice(0, 10)) {
          Alert.alert(t('common.atencao'), t('perfil.dataAniversarioInvalida'));
          return;
        }
        mudancas.data_nascimento = iso;
      } else {
        mudancas.data_nascimento = null;
      }
    }
    setSaving(true);
    const { error } = await supabase.from('profiles')
      .update(mudancas)
      .eq('id', userId);
    setSaving(false);
    if (error) { Alert.alert(t('biblia.erroAoSalvar'), error.message); return; }
    onSaved(); onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={em.overlay}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ width: '100%', maxHeight: '92%' }}>
          <View style={[em.sheet, { maxHeight: '100%' }]}>
            <View style={em.header}>
              <Text style={em.title}>{t('perfil.editarPerfil')}</Text>
              <TouchableOpacity onPress={onClose}>
                <Ionicons name="close" size={22} color={C.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" showsVerticalScrollIndicator={false}>
            <View style={em.field}>
              <Text style={em.label}>{t('auth.nomeCompleto')}</Text>
              <TextInput style={[em.input, nomeDaFicha && { opacity: 0.6 }]} value={fullName} onChangeText={setFullName}
                editable={!nomeDaFicha}
                placeholder={t('auth.seuNome')} placeholderTextColor={C.textDim} autoCapitalize="words" />
              {nomeDaFicha && (
                <Text style={{ fontSize: 12, color: C.textMuted, marginTop: 6, lineHeight: 17 }}>{t('perfil.nomeVemDaFicha')}</Text>
              )}
            </View>
            <View style={em.field}>
              <Text style={em.label}>{t('perfil.telefoneWhatsapp')}</Text>
              <TextInput style={em.input} value={phone} onChangeText={setPhone}
                placeholder={t('perfil.telefoneExemplo')} placeholderTextColor={C.textDim} keyboardType="phone-pad" />
            </View>
            {mostrarAniversario && (
              <View style={em.field}>
                <Text style={em.label}>{t('perfil.dataAniversario')}</Text>
                <TextInput style={em.input} value={aniversario} onChangeText={v => setAniversario(mascaraDataBR(v))}
                  placeholder="DD/MM/AAAA" placeholderTextColor={C.textDim} keyboardType="number-pad" maxLength={10} />
                <Text style={{ fontSize: 11, color: C.textDim, marginTop: 6 }}>{t('perfil.dataAniversarioDica')}</Text>
              </View>
            )}
            <TouchableOpacity style={[em.saveBtn, saving && { opacity: 0.7 }]} onPress={handleSave} disabled={saving}>
              {saving ? <ActivityIndicator color="#fff" /> : <Text style={em.saveBtnText}>{t('perfil.salvarAlteracoes')}</Text>}
            </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

function buildEm(C: Paleta) { return StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { flexShrink: 1, backgroundColor: C.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 36 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 },
  title: { fontSize: 18, fontWeight: '800', color: C.text },
  field: { marginBottom: 16 },
  label: { fontSize: 11, color: C.textMuted, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase', marginBottom: 8 },
  input: { backgroundColor: C.surfaceAlt, borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingHorizontal: 14, height: 46, fontSize: 15, color: C.text },
  saveBtn: { backgroundColor: C.primary, borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 8 },
  saveBtnText: { fontSize: 16, fontWeight: '700', color: '#fff' },
}); }

// ─── List modal styles (compartilhado entre os modais abaixo) ────────────────
function buildLm(C: Paleta) { return StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { flexShrink: 1, backgroundColor: C.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '82%' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  title: { fontSize: 18, fontWeight: '800', color: C.text },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 10 },
  emptyText: { fontSize: 13, color: C.textMuted, textAlign: 'center', lineHeight: 19 },
  item: { backgroundColor: C.surfaceAlt, borderRadius: 12, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: C.border },
  itemTopRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  itemText: { fontSize: 13, color: C.text, lineHeight: 19, fontStyle: 'italic', flex: 1, marginRight: 8 },
  itemRef: { fontSize: 12, fontWeight: '700', color: C.accent, marginTop: 6 },
  itemMeta: { fontSize: 11, color: C.textMuted, marginTop: 4 },
  deleteBtn: { padding: 4 },
  addBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: C.primary, borderRadius: 12, paddingVertical: 14, marginBottom: 14 },
  addBtnText: { fontSize: 15, fontWeight: '700', color: '#fff' },
  statusBadge: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, marginTop: 8 },
  statusBadgeText: { fontSize: 10, fontWeight: '700' },
  input: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, fontSize: 15, color: C.text, marginBottom: 12 },
  textarea: { height: 100, textAlignVertical: 'top' },
  totalCard: { backgroundColor: C.primary, borderRadius: 14, padding: 16, alignItems: 'center', marginBottom: 16 },
  totalLabel: { fontSize: 11, color: 'rgba(255,255,255,0.6)', fontWeight: '600', textTransform: 'uppercase', letterSpacing: 1 },
  totalValue: { fontSize: 28, fontWeight: '800', color: C.accentLight, marginTop: 4 },
}); }

// ─── Versículos Salvos ────────────────────────────────────────────────────────
function SavedVersesModal({ visible, userId, onClose }: {
  visible: boolean; userId: string | undefined; onClose: () => void;
}) {
  // 07/12/2026: "Meus versiculos" junta os salvos do versiculo do dia e as
  // marcacoes coloridas/notas da Biblia. Tocar abre o capitulo.
  const { t, i18n } = useTranslation();
  const { isDark } = useTheme();
  const C = useMemo(() => paleta(isDark), [isDark]);
  const lm = useMemo(() => buildLm(C), [C]);
  const [salvos, setSalvos] = useState<any[]>([]);
  const [marcas, setMarcas] = useState<GrupoMarcacao[]>([]);
  const [loading, setLoading] = useState(false);
  const [aberto, setAberto] = useState<{ livro: Livro; cap: number; versos: number[] } | null>(null);
  const lang = (i18n.language.slice(0, 2) as 'pt' | 'en' | 'es' | 'fr');

  const fetchItems = () => {
    if (!userId) return;
    setLoading(true);
    Promise.all([
      supabase.from('saved_verses').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
      supabase.from('biblia_marcacoes').select('livro, capitulo, versiculo, cor, nota, atualizado_em').eq('user_id', userId)
        .order('atualizado_em', { ascending: false }),
    ]).then(([sv, mc]) => {
      setSalvos(sv.data ?? []);
      setMarcas(agruparMarcacoes(mc.data ?? []));
      setLoading(false);
    });
  };

  useEffect(() => { if (visible) fetchItems(); }, [visible, userId]);

  const handleDelete = (id: string) => {
    Alert.alert(t('common.remover'), t('perfil.removerVersiculoConfirm'), [
      { text: t('common.cancelar'), style: 'cancel' },
      { text: t('common.remover'), style: 'destructive', onPress: async () => {
        await apagarLinha('saved_verses', id);
        fetchItems();
      }},
    ]);
  };

  const apagarMarcacao = (g: GrupoMarcacao) => {
    Alert.alert(t('common.remover'), t('perfil.removerMarcacaoConfirm'), [
      { text: t('common.cancelar'), style: 'cancel' },
      { text: t('common.remover'), style: 'destructive', onPress: async () => {
        await supabase.from('biblia_marcacoes').delete().eq('user_id', userId!)
          .eq('livro', g.livro).eq('capitulo', g.capitulo).in('versiculo', g.versos);
        fetchItems();
      }},
    ]);
  };

  // "Joao 3:16" do versiculo salvo -> livro e capitulo para abrir.
  const abrirSalvo = (referencia: string) => {
    const ref = segmentarReferencias(referencia).find(p => p.ref)?.ref;
    const livro = ref ? [...livrosAT, ...livrosNT][ref.livro] : undefined;
    if (ref && livro) setAberto({ livro, cap: ref.capitulo, versos: ref.versos });
  };
  const abrirMarca = (g: GrupoMarcacao) => {
    const livro = [...livrosAT, ...livrosNT].find(l => l.slug === g.livro);
    if (livro) setAberto({ livro, cap: g.capitulo, versos: g.versos });
  };
  const rotuloMarca = (g: GrupoMarcacao) => {
    const livro = [...livrosAT, ...livrosNT].find(l => l.slug === g.livro);
    const nome = livro ? livro[lang] ?? livro.pt : g.livro;
    const v1 = g.versos[0]; const v2 = g.versos[g.versos.length - 1];
    return `${nome} ${g.capitulo}:${v1}${v2 !== v1 ? `–${v2}` : ''}`;
  };

  const vazio = !loading && salvos.length === 0 && marcas.length === 0;
  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={lm.overlay}>
        <View style={lm.sheet}>
          <View style={lm.header}>
            <Text style={lm.title}>{t('perfil.meusVersiculos')}</Text>
            <TouchableOpacity onPress={onClose}><Ionicons name="close" size={22} color={C.textMuted} /></TouchableOpacity>
          </View>
          <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>
            {loading ? (
              <ActivityIndicator color={C.primary} style={{ marginVertical: 30 }} />
            ) : vazio ? (
              <View style={lm.empty}>
                <Ionicons name="bookmark-outline" size={40} color={C.textDim} />
                <Text style={lm.emptyText}>{t('perfil.nenhumVersiculoSalvo')}</Text>
              </View>
            ) : (
              <>
                {marcas.length > 0 && <Text style={{ fontSize: 11, fontWeight: '700', color: C.textMuted, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 8 }}>{t('perfil.marcacoesENotas')}</Text>}
                {marcas.map(g => (
                  <TouchableOpacity key={`${g.livro}-${g.capitulo}-${g.versos[0]}`} style={lm.item} onPress={() => abrirMarca(g)}>
                    <View style={lm.itemTopRow}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                        {!!g.cor && <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: COR_MARCA[g.cor] ?? '#F5C842' }} />}
                        <Text style={[lm.itemText, { fontStyle: 'normal', fontWeight: '700' }]}>{rotuloMarca(g)}</Text>
                      </View>
                      <TouchableOpacity style={lm.deleteBtn} onPress={() => apagarMarcacao(g)}>
                        <Ionicons name="trash-outline" size={16} color={C.danger} />
                      </TouchableOpacity>
                    </View>
                    {!!g.nota && <Text style={[lm.itemRef, { fontStyle: 'italic' }]} numberOfLines={3}>📝 {g.nota}</Text>}
                  </TouchableOpacity>
                ))}
                {salvos.length > 0 && <Text style={{ fontSize: 11, fontWeight: '700', color: C.textMuted, textTransform: 'uppercase', letterSpacing: 0.8, marginTop: marcas.length ? 14 : 0, marginBottom: 8 }}>{t('perfil.versiculosSalvos')}</Text>}
                {salvos.map(v => (
                  <TouchableOpacity key={v.id} style={lm.item} onPress={() => abrirSalvo(v.referencia)}>
                    <View style={lm.itemTopRow}>
                      <Text style={lm.itemText}>"{v.texto}"</Text>
                      <TouchableOpacity style={lm.deleteBtn} onPress={() => handleDelete(v.id)}>
                        <Ionicons name="trash-outline" size={16} color={C.danger} />
                      </TouchableOpacity>
                    </View>
                    <Text style={lm.itemRef}>{v.referencia} · {v.versao}</Text>
                  </TouchableOpacity>
                ))}
              </>
            )}
            <View style={{ height: 10 }} />
          </ScrollView>
        </View>
      </View>
      <LeitorModal
        livro={aberto?.livro ?? null}
        versao={versaoPadraoDoIdioma(i18n.language)}
        capInicial={aberto?.cap}
        destaque={aberto?.versos.length ? aberto.versos : undefined}
        onClose={() => { setAberto(null); fetchItems(); }}
      />
    </Modal>
  );
}

// Marcacoes de versiculos seguidos, com a mesma cor e sem nota, viram um item so.
type GrupoMarcacao = { livro: string; capitulo: number; versos: number[]; cor: string | null; nota: string | null };
const COR_MARCA: Record<string, string> = { amarelo: '#F5C842', verde: '#4CC38A', azul: '#5AA9F0', rosa: '#F06BA8' };
function agruparMarcacoes(linhas: any[]): GrupoMarcacao[] {
  const ordenadas = [...linhas].sort((a, b) =>
    a.livro === b.livro ? (a.capitulo === b.capitulo ? a.versiculo - b.versiculo : a.capitulo - b.capitulo) : 0);
  const grupos: (GrupoMarcacao & { recente: string })[] = [];
  ordenadas.forEach(m => {
    const g = grupos[grupos.length - 1];
    const ultimo = g?.versos[g.versos.length - 1];
    if (g && !m.nota && !g.nota && g.livro === m.livro && g.capitulo === m.capitulo && g.cor === m.cor && ultimo === m.versiculo - 1) {
      g.versos.push(m.versiculo);
      if (m.atualizado_em > g.recente) g.recente = m.atualizado_em;
    } else {
      grupos.push({ livro: m.livro, capitulo: m.capitulo, versos: [m.versiculo], cor: m.cor, nota: m.nota, recente: m.atualizado_em });
    }
  });
  return grupos.sort((a, b) => (a.recente < b.recente ? 1 : -1));
}

// ─── Notas de versiculos (07/12/2026) ────────────────────────────────────────
const CORES_FILTRO: { id: string | null; hex?: string }[] = [
  { id: null }, { id: 'amarelo', hex: '#F5C842' }, { id: 'verde', hex: '#4CC38A' }, { id: 'azul', hex: '#5AA9F0' }, { id: 'rosa', hex: '#F06BA8' },
];
function NotasModal({ visible, userId, onClose, onMudou }: {
  visible: boolean; userId: string | undefined; onClose: () => void; onMudou: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { isDark } = useTheme();
  const C = useMemo(() => paleta(isDark), [isDark]);
  const lm = useMemo(() => buildLm(C), [C]);
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [filtro, setFiltro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<{ livro: Livro; cap: number; verso: number } | null>(null);
  const lang = (i18n.language.slice(0, 2) as 'pt' | 'en' | 'es' | 'fr');
  const todos = useMemo(() => [...livrosAT, ...livrosNT], []);

  const carregar = () => {
    if (!userId) return;
    setLoading(true);
    supabase.from('biblia_marcacoes').select('livro, capitulo, versiculo, cor, nota, atualizado_em')
      .eq('user_id', userId).not('nota', 'is', null).order('atualizado_em', { ascending: false })
      .then(({ data }) => { setItems(data ?? []); setLoading(false); });
  };
  useEffect(() => { if (visible) carregar(); }, [visible, userId]);

  const rotulo = (m: any) => {
    const l = todos.find(x => x.slug === m.livro);
    return `${l ? l[lang] ?? l.pt : m.livro} ${m.capitulo}:${m.versiculo}`;
  };
  const apagar = (m: any) => Alert.alert(t('perfil.apagarNotaTitulo'), t('perfil.apagarNotaMsg'), [
    { text: t('common.cancelar'), style: 'cancel' },
    { text: t('common.remover'), style: 'destructive', onPress: async () => {
      const q = supabase.from('biblia_marcacoes');
      const filtroLinha = (x: any) => x.eq('user_id', userId!).eq('livro', m.livro).eq('capitulo', m.capitulo).eq('versiculo', m.versiculo);
      // Com cor, fica a marcacao e sai so a nota; sem cor, a linha inteira sai.
      if (m.cor) await filtroLinha(q.update({ nota: null, atualizado_em: new Date().toISOString() }));
      else await filtroLinha(q.delete());
      carregar(); onMudou();
    } },
  ]);

  const lista = items.filter(m => filtro === null || m.cor === filtro);
  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={lm.overlay}>
        <View style={lm.sheet}>
          <View style={lm.header}>
            <Text style={lm.title}>{t('perfil.minhasNotas')}</Text>
            <TouchableOpacity onPress={onClose}><Ionicons name="close" size={22} color={C.textMuted} /></TouchableOpacity>
          </View>
          <View style={{ flexDirection: 'row', gap: 10, marginBottom: 14, alignItems: 'center' }}>
            {CORES_FILTRO.map(c => {
              const on = filtro === c.id;
              return c.hex ? (
                <TouchableOpacity key={c.id} onPress={() => setFiltro(c.id)} hitSlop={6}
                  style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: c.hex, borderWidth: on ? 3 : 0, borderColor: C.text }} />
              ) : (
                <TouchableOpacity key="todas" onPress={() => setFiltro(null)}
                  style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, backgroundColor: on ? C.primary : C.surfaceAlt }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: on ? '#fff' : C.text }}>{t('perfil.todas')}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>
            {loading ? (
              <ActivityIndicator color={C.primary} style={{ marginVertical: 30 }} />
            ) : lista.length === 0 ? (
              <View style={lm.empty}>
                <Ionicons name="document-text-outline" size={40} color={C.textDim} />
                <Text style={lm.emptyText}>{t('perfil.nenhumaNota')}</Text>
              </View>
            ) : lista.map(m => (
              <TouchableOpacity key={`${m.livro}-${m.capitulo}-${m.versiculo}`} style={lm.item}
                onPress={() => { const l = todos.find(x => x.slug === m.livro); if (l) setAberto({ livro: l, cap: m.capitulo, verso: m.versiculo }); }}>
                <View style={lm.itemTopRow}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                    {!!m.cor && <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: CORES_FILTRO.find(c => c.id === m.cor)?.hex }} />}
                    <Text style={[lm.itemText, { fontStyle: 'normal', fontWeight: '700' }]}>{rotulo(m)}</Text>
                  </View>
                  <TouchableOpacity style={lm.deleteBtn} onPress={() => apagar(m)}>
                    <Ionicons name="trash-outline" size={16} color={C.danger} />
                  </TouchableOpacity>
                </View>
                <Text style={[lm.itemText, { marginTop: 6 }]}>{m.nota}</Text>
              </TouchableOpacity>
            ))}
            <View style={{ height: 10 }} />
          </ScrollView>
        </View>
      </View>
      <LeitorModal
        livro={aberto?.livro ?? null}
        versao={versaoPadraoDoIdioma(i18n.language)}
        capInicial={aberto?.cap}
        destaque={aberto ? [aberto.verso] : undefined}
        onClose={() => { setAberto(null); carregar(); onMudou(); }}
      />
    </Modal>
  );
}

// ─── Planos concluidos (07/12/2026) ──────────────────────────────────────────
function PlanosConcluidosModal({ visible, userId, onClose, onMudou }: {
  visible: boolean; userId: string | undefined; onClose: () => void; onMudou: () => void;
}) {
  const { t } = useTranslation();
  const { isDark } = useTheme();
  const C = useMemo(() => paleta(isDark), [isDark]);
  const lm = useMemo(() => buildLm(C), [C]);
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const carregar = () => {
    if (!userId) return;
    setLoading(true);
    supabase.from('planos_concluidos').select('*').eq('user_id', userId).order('concluido_em', { ascending: false })
      .then(({ data }) => { setItems(data ?? []); setLoading(false); });
  };
  useEffect(() => { if (visible) carregar(); }, [visible, userId]);

  const apagar = async (id: string) => {
    await supabase.from('planos_concluidos').delete().eq('id', id);
    setItems(prev => prev.filter(x => x.id !== id)); onMudou();
  };
  const zerar = () => Alert.alert(t('perfil.zerarPlanosTitulo'), t('perfil.zerarPlanosMsg'), [
    { text: t('common.cancelar'), style: 'cancel' },
    { text: t('perfil.zerar'), style: 'destructive', onPress: async () => {
      await supabase.from('planos_concluidos').delete().eq('user_id', userId!); setItems([]); onMudou();
    } },
  ]);
  const data = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={lm.overlay}>
        <View style={lm.sheet}>
          <View style={lm.header}>
            <Text style={lm.title}>{t('perfil.planosConcluidos')}</Text>
            <TouchableOpacity onPress={onClose}><Ionicons name="close" size={22} color={C.textMuted} /></TouchableOpacity>
          </View>
          <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>
            {loading ? (
              <ActivityIndicator color={C.primary} style={{ marginVertical: 30 }} />
            ) : items.length === 0 ? (
              <View style={lm.empty}>
                <Ionicons name="trophy-outline" size={40} color={C.textDim} />
                <Text style={lm.emptyText}>{t('perfil.nenhumPlanoConcluido')}</Text>
              </View>
            ) : items.map((p, i) => (
              <View key={p.id}>
              {(i === 0 || new Date(items[i - 1].concluido_em).getFullYear() !== new Date(p.concluido_em).getFullYear()) && (
                <Text style={{ fontSize: 11, fontWeight: '700', color: C.textMuted, letterSpacing: 0.8, marginTop: i ? 12 : 0, marginBottom: 6 }}>
                  {new Date(p.concluido_em).getFullYear()}
                </Text>
              )}
              <View style={[lm.item, { flexDirection: 'row', alignItems: 'center' }]}>
                <Text style={{ fontSize: 20, marginRight: 10 }}>🏆</Text>
                <View style={{ flex: 1 }}>
                  <Text style={[lm.itemText, { fontStyle: 'normal', fontWeight: '700' }]}>{tituloDoPlano(t, { id: p.plano_id, titulo: p.titulo })}</Text>
                  <Text style={lm.itemMeta}>{t('planos.nDias', { count: p.dias })} · {data(p.concluido_em)}</Text>
                </View>
                <TouchableOpacity style={lm.deleteBtn} onPress={() => apagar(p.id)} hitSlop={8}>
                  <Ionicons name="trash-outline" size={16} color={C.danger} />
                </TouchableOpacity>
              </View>
              </View>
            ))}
            {!loading && items.length > 0 && (
              <TouchableOpacity onPress={zerar} style={{ alignSelf: 'center', paddingVertical: 14 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: C.danger, textDecorationLine: 'underline' }}>{t('perfil.zerar')}</Text>
              </TouchableOpacity>
            )}
            <View style={{ height: 10 }} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

// ─── Histórico de Estudos ─────────────────────────────────────────────────────
function ReadingHistoryModal({ visible, userId, onClose, onMudou, anoInicial }: {
  visible: boolean; userId: string | undefined; onClose: () => void; onMudou: () => void;
  /** Ano aberto ao entrar (ex.: vindo da retrospectiva de 1o de janeiro). */
  anoInicial?: number;
}) {
  const { t } = useTranslation();
  const { isDark } = useTheme();
  const C = useMemo(() => paleta(isDark), [isDark]);
  const lm = useMemo(() => buildLm(C), [C]);
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!visible || !userId) return;
    setLoading(true);
    // 07/12/2026: cada capitulo uma vez por dia, ate 500 (antes: 100 linhas cruas, com repeticao).
    const alvo = anoInicial ?? new Date().getFullYear();
    setAno(alvo);
    supabase.rpc('meus_anos_biblia').then(({ data }) => setAnos(Array.isArray(data) ? data : []));
    carregar(alvo);
  }, [visible, userId, anoInicial]);

  // Cada ano tem o seu historico (07/12/2026): o numero do Perfil recomeca em
  // janeiro, mas os anos anteriores continuam aqui.
  const [ano, setAno] = useState(new Date().getFullYear());
  const [anos, setAnos] = useState<{ ano: number; capitulos: number; planos: number }[]>([]);
  function carregar(a: number = ano) {
    setLoading(true);
    supabase.rpc('meu_historico_leitura', { p_limite: 3000, p_ano: a })
      .then(({ data }) => { setItems(Array.isArray(data) ? data : []); setLoading(false); });
  }
  const trocarAno = (a: number) => { setAno(a); carregar(a); };
  const resumoAno = anos.find(x => x.ano === ano);
  const apagar = async (r: any) => {
    await supabase.rpc('meu_historico_apagar', { p_dia: r.dia, p_livro: r.livro, p_capitulo: r.capitulo });
    setItems(prev => prev.filter(x => !(x.dia === r.dia && x.livro === r.livro && x.capitulo === r.capitulo)));
    supabase.rpc('meus_anos_biblia').then(({ data }) => setAnos(Array.isArray(data) ? data : []));
    onMudou();
  };
  const zerar = () => Alert.alert(t('perfil.zerarHistoricoTitulo'), t('perfil.zerarHistoricoMsg'), [
    { text: t('common.cancelar'), style: 'cancel' },
    { text: t('perfil.zerar'), style: 'destructive', onPress: async () => {
      await supabase.rpc('meu_historico_zerar'); setItems([]); setAnos([]); onMudou();
    } },
  ]);

  // `dia` vem como AAAA-MM-DD (data de Londres): monta a data sem fuso para nao voltar um dia.
  const formatarData = (dia: string) => {
    const [a, m, d] = dia.split('-').map(Number);
    return new Date(a, m - 1, d).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={lm.overlay}>
        <View style={lm.sheet}>
          <View style={lm.header}>
            <Text style={lm.title}>{t('perfil.historicoDeEstudos')}</Text>
            <TouchableOpacity onPress={onClose}><Ionicons name="close" size={22} color={C.textMuted} /></TouchableOpacity>
          </View>
          {anos.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginBottom: 12 }} contentContainerStyle={{ gap: 8 }}>
              {anos.map(a => (
                <TouchableOpacity key={a.ano} onPress={() => trocarAno(a.ano)}
                  style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 14, backgroundColor: a.ano === ano ? C.primary : C.surfaceAlt }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: a.ano === ano ? '#fff' : C.text }}>{a.ano}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
          {!!resumoAno && (
            <View style={{ backgroundColor: C.surfaceAlt, borderRadius: 12, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: C.border }}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: C.text }}>
                {t('perfil.resumoAno', { ano, capitulos: resumoAno.capitulos, planos: resumoAno.planos })}
              </Text>
            </View>
          )}
          <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>
            {loading ? (
              <ActivityIndicator color={C.primary} style={{ marginVertical: 30 }} />
            ) : items.length === 0 ? (
              <View style={lm.empty}>
                <Ionicons name="book-outline" size={40} color={C.textDim} />
                <Text style={lm.emptyText}>{t('perfil.nenhumaLeituraAinda')}</Text>
              </View>
            ) : (
              items.map((r, i) => (
                <View key={`${r.dia}-${r.livro}-${r.capitulo}`}>
                  {(i === 0 || items[i - 1].dia !== r.dia) && (
                    <Text style={{ fontSize: 11, fontWeight: '700', color: C.textMuted, textTransform: 'uppercase', letterSpacing: 0.8, marginTop: i ? 12 : 0, marginBottom: 6 }}>
                      {formatarData(r.dia)}
                    </Text>
                  )}
                  <View style={[lm.item, { flexDirection: 'row', alignItems: 'center' }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={[lm.itemText, { fontStyle: 'normal', fontWeight: '700' }]}>{r.livro} {r.capitulo}</Text>
                      <Text style={lm.itemMeta}>{r.versao}</Text>
                    </View>
                    <TouchableOpacity style={lm.deleteBtn} onPress={() => apagar(r)} hitSlop={8}>
                      <Ionicons name="trash-outline" size={16} color={C.danger} />
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}
            {!loading && items.length > 0 && (
              <TouchableOpacity onPress={zerar} style={{ alignSelf: 'center', paddingVertical: 14 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: C.danger, textDecorationLine: 'underline' }}>{t('perfil.zerarHistorico')}</Text>
              </TouchableOpacity>
            )}
            <View style={{ height: 10 }} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

// ─── Pedidos de Oração ────────────────────────────────────────────────────────
function PrayerRequestsModal({ visible, userId, onClose }: {
  visible: boolean; userId: string | undefined; onClose: () => void;
}) {
  const { t } = useTranslation();
  const { isDark } = useTheme();
  const C = useMemo(() => paleta(isDark), [isDark]);
  const lm = useMemo(() => buildLm(C), [C]);
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [titulo, setTitulo] = useState('');
  const [descricao, setDescricao] = useState('');
  const [saving, setSaving] = useState(false);

  const fetchItems = () => {
    if (!userId) return;
    setLoading(true);
    supabase.from('prayer_requests').select('*').eq('user_id', userId).order('created_at', { ascending: false })
      .then(({ data }) => { setItems(data ?? []); setLoading(false); });
  };

  useEffect(() => { if (visible) { fetchItems(); setShowForm(false); } }, [visible, userId]);

  const handleSubmit = async () => {
    if (!titulo.trim() || !descricao.trim()) { Alert.alert(t('common.atencao'), t('perfil.preenchaTituloPedido')); return; }
    setSaving(true);
    const { error } = await supabase.from('prayer_requests').insert({
      user_id: userId, titulo: titulo.trim(), descricao: descricao.trim(),
    });
    setSaving(false);
    if (error) { Alert.alert(t('common.erro'), error.message); return; }
    setTitulo(''); setDescricao(''); setShowForm(false);
    fetchItems();
  };

  const statusInfo = (status: string) =>
    status === 'respondido' ? { bg: '#E8F5E9', text: C.success, label: t('perfil.statusRespondido') } :
    status === 'em_oracao'  ? { bg: '#FFF6DC', text: '#B8860B', label: t('perfil.statusEmOracao') } :
                               { bg: '#EEF4FF', text: C.primary, label: t('perfil.statusAberto') };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={lm.overlay}>
        {/* O KeyboardAvoidingView envolve a FOLHA inteira (antes envolvia só o
            formulário, por dentro da folha, e não empurrava nada: o teclado
            cobria o texto). O formulário rola, então dá para arrastar e ver
            o que se está escrevendo. */}
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ width: '100%', maxHeight: '92%' }}>
        <View style={[lm.sheet, { maxHeight: '100%' }]}>
          <View style={lm.header}>
            <Text style={lm.title}>{t('perfil.pedidosDeOracao')}</Text>
            <TouchableOpacity onPress={onClose}><Ionicons name="close" size={22} color={C.textMuted} /></TouchableOpacity>
          </View>

          {showForm ? (
            <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" showsVerticalScrollIndicator={false}>
              <Text style={lm.emptyText}>{t('perfil.pedidoPrivadoAviso')}</Text>
              <View style={{ height: 12 }} />
              <TextInput style={lm.input} placeholder={t('perfil.tituloPlaceholderOracao')} placeholderTextColor={C.textDim}
                value={titulo} onChangeText={setTitulo} />
              <TextInput style={[lm.input, lm.textarea]} placeholder={t('perfil.descricaoPlaceholderOracao')} placeholderTextColor={C.textDim}
                value={descricao} onChangeText={setDescricao} multiline />
              <TouchableOpacity style={[lm.addBtn, saving && { opacity: 0.7 }]} onPress={handleSubmit} disabled={saving}>
                {saving ? <ActivityIndicator color="#fff" /> : <Text style={lm.addBtnText}>{t('perfil.enviarPedido')}</Text>}
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setShowForm(false)} style={{ alignItems: 'center', marginTop: -4, marginBottom: 8 }}>
                <Text style={{ color: C.textMuted, fontSize: 13 }}>{t('common.cancelar')}</Text>
              </TouchableOpacity>
            </ScrollView>
          ) : (
            <>
              <TouchableOpacity style={lm.addBtn} onPress={() => setShowForm(true)}>
                <Ionicons name="add" size={18} color="#fff" />
                <Text style={lm.addBtnText}>{t('perfil.novoPedido')}</Text>
              </TouchableOpacity>
              <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>
                {loading ? (
                  <ActivityIndicator color={C.primary} style={{ marginVertical: 30 }} />
                ) : items.length === 0 ? (
                  <View style={lm.empty}>
                    <Ionicons name="heart-outline" size={40} color={C.textDim} />
                    <Text style={lm.emptyText}>{t('perfil.nenhumPedidoOracao')}</Text>
                  </View>
                ) : (
                  items.map(p => {
                    const si = statusInfo(p.status);
                    return (
                      <View key={p.id} style={lm.item}>
                        <Text style={[lm.itemText, { fontStyle: 'normal', fontWeight: '700' }]}>{p.titulo}</Text>
                        <Text style={[lm.itemText, { marginTop: 4, fontStyle: 'normal' }]}>{p.descricao}</Text>
                        <View style={[lm.statusBadge, { backgroundColor: si.bg }]}>
                          <Text style={[lm.statusBadgeText, { color: si.text }]}>{si.label}</Text>
                        </View>
                      </View>
                    );
                  })
                )}
                <View style={{ height: 10 }} />
              </ScrollView>
            </>
          )}
        </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

// ─── Language Picker Modal ──────────────────────────────────────────────────
function LanguagePickerModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const { isDark } = useTheme();
  const C = useMemo(() => paleta(isDark), [isDark]);
  const lang = useMemo(() => buildLang(C), [C]);
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={lang.overlay}>
        <View style={lang.sheet}>
          <View style={lang.header}>
            <Text style={lang.title}>{t('perfil.escolherIdioma')}</Text>
            <TouchableOpacity onPress={onClose}>
              <Ionicons name="close" size={22} color={C.textMuted} />
            </TouchableOpacity>
          </View>
          {IDIOMAS.map(idioma => (
            <TouchableOpacity
              key={idioma.codigo}
              style={[lang.opcao, i18n.language === idioma.codigo && lang.opcaoAtiva]}
              onPress={async () => { await trocarIdioma(idioma.codigo); onClose(); }}
            >
              <Text style={lang.bandeira}>{idioma.bandeira}</Text>
              <Text style={[lang.opcaoTexto, i18n.language === idioma.codigo && lang.opcaoTextoAtiva]}>{idioma.label}</Text>
              {i18n.language === idioma.codigo && <Ionicons name="checkmark-circle" size={20} color={C.accent} />}
            </TouchableOpacity>
          ))}
        </View>
      </View>
    </Modal>
  );
}

function buildLang(C: Paleta) { return StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { flexShrink: 1, backgroundColor: C.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 36 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  title: { fontSize: 18, fontWeight: '800', color: C.text },
  opcao: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 12, borderRadius: 12, marginBottom: 4 },
  opcaoAtiva: { backgroundColor: C.surfaceAlt },
  bandeira: { fontSize: 22 },
  opcaoTexto: { flex: 1, fontSize: 15, color: C.text, fontWeight: '500' },
  opcaoTextoAtiva: { fontWeight: '700' },
}); }

// ─── Tema (Claro / Escuro / Automático) ──────────────────────────────────────
function ThemeModePickerModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const { mode, setMode, isDark } = useTheme();
  const C = useMemo(() => paleta(isDark), [isDark]);
  const lang = useMemo(() => buildLang(C), [C]);

  const opcoes: { valor: ThemeMode; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
    { valor: 'light', label: t('perfil.temaClaro'), icon: 'sunny-outline' },
    { valor: 'dark', label: t('perfil.temaEscuro'), icon: 'moon-outline' },
    { valor: 'system', label: t('perfil.temaAutomatico'), icon: 'phone-portrait-outline' },
  ];

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={lang.overlay}>
        <View style={lang.sheet}>
          <View style={lang.header}>
            <Text style={lang.title}>{t('perfil.escolherTema')}</Text>
            <TouchableOpacity onPress={onClose}>
              <Ionicons name="close" size={22} color={C.textMuted} />
            </TouchableOpacity>
          </View>
          {opcoes.map(op => (
            <TouchableOpacity
              key={op.valor}
              style={[lang.opcao, mode === op.valor && lang.opcaoAtiva]}
              onPress={() => { setMode(op.valor); onClose(); }}
            >
              <Ionicons name={op.icon} size={20} color={mode === op.valor ? C.accent : C.textMuted} />
              <Text style={[lang.opcaoTexto, mode === op.valor && lang.opcaoTextoAtiva]}>{op.label}</Text>
              {mode === op.valor && <Ionicons name="checkmark-circle" size={20} color={C.accent} />}
            </TouchableOpacity>
          ))}
        </View>
      </View>
    </Modal>
  );
}

// ─── Meus chats: limpeza automática (31/12/2026) ─────────────────────────────
// Tudo fica guardado no arquivo da igreja; aqui a pessoa escolhe limpar só o
// lado dela. O texto diz isso com todas as letras: ninguém pode achar que
// apagou de vez.
const rotuloDaLimpeza = (t: (k: string) => string, v: Limpeza) =>
  t(v === 7 ? 'limpezaChats.d7' : v === 15 ? 'limpezaChats.d15' : v === 30 ? 'limpezaChats.d30' : 'limpezaChats.desligada');

function MeusChatsModal({ visible, valor, onClose, onEscolher }: {
  visible: boolean; valor: Limpeza | undefined; onClose: () => void; onEscolher: (v: Limpeza) => Promise<void>;
}) {
  const { t } = useTranslation();
  const { isDark } = useTheme();
  const C = useMemo(() => paleta(isDark), [isDark]);
  const lang = useMemo(() => buildLang(C), [C]);
  const [salvando, setSalvando] = useState<Limpeza | undefined>(undefined);
  const ocupado = salvando !== undefined;
  const gravar = async (v: Limpeza) => { setSalvando(v); await onEscolher(v); setSalvando(undefined); };
  const escolher = (v: Limpeza) => {
    if (ocupado || v === valor) return;
    if (v === null) { gravar(v); return; }
    Alert.alert(t('limpezaChats.confirmarTitulo', { prazo: rotuloDaLimpeza(t, v) }), t('limpezaChats.confirmarTexto'), [
      { text: t('common.cancelar'), style: 'cancel' },
      { text: t('limpezaChats.ligar'), onPress: () => gravar(v) },
    ]);
  };
  const opcoes: Limpeza[] = [null, 7, 15, 30];

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={lang.overlay}>
        <View style={lang.sheet}>
          <View style={[lang.header, { marginBottom: 6 }]}>
            <Text style={lang.title}>{t('limpezaChats.titulo')}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={22} color={C.textMuted} />
            </TouchableOpacity>
          </View>
          <Text style={{ fontSize: 14, lineHeight: 20, color: C.textMuted, marginBottom: 14 }}>{t('limpezaChats.explicacao')}</Text>
          {opcoes.map(op => {
            const ativa = valor === op;
            return (
              <TouchableOpacity key={String(op)} style={[lang.opcao, ativa && lang.opcaoAtiva]} disabled={ocupado}
                onPress={() => escolher(op)} accessibilityRole="radio" accessibilityState={{ checked: ativa }}>
                <Ionicons name={ativa ? 'radio-button-on' : 'radio-button-off'} size={22} color={ativa ? C.accent : C.textMuted} />
                <Text style={[lang.opcaoTexto, ativa && lang.opcaoTextoAtiva]}>{rotuloDaLimpeza(t, op)}</Text>
                {ocupado && salvando === op ? <ActivityIndicator color={C.accent} />
                  : op === null ? <Text style={{ fontSize: 12.5, color: C.textMuted }}>{t('limpezaChats.guardaTudo')}</Text> : null}
              </TouchableOpacity>
            );
          })}
          <View style={{ flexDirection: 'row', gap: 10, backgroundColor: C.surfaceAlt, borderRadius: 12, padding: 12, marginTop: 10 }}>
            <Ionicons name="archive-outline" size={18} color={C.accent} />
            <Text style={{ flex: 1, fontSize: 13, lineHeight: 19, color: C.text }}>{t('limpezaChats.nota')}</Text>
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ─── Excluir Conta ────────────────────────────────────────────────────────────
// Exigido pela App Store (Guideline 5.1.1(v)): apps com criação de conta
// precisam oferecer exclusão de conta dentro do próprio app. Dupla
// confirmação (digitar a palavra + Alert final) evita exclusão acidental,
// mas o fluxo inteiro acontece dentro do app, sem depender de suporte.
function DeleteAccountModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const { isDark } = useTheme();
  const C = useMemo(() => paleta(isDark), [isDark]);
  const em = useMemo(() => buildEm(C), [C]);
  const dam = useMemo(() => buildDam(C), [C]);
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const palavraConfirmacao = t('perfil.excluirPalavraConfirmacao');

  useEffect(() => { if (visible) setConfirmText(''); }, [visible]);

  const podeExcluir = confirmText.trim().toUpperCase() === palavraConfirmacao.toUpperCase();

  const handleDelete = () => {
    Alert.alert(
      t('perfil.excluirContaTitulo'),
      t('perfil.excluirContaConfirmacaoFinal'),
      [
        { text: t('common.cancelar'), style: 'cancel' },
        {
          text: t('perfil.excluirBtn'),
          style: 'destructive',
          onPress: async () => {
            setDeleting(true);
            try {
              const { data, error } = await supabase.functions.invoke('delete-account');
              if (error) throw error;
              if (data?.error) throw new Error(data.error);
              await removerTokenDesteAparelho();
              await supabase.auth.signOut();
              onClose();
              // Espera o modal terminar de fechar antes de abrir o Alert nativo —
              // apresentar os dois ao mesmo tempo (Modal ainda animando + Alert
              // novo) crasha no iOS ("present view controller while a
              // presentation is in progress").
              setTimeout(() => {
                Alert.alert(t('perfil.contaExcluidaTitulo'), t('perfil.contaExcluidaMsg'));
              }, 400);
            } catch (err: any) {
              Alert.alert(t('common.erro'), err.message ?? t('common.tenteNovamente'));
            } finally {
              setDeleting(false);
            }
          },
        },
      ]
    );
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={em.overlay}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ width: '100%', maxHeight: '92%' }}>
          <View style={em.sheet}>
            <View style={em.header}>
              <Text style={em.title}>{t('perfil.excluirConta')}</Text>
              <TouchableOpacity onPress={onClose} disabled={deleting}>
                <Ionicons name="close" size={22} color={C.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">

            <View style={dam.warningBox}>
              <Ionicons name="warning-outline" size={20} color="#922B21" />
              <Text style={dam.warningText}>{t('perfil.excluirContaAviso')}</Text>
            </View>

            <View style={em.field}>
              <Text style={em.label}>{t('perfil.excluirDigitePalavra', { palavra: palavraConfirmacao })}</Text>
              <TextInput
                style={em.input}
                value={confirmText}
                onChangeText={setConfirmText}
                placeholder={palavraConfirmacao}
                placeholderTextColor={C.textDim}
                autoCapitalize="characters"
                autoCorrect={false}
                editable={!deleting}
              />
            </View>

            <TouchableOpacity
              style={[dam.dangerBtn, (!podeExcluir || deleting) && dam.dangerBtnDisabled]}
              onPress={handleDelete}
              disabled={!podeExcluir || deleting}
            >
              {deleting ? <ActivityIndicator color="#fff" /> : <Text style={dam.dangerBtnText}>{t('perfil.excluirContaPermanentemente')}</Text>}
            </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

function buildDam(_C: Paleta) { return StyleSheet.create({
  warningBox: { backgroundColor: '#FDEDEC', borderRadius: 12, padding: 14, marginBottom: 18, flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  warningText: { flex: 1, fontSize: 13, color: '#922B21', lineHeight: 19 },
  dangerBtn: { backgroundColor: '#C0392B', borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 8 },
  dangerBtnDisabled: { opacity: 0.4 },
  dangerBtnText: { fontSize: 16, fontWeight: '700', color: '#fff' },
}); }

// ─── Main Screen ──────────────────────────────────────────────────────────────
export default function ProfileScreen() {
  const { t, i18n } = useTranslation();
  const navigation = useNavigation();
  // Toque na retrospectiva de 1o de janeiro: abre o historico daquele ano.
  const route = useRoute<any>();
  useEffect(() => {
    const ano = route.params?.abrirHistorico;
    if (!ano) return;
    setAnoHistorico(Number(ano));
    setReadingHistoryVisible(true);
    (navigation as any).setParams?.({ abrirHistorico: undefined });
  }, [route.params?.abrirHistorico, route.params?.t]);
  const { user, isLoggedIn } = useAuth();
  const { papel, ehMembro, carregando: carregandoPapel } = useAcesso();
  const { isDark, mode, setMode } = useTheme();
  const C = useMemo(() => paleta(isDark), [isDark]);
  const styles = useMemo(() => buildStyles(C), [C]);
  // O interruptor era decorativo: guardava um booleano que ninguém lia, não
  // mexia em `push_tokens` e voltava para "ligado" toda vez que a tela
  // remontava. Configuração de privacidade que mente é reprovação certa na
  // review da Apple — e, pior, a pessoa achava que tinha desligado.
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [salvandoNotificacoes, setSalvandoNotificacoes] = useState(false);

  // A entrada "Visitantes" só aparece para quem pode de fato lê-los. A RLS é a
  // proteção real; isto evita oferecer um caminho que termina numa lista vazia
  // sem explicação. `useAcesso` não serve aqui: acolhimento é um eixo próprio,
  // como `group_leaders` é para liderança de grupo.
  const [ehAcolhimento, setEhAcolhimento] = useState(false);
  const [podeRegistrarVisitante, setPodeRegistrarVisitante] = useState(false);
  // Peniel Kids: pai com filho cadastrado, quem lidera a sala, e o admin.
  const [temAcessoKids, setTemAcessoKids] = useState(false);
  // Área do Pastor (12/11/2026): pastores e o admin (que escolhe os pastores).
  const [ehPastor, setEhPastor] = useState(false);
  useEffect(() => {
    if (!isLoggedIn) { setEhPastor(false); return; }
    supabase.rpc('eh_pastor').then(({ data }) => setEhPastor(data === true));
  }, [isLoggedIn]);
  useEffect(() => {
    if (!isLoggedIn) {
      setEhAcolhimento(false); setPodeRegistrarVisitante(false); setTemAcessoKids(false);
      return;
    }
    let vivo = true;
    // As duas respostas vêm do BANCO, não de uma cópia da regra aqui. É o que
    // garante que a tela e a policy nunca discordem — e discordar, aqui,
    // significaria mostrar um botão que devolve erro.
    Promise.all([
      supabase.rpc('eh_acolhimento'),
      supabase.rpc('pode_registrar_visitante'),
      supabase.rpc('tenho_acesso_kids'),
    ]).then(([acolhimento, registrar, kids]) => {
      if (!vivo) return;
      setEhAcolhimento(acolhimento.data === true);
      setPodeRegistrarVisitante(registrar.data === true);
      setTemAcessoKids(kids.data === true);
    });
    return () => { vivo = false; };
  }, [isLoggedIn]);

  // Relê ao abrir e sempre que o app volta ao primeiro plano: quem foi aos
  // Ajustes do celular ligar as notificações volta e já vê a chave ligada.
  useEffect(() => {
    pushEstaAtivo().then(setNotificationsEnabled);
    const sub = AppState.addEventListener('change', estado => {
      if (estado === 'active') pushEstaAtivo().then(setNotificationsEnabled);
    });
    return () => sub.remove();
  }, []);

  const alternarNotificacoes = async (ativo: boolean) => {
    // Otimista na tela, mas o estado volta se a operação falhar — senão o
    // interruptor mostraria "desligado" com o push continuando a chegar.
    setNotificationsEnabled(ativo);
    setSalvandoNotificacoes(true);
    try {
      if (!ativo) {
        await definirPush(false, user?.id);
      } else {
        // Se o celular bloqueia, `ativarNotificacoesComAjuda` explica e
        // oferece "Abrir Ajustes"; a chave fica desligada até a pessoa voltar
        // de lá com a permissão dada (o AppState acima relê).
        const r = await ativarNotificacoesComAjuda(user?.id);
        setNotificationsEnabled(r === 'ligado');
      }
    } catch {
      setNotificationsEnabled(!ativo);
      Alert.alert(t('common.erro'), t('perfil.notificacoesFalha'));
    } finally {
      setSalvandoNotificacoes(false);
    }
  };
  const [profile, setProfile] = useState<any>(null);
  const [stats, setStats] = useState<{ ano: number; capitulos: number; notas: number; planos: number } | null>(null);
  const [anoHistorico, setAnoHistorico] = useState<number | undefined>(undefined);
  const [statsVersao, setStatsVersao] = useState(0);
  const [notasVisible, setNotasVisible] = useState(false);
  const [planosVisible, setPlanosVisible] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [savedVersesVisible, setSavedVersesVisible] = useState(false);
  const [readingHistoryVisible, setReadingHistoryVisible] = useState(false);
  const [prayerVisible, setPrayerVisible] = useState(false);
  const [languageModalVisible, setLanguageModalVisible] = useState(false);
  const [themeModalVisible, setThemeModalVisible] = useState(false);
  const [deleteAccountVisible, setDeleteAccountVisible] = useState(false);
  // Moderação dos chats (17/10/2026): Regras da comunidade e Pessoas bloqueadas.
  const [regrasVisivel, setRegrasVisivel] = useState(false);
  const [bloqueadosVisivel, setBloqueadosVisivel] = useState(false);

  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const fetchProfile = () => {
    if (!user) return;
    setLoadingProfile(true);
    supabase.from('profiles').select('*').eq('id', user.id).single()
      .then(({ data }) => { setProfile(data); setLoadingProfile(false); });
  };

    // Chave "Chat da Igreja" (19/10/2026): silencia só o push do chat, sem
  // desligar os lembretes de culto e oração. Fica no perfil, no banco.
  const [chatIgrejaPush, setChatIgrejaPush] = useState(true);
  useEffect(() => {
    if (profile) setChatIgrejaPush(profile.push_chat_igreja !== false);
  }, [profile]);
  const alternarChatIgreja = async (ativo: boolean) => {
    setChatIgrejaPush(ativo);
    const { error } = await supabase.from('profiles').update({ push_chat_igreja: ativo }).eq('id', user?.id);
    // Escolha feita no Perfil vale sem prazo: apaga um "8 h / 1 semana"
    // pendente do sininho, para o servidor não religar por conta própria.
    if (!error && user?.id) supabase.from('chat_mudos').delete().eq('user_id', user.id).eq('chave', 'geral').then(() => {});
    if (error) {
      setChatIgrejaPush(!ativo);
      Alert.alert(t('common.erro'), t('perfil.notificacoesFalha'));
    }
  };

  // Limpeza automática dos chats, só do meu lado (31/12/2026).
  const [limpeza, setLimpeza] = useState<Limpeza | undefined>(undefined);
  const [meusChatsVisivel, setMeusChatsVisivel] = useState(false);
  useEffect(() => {
    if (!user?.id) { setLimpeza(undefined); return; }
    lerLimpeza(user.id).then(setLimpeza);
  }, [user?.id, meusChatsVisivel]);
  const escolherLimpeza = async (v: Limpeza) => {
    if (!user?.id) return;
    if (await salvarLimpeza(user.id, v)) setLimpeza(v);
    else Alert.alert(t('common.erro'), t('limpezaChats.erro'));
  };

  // Sem o `else` daqui, sair da conta (ou excluí-la) deixava o perfil antigo
  // na memória: a tela continuava mostrando nome, telefone e foto de uma
  // conta que já não existia — só o rótulo mudava para "Visitante".
  useEffect(() => {
    if (!user) { setProfile(null); setLoadingProfile(false); return; }
    fetchProfile();
  }, [user?.id]);

  // As três estatísticas da primeira dobra ficavam em '—' fixo no código,
  // com os dados existindo logo abaixo na mesma tela (a lista de estudos, os
  // pedidos de oração e os versículos salvos já eram lidos pelos modais).
  // `head: true` traz só a contagem, sem baixar as linhas.
  useEffect(() => {
    if (!user) { setStats(null); return; }
    let cancelado = false;
    (async () => {
      // 07/12/2026: Capitulos lidos (sem repeticao) · Notas · Planos concluidos.
      const { data } = await supabase.rpc('meus_numeros_biblia');
      if (cancelado) return;
      // Capitulos e planos contam o ano atual (07/12/2026); notas, desde sempre.
      const n = (data ?? {}) as { ano?: number; capitulos?: number; notas?: number; planos?: number };
      setStats({ ano: n.ano ?? new Date().getFullYear(), capitulos: n.capitulos ?? 0, notas: n.notas ?? 0, planos: n.planos ?? 0 });
    })();
    return () => { cancelado = true; };
  }, [user?.id, statsVersao]);

  const handleTrocarFoto = async () => {
    if (!isLoggedIn || !user) {
      Alert.alert(t('biblia.facaLogin'), t('perfil.facaLoginFoto'));
      return;
    }
    const permissao = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permissao.granted) {
      Alert.alert(t('perfil.permissaoNecessaria'), t('perfil.permissaoFotos'));
      return;
    }
    const resultado = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.6,
    });
    if (resultado.canceled || !resultado.assets?.[0]) return;

    setUploadingAvatar(true);
    try {
      const foto = resultado.assets[0];
      const extensao = foto.uri.split('.').pop()?.toLowerCase() ?? 'jpg';
      const contentType = extensao === 'png' ? 'image/png' : 'image/jpeg';
      const base64 = await FileSystem.readAsStringAsync(foto.uri, { encoding: FileSystem.EncodingType.Base64 });
      const caminho = `${user.id}/avatar.${extensao}`;

      const { error: uploadError } = await supabase.storage
        .from('avatars')
        .upload(caminho, decode(base64), { contentType, upsert: true });
      if (uploadError) throw uploadError;

      const { data: publicUrlData } = supabase.storage.from('avatars').getPublicUrl(caminho);
      // Cache-busting: sem isso, a foto antiga fica em cache no <Image> mesmo após trocar.
      const urlComVersao = `${publicUrlData.publicUrl}?v=${Date.now()}`;

      const { error: updateError } = await supabase
        .from('profiles')
        .update({ avatar_url: urlComVersao })
        .eq('id', user.id);
      if (updateError) throw updateError;

      fetchProfile();
    } catch (err: any) {
      Alert.alert(t('perfil.erroEnviarFoto'), err.message ?? t('common.tenteNovamente'));
    } finally {
      setUploadingAvatar(false);
    }
  };

  const displayName = profile?.full_name ?? user?.email ?? t('perfil.visitante');
  const displayEmail = user?.email ?? '';
  const initials = displayName.split(' ').map((n: string) => n[0]).slice(0, 2).join('').toUpperCase();

  // Com a aba Membros escondida pra quem não é membro, um alerta seco de
  // "faça login" deixaria a pessoa sem caminho nenhum: o botão leva à tela.
  const pedirLogin = (mensagem: string) => {
    Alert.alert(t('common.atencao'), mensagem, [
      { text: t('common.cancelar'), style: 'cancel' },
      { text: t('auth.entrar'), onPress: () => navigation.navigate('Auth' as never) },
    ]);
  };

  const handleLogout = () => {
    Alert.alert(t('perfil.sairDaContaTitulo'), t('perfil.confirmaSair'), [
      { text: t('common.cancelar'), style: 'cancel' },
      { text: t('perfil.sairBtn'), style: 'destructive', onPress: async () => {
        // Antes de encerrar a sessão, e não depois: a policy de delete de
        // `push_tokens` exige `user_id = auth.uid()`, então já deslogado não
        // dá mais para apagar. Sem isso, a linha continuava apontando para a
        // conta antiga e o aparelho deslogado seguia recebendo os pushes
        // daquela pessoa — inclusive os que são só para membros.
        await removerTokenDesteAparelho();
        const { error } = await supabase.auth.signOut();
        if (error) Alert.alert(t('common.erro'), error.message);
      }},
    ]);
  };

  const handleChangePassword = () => {
    if (!user?.email) return;
    Alert.alert(
      t('perfil.alterarSenha'),
      t('perfil.enviaremosLink', { email: user.email }),
      [
        { text: t('common.cancelar'), style: 'cancel' },
        { text: t('common.enviar'), onPress: async () => {
          const { error } = await supabase.auth.resetPasswordForEmail(user.email!, {
            redirectTo: 'penielchurch://reset-password',
          });
          if (error) { Alert.alert(t('common.erro'), error.message); return; }
          // Leva direto pra tela do código, com o e-mail já preenchido. Antes
          // parava num "verifique sua caixa de entrada" e a pessoa tinha que
          // voltar pelo link do e-mail — que é justamente o que não funcionava.
          (navigation as any).navigate('Auth', { modoInicial: 'resetCodigo', email: user.email });
        }},
      ]
    );
  };

  const handleSupport = () => {
    Linking.openURL('mailto:info@penielchurch.org.uk?subject=Suporte Peniel App');
  };

  const handleAbout = () => {
    Alert.alert(
      'Peniel Church App',
      t('perfil.sobreVersao'),
      [{ text: t('common.ok') }]
    );
  };

  const idiomaAtual = IDIOMAS.find(i => i.codigo === i18n.language)?.label ?? '';
  const temaAtualLabel = mode === 'dark' ? t('perfil.temaEscuro') : mode === 'light' ? t('perfil.temaClaro') : t('perfil.temaAutomatico');

  const sections: MenuSection[] = [
    {
      title: t('perfil.minhaIgreja'),
      items: [
        { icon: 'id-card-outline', label: t('perfil.meuCadastro'), onPress: () => isLoggedIn ? navigation.navigate('MeuCadastro' as never) : pedirLogin(t('perfil.faceLoginEditarPerfil')) },
        { icon: 'bookmark-outline', label: t('perfil.meusVersiculos'), onPress: () => isLoggedIn ? setSavedVersesVisible(true) : pedirLogin(t('perfil.faceLoginVersiculos')) },
        { icon: 'book-outline', label: t('perfil.historicoDeEstudos'), onPress: () => isLoggedIn ? setReadingHistoryVisible(true) : pedirLogin(t('perfil.faceLoginHistorico')) },
        { icon: 'heart-outline', label: t('perfil.pedidosDeOracao'), onPress: () => isLoggedIn ? setPrayerVisible(true) : pedirLogin(t('perfil.faceLoginOracao')) },
        // Peniel Kids: desde 17/10/2026 aberto para TODO membro (pedido do
        // Marcos). Quem não tem filho cadastrado vê o convite para cadastrar.
        // `tenho_acesso_kids()` continua valendo para quem ainda não é membro
        // mas tem acesso (ex.: líder da sala). O material em si continua
        // protegido no banco por `kit_da_semana`.
        ...((temAcessoKids || ehMembro) ? [{ icon: 'color-palette-outline' as const, label: t('kids.titulo'), onPress: () => navigation.navigate('PenielKids' as never) }] : []),
        // Aniversariantes é do ADMIN. A lista traz o nome e o dia de toda a
        // igreja, crianças inclusive — e a decisão do Marcos em 18/09 foi que
        // isso é ferramenta de liderança, não conteúdo de congregação. A RPC
        // fechou junto (migração 20260918200000): esconder só a entrada seria
        // segurança por obscuridade.
        ...(papel === 'admin' ? [{ icon: 'gift-outline' as const, label: t('perfil.aniversariantes'), onPress: () => navigation.navigate('Aniversariantes' as never) }] : []),
        // Registrar visitante: só a equipe da Recepção (e o admin), decisão do
        // Marcos em 08/10. A regra de verdade é `pode_registrar_visitante()`
        // no banco; isto aqui só evita oferecer um caminho que daria erro.
        ...(podeRegistrarVisitante ? [{ icon: 'person-add-outline' as const, label: t('perfil.registrarVisitante'), onPress: () => navigation.navigate('RegistrarVisitante' as never) }] : []),
        // A LISTA, com telefone e anotações, é só do admin (`eh_acolhimento()`).
        ...(ehAcolhimento ? [{ icon: 'hand-left-outline' as const, label: t('perfil.visitantes'), onPress: () => navigation.navigate('Visitantes' as never) }] : []),
        ...((ehPastor || papel === 'admin') ? [{ icon: 'shield-checkmark-outline' as const, label: t('pastor.tituloTela'), onPress: () => navigation.navigate('Pastor' as never) }] : []),
      ],
    },
    {
      title: t('perfil.preferencias'),
      items: [
        {
          icon: 'notifications-outline', label: t('perfil.notificacoes'),
          rightElement: (
            <Switch value={notificationsEnabled} onValueChange={alternarNotificacoes}
              disabled={salvandoNotificacoes}
              trackColor={{ false: C.border, true: C.primaryLight }}
              thumbColor={notificationsEnabled ? C.accent : '#fff'} />
          ),
        },
                ...(profile && profile.role !== 'visitante' && notificationsEnabled ? [{
          icon: 'chatbubbles-outline',
          label: t('perfil.notificacoesChatIgreja', 'Notificações do Chat da Igreja'),
          rightElement: (
            <Switch value={chatIgrejaPush} onValueChange={alternarChatIgreja}
              trackColor={{ false: C.border, true: C.primaryLight }}
              thumbColor={chatIgrejaPush ? C.accent : '#fff'} />
          ),
        } as MenuItem] : []),
        ...(ehMembro ? [{
          icon: 'archive-outline', label: t('limpezaChats.menu'),
          onPress: () => setMeusChatsVisivel(true),
          rightElement: limpeza ? <Text style={{ fontSize: 13, color: C.textMuted }}>{rotuloDaLimpeza(t, limpeza)}</Text> : undefined,
        } as MenuItem] : []),
        {
          icon: 'moon-outline', label: t('perfil.modoEscuro'),
          onPress: () => setThemeModalVisible(true),
          rightElement: <Text style={{ fontSize: 13, color: C.textMuted }}>{temaAtualLabel}</Text>,
        },
        {
          icon: 'language-outline', label: t('perfil.idioma'),
          onPress: () => setLanguageModalVisible(true),
          rightElement: <Text style={{ fontSize: 13, color: C.textMuted }}>{idiomaAtual}</Text>,
        },
      ],
    },
    {
      title: t('perfil.conta'),
      items: [
        { icon: 'person-outline', label: t('perfil.editarPerfil'), onPress: () => isLoggedIn ? setEditModalVisible(true) : pedirLogin(t('perfil.faceLoginEditarPerfil')) },
        { icon: 'lock-closed-outline', label: t('perfil.alterarSenha'), onPress: () => isLoggedIn ? handleChangePassword() : pedirLogin(t('perfil.faceLoginAlterarSenha')) },
        { icon: 'help-circle-outline', label: t('perfil.suporte'), onPress: handleSupport },
        ...(ehMembro ? [
          { icon: 'shield-checkmark-outline' as keyof typeof Ionicons.glyphMap, label: t('moderacao.regrasPerfil'), onPress: () => setRegrasVisivel(true) },
          { icon: 'ban-outline' as keyof typeof Ionicons.glyphMap, label: t('moderacao.bloqueadosPerfil'), onPress: () => setBloqueadosVisivel(true) },
        ] : []),
        { icon: 'trash-outline', label: t('perfil.excluirConta'), color: C.danger, onPress: () => isLoggedIn ? setDeleteAccountVisible(true) : pedirLogin(t('perfil.faceLoginExcluirConta')) },
      ],
    },
    {
      title: t('perfil.secaoSobre'),
      items: [
        { icon: 'information-circle-outline', label: t('perfil.sobre'), onPress: handleAbout },
        { icon: 'document-text-outline', label: t('perfil.politicaDePrivacidade'), onPress: () => Linking.openURL('https://penielchurch.org.uk/politica-de-privacidade/') },
        ...(isLoggedIn ? [{
          icon: 'log-out-outline' as keyof typeof Ionicons.glyphMap,
          label: t('perfil.sair'), color: C.danger, onPress: handleLogout,
        }] : []),
      ],
    },
  ];

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="light-content" backgroundColor={C.primary} />

      <View style={styles.header}>
        <Text style={styles.headerTitle}>{t('perfil.titulo')}</Text>
        {isLoggedIn && (
          <TouchableOpacity style={styles.editBtn} onPress={() => setEditModalVisible(true)}>
            <Ionicons name="pencil-outline" size={20} color={C.accentLight} />
          </TouchableOpacity>
        )}
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        {/* Avatar */}
        <View style={styles.avatarSection}>
          <View style={styles.avatarWrapper}>
            {profile?.avatar_url ? (
              <Image source={{ uri: profile.avatar_url }} style={styles.avatar} />
            ) : (
              <View style={styles.avatarFallback}>
                {loadingProfile ? <ActivityIndicator color="#fff" /> : <Text style={styles.avatarInitials}>{initials}</Text>}
              </View>
            )}
            <TouchableOpacity style={styles.avatarCameraBtn} onPress={handleTrocarFoto} disabled={uploadingAvatar}>
              {uploadingAvatar ? <ActivityIndicator color="#fff" size="small" /> : <Ionicons name="camera" size={14} color="#fff" />}
            </TouchableOpacity>
          </View>
          <Text style={styles.userName}>{displayName}</Text>
          <Text style={styles.userEmail}>{displayEmail}</Text>
          {profile?.phone && <Text style={styles.userPhone}>{profile.phone}</Text>}
          {/* Selo só pra cima: membro, líder e admin ganham etiqueta; quem
              ainda não é membro não recebe carimbo de "visitante". O app é
              híbrido — ninguém precisa ser lembrado do que não é. Antes, o
              selo dizia "Membro" pra QUALQUER pessoa logada, inclusive quem
              nunca usou um código de convite. */}
          {ehMembro && (
            <View style={styles.badges}>
              <View style={[styles.badge, { backgroundColor: '#E8F5E9' }]}>
                <Ionicons name="checkmark-circle-outline" size={12} color={C.success} />
                <Text style={[styles.badgeText, { color: C.success }]}>
                  {papel === 'lider' ? t('perfil.badgeLider') : papel === 'admin' ? t('perfil.badgeAdmin') : t('perfil.badgeMembro')}
                </Text>
              </View>
              {profile?.baptized && (
                <View style={styles.badge}>
                  <Ionicons name="water-outline" size={12} color={C.primary} />
                  <Text style={styles.badgeText}>{t('perfil.badgeBatizado')}</Text>
                </View>
              )}
            </View>
          )}
        </View>

        {/* Stats */}
        <View style={styles.statsRow}>
          {/* Visitante sem conta continua vendo '—': não há o que contar. */}
          {/* Cada numero abre a sua lista (com apagar e zerar). */}
          {[
            { value: stats ? String(stats.capitulos) : '—', label: stats ? t('perfil.statCapitulosAno', { ano: stats.ano }) : t('perfil.statEstudos'), abrir: () => { setAnoHistorico(undefined); setReadingHistoryVisible(true); } },
            { value: stats ? String(stats.notas) : '—', label: t('perfil.statNotas'), abrir: () => setNotasVisible(true) },
            { value: stats ? String(stats.planos) : '—', label: stats ? t('perfil.statPlanosAno', { ano: stats.ano }) : t('perfil.statPlanos'), abrir: () => setPlanosVisible(true) },
          ].map(stat => (
            <TouchableOpacity key={stat.label} style={styles.statItem} disabled={!stats} onPress={stat.abrir} activeOpacity={0.7}>
              <Text style={styles.statValue}>{stat.value}</Text>
              <Text style={styles.statLabel}>{stat.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Ponto de entrada fixo: deslogado leva ao login/cadastro; logado sem
            vínculo leva à ativação de membro. O card fica aqui enquanto a
            pessoa não for membro — é o lugar onde ela volta quando o líder
            finalmente mandar o código, dias depois. Antes isto era um <View>
            com uma seta que não navegava para lugar nenhum. */}
        {!ehMembro && !carregandoPapel && (
          <TouchableOpacity
            style={styles.loginCta}
            activeOpacity={0.8}
            onPress={() => navigation.navigate((isLoggedIn ? 'AtivarMembro' : 'Auth') as never)}
          >
            <Ionicons name={isLoggedIn ? 'key-outline' : 'log-in-outline'} size={20} color={C.icone} />
            <View style={{ flex: 1 }}>
              <Text style={styles.loginCtaTitle}>
                {isLoggedIn ? t('perfil.souMembroTitulo') : t('perfil.entrarOuCriarConta')}
              </Text>
              <Text style={styles.loginCtaSub}>
                {isLoggedIn ? t('perfil.souMembroSub') : t('perfil.entrarOuCriarContaSub')}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={C.textMuted} />
          </TouchableOpacity>
        )}

        {/* Menu */}
        {sections.map(section => (
          <View key={section.title} style={styles.section}>
            <Text style={styles.sectionTitle}>{section.title}</Text>
            <View style={styles.sectionCard}>
              {section.items.map((item, idx) => (
                <TouchableOpacity
                  key={item.label}
                  style={[styles.menuItem, idx < section.items.length - 1 && styles.menuItemBorder]}
                  onPress={item.onPress}
                  activeOpacity={item.rightElement ? 1 : 0.7}
                  disabled={!item.onPress && !item.rightElement}
                >
                  <Ionicons name={item.icon} size={20} color={item.color ?? C.icone} style={styles.menuIcon} />
                  <Text style={[styles.menuLabel, item.color && { color: item.color }]}>{item.label}</Text>
                  <View style={styles.menuRight}>
                    {item.rightElement ?? (item.onPress && <Ionicons name="chevron-forward" size={16} color={C.textMuted} />)}
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ))}

        <Text style={styles.version}>Peniel Church App v{APP_VERSION}</Text>
        <Text style={styles.versionSub}>{infoAtualizacaoOTA()}</Text>
      </ScrollView>

      <EditProfileModal
        visible={editModalVisible}
        profile={profile}
        userId={user?.id}
        onClose={() => setEditModalVisible(false)}
        onSaved={fetchProfile}
        mostrarAniversario={!ehMembro && !carregandoPapel}
      />
      <SavedVersesModal
        visible={savedVersesVisible}
        userId={user?.id}
        onClose={() => { setSavedVersesVisible(false); setStatsVersao(v => v + 1); }}
      />
      <ReadingHistoryModal
        visible={readingHistoryVisible}
        userId={user?.id}
        onClose={() => setReadingHistoryVisible(false)}
        onMudou={() => setStatsVersao(v => v + 1)}
        anoInicial={anoHistorico}
      />
      <NotasModal
        visible={notasVisible}
        userId={user?.id}
        onClose={() => setNotasVisible(false)}
        onMudou={() => setStatsVersao(v => v + 1)}
      />
      <PlanosConcluidosModal
        visible={planosVisible}
        userId={user?.id}
        onClose={() => setPlanosVisible(false)}
        onMudou={() => setStatsVersao(v => v + 1)}
      />
      <PrayerRequestsModal
        visible={prayerVisible}
        userId={user?.id}
        onClose={() => setPrayerVisible(false)}
      />
      <LanguagePickerModal
        visible={languageModalVisible}
        onClose={() => setLanguageModalVisible(false)}
      />
      <MeusChatsModal visible={meusChatsVisivel} valor={limpeza} onClose={() => setMeusChatsVisivel(false)} onEscolher={escolherLimpeza} />
      <ThemeModePickerModal
        visible={themeModalVisible}
        onClose={() => setThemeModalVisible(false)}
      />
      <RegrasDoChat visivel={regrasVisivel} cor="#008069" isDark={isDark} somenteLeitura onAceitar={() => setRegrasVisivel(false)} onRecusar={() => setRegrasVisivel(false)} />
      <BloqueadosModal visivel={bloqueadosVisivel} isDark={isDark} onFechar={() => setBloqueadosVisivel(false)} />
      <DeleteAccountModal
        visible={deleteAccountVisible}
        onClose={() => setDeleteAccountVisible(false)}
      />
    </SafeAreaView>
  );
}

function buildStyles(C: Paleta) { return StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.primary },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 14, backgroundColor: C.primary },
  headerTitle: { fontSize: 20, fontWeight: '700', color: '#FFFFFF', letterSpacing: 0.3 },
  editBtn: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(248,200,66,0.4)', alignItems: 'center', justifyContent: 'center' },
  scroll: { backgroundColor: C.bg, paddingBottom: 40 },
  avatarSection: { alignItems: 'center', paddingTop: 32, paddingBottom: 24, backgroundColor: C.primary, borderBottomLeftRadius: 32, borderBottomRightRadius: 32 },
  avatarWrapper: { position: 'relative', marginBottom: 14 },
  avatar: { width: 88, height: 88, borderRadius: 44, borderWidth: 3, borderColor: C.accentLight },
  avatarFallback: { width: 88, height: 88, borderRadius: 44, backgroundColor: C.primaryLight, borderWidth: 3, borderColor: C.accentLight, alignItems: 'center', justifyContent: 'center' },
  avatarInitials: { fontSize: 30, fontWeight: '700', color: '#FFFFFF' },
  avatarCameraBtn: { position: 'absolute', bottom: 2, right: 2, width: 26, height: 26, borderRadius: 13, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  userName: { fontSize: 22, fontWeight: '700', color: '#FFFFFF', marginBottom: 4 },
  userEmail: { fontSize: 14, color: 'rgba(255,255,255,0.7)', marginBottom: 2 },
  userPhone: { fontSize: 13, color: 'rgba(255,255,255,0.5)', marginBottom: 8 },
  badges: { flexDirection: 'row', gap: 8, marginTop: 8 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, backgroundColor: '#EEF4FF', borderRadius: 20 },
  badgeText: { fontSize: 12, color: C.primary, fontWeight: '600' },
  statsRow: { flexDirection: 'row', marginHorizontal: 20, marginTop: 12, backgroundColor: C.surface, borderRadius: 14, borderWidth: 1, borderColor: C.border, overflow: 'hidden' },
  statItem: { flex: 1, alignItems: 'center', paddingVertical: 14, borderRightWidth: 1, borderRightColor: C.border },
  statValue: { fontSize: 22, fontWeight: '700', color: C.icone },
  statLabel: { fontSize: 11, color: C.textMuted, marginTop: 2, textAlign: 'center', paddingHorizontal: 4, lineHeight: 14 },
  loginCta: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 20, marginTop: 12, backgroundColor: C.surface, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: C.border },
  loginCtaTitle: { fontSize: 14, fontWeight: '700', color: C.text },
  loginCtaSub: { fontSize: 12, color: C.textMuted, marginTop: 2 },
  section: { marginTop: 24, paddingHorizontal: 20 },
  sectionTitle: { fontSize: 12, fontWeight: '700', color: C.textMuted, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 8, marginLeft: 4 },
  sectionCard: { backgroundColor: C.surface, borderRadius: 14, borderWidth: 1, borderColor: C.border, overflow: 'hidden' },
  menuItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 16 },
  menuItemBorder: { borderBottomWidth: 1, borderBottomColor: C.border },
  menuIcon: { marginRight: 14 },
  menuLabel: { flex: 1, fontSize: 15, color: C.text, fontWeight: '400' },
  menuRight: { marginLeft: 8 },
  version: { textAlign: 'center', fontSize: 12, color: C.textMuted, marginTop: 32 },
  versionSub: { textAlign: 'center', fontSize: 10, color: C.textDim, marginTop: 4 },
}); }
