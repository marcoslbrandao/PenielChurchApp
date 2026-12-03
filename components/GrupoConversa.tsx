// components/GrupoConversa.tsx
//
// Grupos de conversa criados pelos membros (pedido do Marcos, 01/12/2026).
// Exemplo dele: organizar a festa de aniversário de alguém num grupo sem a
// pessoa dentro, e no fim apagar tudo.
//
// • NovoGrupoModal: escolhe as pessoas (pelo menos 2) e dá um nome.
// • DadosDoGrupoModal: quem está no grupo; o dono adiciona, tira, muda o nome
//   e apaga o grupo; qualquer um pode sair.
//
// As regras moram no banco (migração 20261201120000_grupos_de_conversa.sql).

import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, FlatList, ActivityIndicator, Modal, TextInput,
  Alert, Platform, KeyboardAvoidingView, Image, Switch,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import {
  dadosDoGrupo, configurarGrupo, definirAdmin, subirFotoDoGrupo, urlDaFotoDoGrupo, type DadosGrupo,
} from '../lib/chatRecursos';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, type ThemeColors } from '../lib/theme';
import { COR_GRUPO_CONVERSA as COR } from '../lib/chatFonte';
import {
  membrosParaConversa, criarGrupoConversa, membrosDoGrupo, adicionarAoGrupo, removerDoGrupo,
  sairDoGrupo, renomearGrupo, apagarGrupo,
  type MembroParaConversa, type MembroDoGrupo,
} from '../lib/conversas';

const NOME_MAX = 60;

function iniciais(nome: string) {
  const p = nome.trim().split(/\s+/);
  return ((p[0]?.[0] ?? '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() || '?';
}

function Avatar({ nome, foto, tam = 40 }: { nome: string; foto?: string | null; tam?: number }) {
  if (foto) return <Image source={{ uri: foto }} style={{ width: tam, height: tam, borderRadius: tam / 2, backgroundColor: '#ddd' }} />;
  return (
    <View style={{ width: tam, height: tam, borderRadius: tam / 2, backgroundColor: COR, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontWeight: '800', fontSize: tam * 0.36 }}>{iniciais(nome)}</Text>
    </View>
  );
}

function Topo({ titulo, onVoltar, direita, s }: { titulo: string; onVoltar: () => void; direita?: React.ReactNode; s: Estilos }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.header, { paddingTop: insets.top + 12 }]}>
      <TouchableOpacity onPress={onVoltar} style={s.headerBtn} hitSlop={10}>
        <Ionicons name="chevron-back" size={22} color="#fff" />
      </TouchableOpacity>
      <Text style={s.headerTitulo} numberOfLines={1}>{titulo}</Text>
      {direita}
    </View>
  );
}

// ── Lista de membros com marcação ───────────────────────────────────────────
function EscolherMembros({ marcados, onAlternar, esconder, s, C }: {
  marcados: Map<string, string>;
  onAlternar: (m: MembroParaConversa) => void;
  esconder?: Set<string>;
  s: Estilos;
  C: ThemeColors;
}) {
  const { t } = useTranslation();
  const [busca, setBusca] = useState('');
  const [lista, setLista] = useState<MembroParaConversa[]>([]);
  const [buscando, setBuscando] = useState(true);

  useEffect(() => {
    setBuscando(true);
    const id = setTimeout(async () => {
      setLista(await membrosParaConversa(busca.trim()));
      setBuscando(false);
    }, 250);
    return () => clearTimeout(id);
  }, [busca]);

  const visiveis = useMemo(() => lista.filter(m => !esconder?.has(m.user_id)), [lista, esconder]);

  return (
    <View style={{ flex: 1 }}>
      <View style={s.buscaWrap}>
        <Ionicons name="search" size={18} color={C.textMuted} />
        <TextInput
          style={s.buscaInput}
          placeholder={t('conversas.buscarMembro')}
          placeholderTextColor={C.textDim}
          value={busca}
          onChangeText={setBusca}
          autoCorrect={false}
        />
      </View>
      {buscando && visiveis.length === 0 ? (
        <ActivityIndicator color={COR} style={{ marginTop: 20 }} />
      ) : (
        <FlatList
          data={visiveis}
          keyExtractor={m => m.user_id}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={[s.vazioTexto, { marginTop: 30 }]}>{t('conversas.nenhumMembro')}</Text>}
          renderItem={({ item: m }) => {
            const marcado = marcados.has(m.user_id);
            return (
              <TouchableOpacity style={s.linha} onPress={() => onAlternar(m)} activeOpacity={0.7}>
                <Avatar nome={m.nome} foto={m.foto} />
                <Text style={[s.nome, { flex: 1, marginLeft: 12 }]} numberOfLines={1}>{m.nome}</Text>
                <Ionicons name={marcado ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={marcado ? COR : C.textDim} />
              </TouchableOpacity>
            );
          }}
        />
      )}
    </View>
  );
}

// ── Novo grupo ──────────────────────────────────────────────────────────────
export function NovoGrupoModal({ visivel, onFechar, onCriado }: {
  visivel: boolean;
  onFechar: () => void;
  onCriado: (conversaId: string, nome: string, membros: number) => void;
}) {
  const { t } = useTranslation();
  const { colors: C } = useTheme();
  const s = useMemo(() => estilos(C), [C]);
  const insets = useSafeAreaInsets();
  const [passo, setPasso] = useState<1 | 2>(1);
  const [marcados, setMarcados] = useState<Map<string, string>>(new Map());
  const [nome, setNome] = useState('');
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    if (visivel) { setPasso(1); setMarcados(new Map()); setNome(''); }
  }, [visivel]);

  const alternar = (m: MembroParaConversa) => setMarcados(prev => {
    const n = new Map(prev);
    if (n.has(m.user_id)) n.delete(m.user_id); else n.set(m.user_id, m.nome);
    return n;
  });

  const avancar = () => {
    if (marcados.size < 2) { Alert.alert(t('grupoConversa.novo'), t('grupoConversa.erroPoucos')); return; }
    setPasso(2);
  };

  const criar = async () => {
    const n = nome.trim();
    if (!n) { Alert.alert(t('grupoConversa.novo'), t('grupoConversa.erroNome')); return; }
    setOcupado(true);
    const r = await criarGrupoConversa(n, [...marcados.keys()]);
    setOcupado(false);
    if (r.status === 'ok') { onCriado(r.conversa_id, n, marcados.size + 1); return; }
    const msg = r.status === 'poucos' ? t('grupoConversa.erroPoucos')
      : r.status === 'nome' ? t('grupoConversa.erroNome')
        : t('conversas.erroSemAcesso');
    Alert.alert(t('grupoConversa.novo'), msg);
  };

  return (
    <Modal visible={visivel} animationType="slide" onRequestClose={passo === 2 ? () => setPasso(1) : onFechar}>
      <KeyboardAvoidingView style={s.tela} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Topo
          titulo={passo === 1 ? t('grupoConversa.novo') : t('grupoConversa.nomeTitulo')}
          onVoltar={passo === 2 ? () => setPasso(1) : onFechar}
          s={s}
        />
        {passo === 1 ? (
          <>
            <Text style={s.dica}>{t('grupoConversa.escolhaDica')}</Text>
            {marcados.size > 0 && (
              <Text style={s.escolhidos} numberOfLines={2}>{[...marcados.values()].join(', ')}</Text>
            )}
            <EscolherMembros marcados={marcados} onAlternar={alternar} s={s} C={C} />
            <View style={[s.rodape, { paddingBottom: insets.bottom + 12 }]}>
              <TouchableOpacity style={[s.botao, marcados.size < 2 && { opacity: 0.5 }]} onPress={avancar}>
                <Text style={s.botaoTexto}>{t('grupoConversa.avancar', { n: marcados.size })}</Text>
                <Ionicons name="arrow-forward" size={18} color="#fff" />
              </TouchableOpacity>
            </View>
          </>
        ) : (
          <View style={{ padding: 16, gap: 12 }}>
            <TextInput
              style={s.campo}
              placeholder={t('grupoConversa.nomePlaceholder')}
              placeholderTextColor={C.textDim}
              value={nome}
              onChangeText={setNome}
              maxLength={NOME_MAX}
              autoFocus
            />
            <Text style={s.dica}>{t('grupoConversa.participantes', { n: marcados.size + 1 })}: {[...marcados.values()].join(', ')}</Text>
            <Text style={s.dica}>{t('grupoConversa.regras')}</Text>
            <TouchableOpacity style={s.botao} onPress={criar} disabled={ocupado}>
              {ocupado ? <ActivityIndicator color="#fff" /> : (
                <>
                  <Ionicons name="checkmark" size={18} color="#fff" />
                  <Text style={s.botaoTexto}>{t('grupoConversa.criar')}</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ── Dados do grupo ──────────────────────────────────────────────────────────
export function DadosDoGrupoModal({ visivel, conversaId, nome, userId, onFechar, onMudou, onSaiu }: {
  visivel: boolean;
  conversaId: string;
  nome: string;
  userId: string;
  onFechar: () => void;
  /** Nome ou participantes mudaram. */
  onMudou: (nome: string, membros: number) => void;
  /** Saí do grupo ou apaguei: fecha o chat. */
  onSaiu: () => void;
}) {
  const { t } = useTranslation();
  const { colors: C } = useTheme();
  const s = useMemo(() => estilos(C), [C]);
  const insets = useSafeAreaInsets();
  const [membros, setMembros] = useState<MembroDoGrupo[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [nomeAtual, setNomeAtual] = useState(nome);
  const [editandoNome, setEditandoNome] = useState(false);
  const [nomeTexto, setNomeTexto] = useState(nome);
  const [adicionando, setAdicionando] = useState(false);
  const [marcados, setMarcados] = useState<Map<string, string>>(new Map());
  const [ocupado, setOcupado] = useState(false);
  // Foto, descrição, admins e "só admins enviam" (01/12/2026).
  const [dados, setDados] = useState<DadosGrupo | null>(null);
  const [fotoUrl, setFotoUrl] = useState<string | null>(null);
  const [editandoDescr, setEditandoDescr] = useState(false);
  const [descrTexto, setDescrTexto] = useState('');

  const souDono = membros.some(m => m.user_id === userId && m.dono);
  const souAdmin = souDono || !!dados?.sou_admin;

  const lerDados = async () => {
    const d = await dadosDoGrupo(conversaId);
    setDados(d);
    setFotoUrl(d?.foto_path ? await urlDaFotoDoGrupo(d.foto_path) : null);
  };

  const trocarFoto = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.6 });
    const a = !r.canceled ? r.assets?.[0] : undefined;
    if (!a) return;
    setOcupado(true);
    const caminho = await subirFotoDoGrupo(conversaId, userId, a.uri);
    const ok = caminho ? await configurarGrupo(conversaId, { fotoPath: caminho }) : false;
    setOcupado(false);
    if (!ok) { Alert.alert(t('common.erro'), t('conversas.erroSemAcesso')); return; }
    lerDados();
  };

  const salvarDescricao = async () => {
    setOcupado(true);
    const ok = await configurarGrupo(conversaId, { descricao: descrTexto.trim() || '' });
    setOcupado(false);
    if (!ok) { Alert.alert(t('common.erro'), t('conversas.erroSemAcesso')); return; }
    setEditandoDescr(false);
    lerDados();
  };

  const alternarSoAdmins = async (v: boolean) => {
    setDados(d => (d ? { ...d, so_admins: v } : d));
    if (!(await configurarGrupo(conversaId, { soAdmins: v }))) {
      setDados(d => (d ? { ...d, so_admins: !v } : d));
      Alert.alert(t('common.erro'), t('conversas.erroSemAcesso'));
    }
  };

  const opcoesDoMembro = (m: MembroDoGrupo) => {
    if (m.user_id === userId || m.dono || !souAdmin) return;
    const botoes: { text: string; style?: 'cancel' | 'destructive'; onPress?: () => void }[] = [];
    if (souDono) {
      botoes.push({
        text: m.admin ? t('grupoConversa.tirarAdmin') : t('grupoConversa.tornarAdmin'),
        onPress: async () => {
          if (!(await definirAdmin(conversaId, m.user_id, !m.admin))) { Alert.alert(t('common.erro'), t('conversas.erroSemAcesso')); return; }
          carregar();
        },
      });
    }
    botoes.push({ text: t('grupoConversa.remover'), style: 'destructive', onPress: () => remover(m) });
    botoes.push({ text: t('common.cancelar'), style: 'cancel' });
    Alert.alert(m.nome, undefined, botoes);
  };
  const ids = useMemo(() => new Set(membros.map(m => m.user_id)), [membros]);

  const carregar = async () => {
    const l = await membrosDoGrupo(conversaId);
    setMembros(l);
    setCarregando(false);
    return l;
  };

  useEffect(() => {
    if (!visivel) return;
    setCarregando(true);
    setNomeAtual(nome);
    setEditandoNome(false);
    setAdicionando(false);
    setEditandoDescr(false);
    carregar();
    lerDados();
  }, [visivel, conversaId]);

  const salvarNome = async () => {
    const n = nomeTexto.trim();
    if (!n) { Alert.alert(t('grupoConversa.dados'), t('grupoConversa.erroNome')); return; }
    setOcupado(true);
    const ok = await renomearGrupo(conversaId, n);
    setOcupado(false);
    if (!ok) { Alert.alert(t('common.erro'), t('conversas.erroSemAcesso')); return; }
    setNomeAtual(n);
    setEditandoNome(false);
    onMudou(n, membros.length);
  };

  const remover = (m: MembroDoGrupo) => {
    setTimeout(() => Alert.alert(t('grupoConversa.removerTitulo'), t('grupoConversa.removerTexto', { nome: m.nome }), [
      { text: t('common.cancelar'), style: 'cancel' },
      {
        text: t('grupoConversa.remover'), style: 'destructive', onPress: async () => {
          if (!(await removerDoGrupo(conversaId, m.user_id))) { Alert.alert(t('common.erro'), t('conversas.erroSemAcesso')); return; }
          const l = await carregar();
          onMudou(nomeAtual, l.length);
        },
      },
    ]), 300);
  };

  const confirmarAdicionar = async () => {
    if (marcados.size === 0) { setAdicionando(false); return; }
    setOcupado(true);
    const n = await adicionarAoGrupo(conversaId, [...marcados.keys()]);
    setOcupado(false);
    if (n < 0) { Alert.alert(t('common.erro'), t('conversas.erroSemAcesso')); return; }
    setAdicionando(false);
    setMarcados(new Map());
    const l = await carregar();
    onMudou(nomeAtual, l.length);
  };

  const sair = () => {
    Alert.alert(t('grupoConversa.sairTitulo'), souDono ? t('grupoConversa.sairTextoDono') : t('grupoConversa.sairTexto'), [
      { text: t('common.cancelar'), style: 'cancel' },
      {
        text: t('grupoConversa.sair'), style: 'destructive', onPress: async () => {
          if (!(await sairDoGrupo(conversaId))) { Alert.alert(t('common.erro'), t('conversas.erroSemAcesso')); return; }
          onSaiu();
        },
      },
    ]);
  };

  const apagar = () => {
    Alert.alert(t('grupoConversa.apagarTitulo'), t('grupoConversa.apagarTexto', { nome: nomeAtual }), [
      { text: t('common.cancelar'), style: 'cancel' },
      {
        text: t('grupoConversa.apagar'), style: 'destructive', onPress: async () => {
          if (!(await apagarGrupo(conversaId))) { Alert.alert(t('common.erro'), t('conversas.erroSemAcesso')); return; }
          onSaiu();
        },
      },
    ]);
  };

  if (adicionando) {
    return (
      <Modal visible={visivel} animationType="slide" onRequestClose={() => setAdicionando(false)}>
        <View style={s.tela}>
          <Topo titulo={t('grupoConversa.adicionar')} onVoltar={() => setAdicionando(false)} s={s} />
          <EscolherMembros
            marcados={marcados}
            esconder={ids}
            onAlternar={m => setMarcados(prev => {
              const n = new Map(prev);
              if (n.has(m.user_id)) n.delete(m.user_id); else n.set(m.user_id, m.nome);
              return n;
            })}
            s={s}
            C={C}
          />
          <View style={[s.rodape, { paddingBottom: insets.bottom + 12 }]}>
            <TouchableOpacity style={[s.botao, marcados.size === 0 && { opacity: 0.5 }]} onPress={confirmarAdicionar} disabled={ocupado}>
              {ocupado ? <ActivityIndicator color="#fff" /> : (
                <Text style={s.botaoTexto}>{t('grupoConversa.adicionarN', { n: marcados.size })}</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    );
  }

  return (
    <Modal visible={visivel} animationType="slide" onRequestClose={onFechar}>
      <KeyboardAvoidingView style={s.tela} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Topo titulo={t('grupoConversa.dados')} onVoltar={onFechar} s={s} />
        <FlatList
          data={membros}
          keyExtractor={m => m.user_id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: insets.bottom + 30 }}
          ListHeaderComponent={(
            <View>
              <View style={s.cartaoNome}>
                <TouchableOpacity disabled={!souAdmin || ocupado} onPress={trocarFoto} activeOpacity={0.8}>
                  {fotoUrl ? (
                    <Image source={{ uri: fotoUrl }} style={[s.iconeGrupo, { backgroundColor: '#ddd' }]} />
                  ) : (
                    <View style={[s.iconeGrupo]}><Ionicons name="people" size={34} color="#fff" /></View>
                  )}
                  {souAdmin && (
                    <View style={s.fotoCamera}>
                      {ocupado ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="camera" size={14} color="#fff" />}
                    </View>
                  )}
                </TouchableOpacity>
                {editandoNome ? (
                  <View style={{ width: '100%', gap: 10 }}>
                    <TextInput style={s.campo} value={nomeTexto} onChangeText={setNomeTexto} maxLength={NOME_MAX} autoFocus />
                    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                      <TouchableOpacity onPress={() => setEditandoNome(false)} style={s.botaoSec}>
                        <Text style={s.botaoSecTexto}>{t('common.cancelar')}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={salvarNome} style={s.botao} disabled={ocupado}>
                        <Text style={s.botaoTexto}>{t('grupoConversa.salvar')}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  <TouchableOpacity
                    disabled={!souAdmin}
                    onPress={() => { setNomeTexto(nomeAtual); setEditandoNome(true); }}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
                  >
                    <Text style={s.nomeGrupo} numberOfLines={2}>{nomeAtual}</Text>
                    {souAdmin && <Ionicons name="pencil" size={16} color={C.textMuted} />}
                  </TouchableOpacity>
                )}
                <Text style={s.dica}>{t('grupoConversa.subtitulo', { n: membros.length })}</Text>
                {editandoDescr ? (
                  <View style={{ width: '100%', gap: 8 }}>
                    <TextInput style={[s.campo, { minHeight: 80 }]} value={descrTexto} onChangeText={setDescrTexto}
                      placeholder={t('grupoConversa.descricaoPlaceholder')} placeholderTextColor={C.textDim} multiline maxLength={500} autoFocus />
                    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                      <TouchableOpacity onPress={() => setEditandoDescr(false)} style={s.botaoSec}>
                        <Text style={s.botaoSecTexto}>{t('common.cancelar')}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={salvarDescricao} style={s.botao} disabled={ocupado}>
                        <Text style={s.botaoTexto}>{t('grupoConversa.salvar')}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : dados?.descricao ? (
                  <TouchableOpacity disabled={!souAdmin} onPress={() => { setDescrTexto(dados.descricao ?? ''); setEditandoDescr(true); }}>
                    <Text style={[s.descricao, { color: C.text }]}>{dados.descricao}</Text>
                  </TouchableOpacity>
                ) : souAdmin ? (
                  <TouchableOpacity onPress={() => { setDescrTexto(''); setEditandoDescr(true); }}>
                    <Text style={[s.dica, { color: COR, fontWeight: '700' }]}>{t('grupoConversa.adicionarDescricao')}</Text>
                  </TouchableOpacity>
                ) : null}
                <Text style={[s.dica, { textAlign: 'center' }]}>{t('grupoConversa.aviso')}</Text>
              </View>
              {souAdmin && (
                <View style={s.linha}>
                  <Ionicons name="megaphone-outline" size={22} color={C.text} />
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={s.nome}>{t('grupoConversa.soAdmins')}</Text>
                    <Text style={s.dicaLinha}>{t('grupoConversa.soAdminsSub')}</Text>
                  </View>
                  <Switch value={!!dados?.so_admins} onValueChange={alternarSoAdmins} trackColor={{ true: COR, false: undefined }} />
                </View>
              )}
              {souAdmin && (
                <TouchableOpacity style={s.linha} onPress={() => { setMarcados(new Map()); setAdicionando(true); }}>
                  <View style={[s.iconeAcao]}><Ionicons name="person-add" size={18} color="#fff" /></View>
                  <Text style={[s.nome, { flex: 1, marginLeft: 12, color: COR }]}>{t('grupoConversa.adicionar')}</Text>
                </TouchableOpacity>
              )}
              {carregando && <ActivityIndicator color={COR} style={{ marginTop: 16 }} />}
            </View>
          )}
          renderItem={({ item: m }) => (
            <TouchableOpacity style={s.linha} activeOpacity={0.7}
              disabled={!souAdmin || m.user_id === userId || m.dono} onPress={() => opcoesDoMembro(m)}>
              <Avatar nome={m.nome} foto={m.foto} />
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={s.nome} numberOfLines={1}>{m.user_id === userId ? t('conversas.voce') : m.nome}</Text>
                {m.dono ? <Text style={s.selo}>{t('grupoConversa.dono')}</Text>
                  : m.admin ? <Text style={s.selo}>{t('grupoConversa.admin')}</Text> : null}
              </View>
              {souAdmin && m.user_id !== userId && !m.dono && (
                <Ionicons name="ellipsis-vertical" size={18} color={C.textMuted} />
              )}
            </TouchableOpacity>
          )}
          ListFooterComponent={carregando ? null : (
            <View style={{ marginTop: 18 }}>
              <TouchableOpacity style={s.linha} onPress={sair}>
                <Ionicons name="exit-outline" size={22} color="#C0392B" />
                <Text style={[s.nome, { marginLeft: 12, color: '#C0392B' }]}>{t('grupoConversa.sair')}</Text>
              </TouchableOpacity>
              {souDono && (
                <TouchableOpacity style={s.linha} onPress={apagar}>
                  <Ionicons name="trash-outline" size={22} color="#C0392B" />
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={[s.nome, { color: '#C0392B' }]}>{t('grupoConversa.apagar')}</Text>
                    <Text style={s.dicaLinha}>{t('grupoConversa.apagarSub')}</Text>
                  </View>
                </TouchableOpacity>
              )}
            </View>
          )}
        />
      </KeyboardAvoidingView>
    </Modal>
  );
}

type Estilos = ReturnType<typeof estilos>;

function estilos(C: ThemeColors) {
  return StyleSheet.create({
    tela: { flex: 1, backgroundColor: C.bg },
    header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingBottom: 14, backgroundColor: COR },
    headerTitulo: { flex: 1, fontSize: 18, fontWeight: '800', color: '#fff' },
    headerBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' },
    linha: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
    nome: { fontSize: 15, fontWeight: '700', color: C.text },
    selo: { fontSize: 11.5, fontWeight: '700', color: COR, marginTop: 2 },
    vazioTexto: { fontSize: 14, color: C.textMuted, textAlign: 'center' },
    buscaWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, margin: 12, paddingHorizontal: 12, borderRadius: 12, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border },
    buscaInput: { flex: 1, paddingVertical: 10, fontSize: 15, color: C.text },
    dica: { fontSize: 13, color: C.textMuted, lineHeight: 18, paddingHorizontal: 4 },
    dicaLinha: { fontSize: 12, color: C.textMuted, marginTop: 2 },
    escolhidos: { fontSize: 13, color: COR, fontWeight: '700', paddingHorizontal: 16, paddingTop: 4 },
    rodape: { paddingHorizontal: 16, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border, backgroundColor: C.bg },
    botao: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: COR, borderRadius: 999, paddingVertical: 13, paddingHorizontal: 18 },
    botaoTexto: { color: '#fff', fontWeight: '800', fontSize: 15 },
    botaoSec: { paddingVertical: 11, paddingHorizontal: 18 },
    botaoSecTexto: { color: C.textMuted, fontWeight: '700', fontSize: 14 },
    campo: { borderWidth: 1, borderColor: C.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: C.text, backgroundColor: C.surface },
    cartaoNome: { alignItems: 'center', gap: 8, padding: 20, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
    iconeGrupo: { width: 72, height: 72, borderRadius: 36, backgroundColor: COR, alignItems: 'center', justifyContent: 'center' },
    iconeAcao: { width: 40, height: 40, borderRadius: 20, backgroundColor: COR, alignItems: 'center', justifyContent: 'center' },
    descricao: { fontSize: 14, textAlign: 'center', lineHeight: 20, paddingHorizontal: 8 },
    fotoCamera: { position: 'absolute', right: -2, bottom: -2, width: 26, height: 26, borderRadius: 13, backgroundColor: COR, borderWidth: 2, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
    nomeGrupo: { fontSize: 20, fontWeight: '800', color: C.text, textAlign: 'center' },
  });
}
