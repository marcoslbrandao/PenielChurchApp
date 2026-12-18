// components/ChatCartoes.tsx
//
// Cartões e telas extras dos chats (pedido do Marcos, 03/12/2026), iguais em
// TODOS os chats (Igreja, grupos, Banda, conversas privadas e grupos):
// • CartaoNaBolha — pedido de oração ("Estou orando"), evento com presença
//   (Vou / Talvez / Não vou), versículo ("Abrir na Bíblia") e contato;
// • CriarOracaoModal, CriarEventoModal, EscolherContatoModal;
// • MidiaDoChatModal — mídia, links e documentos da conversa;
// • FavoritasModal — mensagens com estrela.

import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Modal, TextInput, ScrollView, Pressable, ActivityIndicator,
  FlatList, Image, Linking, Platform, KeyboardAvoidingView, useWindowDimensions, Alert, Switch,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../lib/supabase';
import {
  lerCartao, responderCartao, dataCurta, dataISO, linksDoTexto, minhasFavoritas, escolherImagemDoEvento,
  type Cartao, type RespostaCartao, type DadosEvento, type Favorita,
} from '../lib/chatCartoes';
import { deLinha, type FonteChat } from '../lib/chatFonte';
import { urlDaMidia, type MensagemGeral } from '../lib/chatGeral';
import { membrosParaConversa, type MembroParaConversa } from '../lib/conversas';
import { MiniMapa } from './LocalizacaoModais';
import { horaCurta } from '../lib/localizacao';

type Cores = { text: string; textMuted: string; sheetBg: string; chipBg: string; inputBg: string; bubbleOtherBorder: string };

// Oração em amarelo (03/12/2026): o lilás sumia na bolha verde. O botão é
// sempre cheio e com texto escuro, para ler bem em qualquer bolha e tema.
const COR_ORACAO = '#F5C842';
const COR_ORACAO_CLARA = '#FFE9A3';
const TEXTO_ORACAO = '#3A2E00';
const COR_TOPO_ORACAO = '#C99700';
const COR_EVENTO = '#E8590C';

// ── Cartão dentro da bolha ──────────────────────────────────────────────────
export function CartaoNaBolha({ id, cor, corTexto, corSuave, corTrilho, onLongPress, onAbrirVersiculo, onAbrirContato, onVerAgenda, onAbrirMapa }: {
  id: string; cor: string; corTexto: string; corSuave: string; corTrilho: string;
  onLongPress?: () => void;
  /** Versículo: abre a Bíblia do app no trecho. */
  onAbrirVersiculo?: (dados: any) => void;
  /** Contato: abre a conversa privada com a pessoa. */
  onAbrirContato?: (userId: string, nome: string) => void;
  /** Evento ligado à Agenda: abre a tela do evento. */
  onVerAgenda?: (agendaId: string) => void;
  /** Localização: abre o mapa do chat (com quem está ao vivo). */
  onAbrirMapa?: (dados: any, autorId: string) => void;
}) {
  const { t } = useTranslation();
  const [c, setC] = useState<Cartao | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [verNomes, setVerNomes] = useState(false);

  useEffect(() => {
    let vivo = true;
    const ler = () => lerCartao(id).then(r => { if (!vivo) return; if (r) setC(r); else setFalhou(true); });
    ler();
    const canal = supabase
      .channel(`cartao_${id}_${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_cartao_respostas', filter: `cartao_id=eq.${id}` }, ler)
      .subscribe();
    return () => { vivo = false; supabase.removeChannel(canal); };
  }, [id]);

  if (falhou) return null;
  if (!c) return <ActivityIndicator color={corTexto} style={{ margin: 12 }} />;

  const n = (r: RespostaCartao) => c.respostas[r]?.length ?? 0;

  const responder = async (r: RespostaCartao) => {
    if (ocupado) return;
    const nova = c.minha === r ? null : r;
    setOcupado(true);
    // Mostra na hora; o servidor confirma pelo tempo real.
    setC(prev => {
      if (!prev) return prev;
      const resp = { ...prev.respostas };
      if (prev.minha) resp[prev.minha] = (resp[prev.minha] ?? []).slice(0, -1);
      if (nova) resp[nova] = [...(resp[nova] ?? []), t('chatGeral.voce')];
      return { ...prev, minha: nova, respostas: resp };
    });
    await responderCartao(id, nova);
    setOcupado(false);
    lerCartao(id).then(r2 => r2 && setC(r2));
  };

  const rotulo = (txt: string, icone: string, corR: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Ionicons name={icone as any} size={14} color={corR} />
      <Text style={{ color: corR, fontSize: 11.5, fontWeight: '800', letterSpacing: 0.8 }}>{txt}</Text>
    </View>
  );

  // ── Pedido de oração ──
  if (c.tipo === 'oracao') {
    const orando = c.minha === 'orando';
    const total = n('orando');
    return (
      <Pressable onLongPress={onLongPress} delayLongPress={300} style={{ minWidth: 230, gap: 8, paddingVertical: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="heart" size={14} color={COR_ORACAO} />
          <Text style={{ color: corTexto, fontSize: 11.5, fontWeight: '800', letterSpacing: 0.8 }}>{t('cartoes.pedidoDeOracao').toUpperCase()}</Text>
        </View>
        <Text style={{ color: corTexto, fontSize: 15, lineHeight: 21 }}>{c.dados.pedido}</Text>
        <TouchableOpacity onPress={() => responder('orando')} onLongPress={onLongPress} activeOpacity={0.8}
          style={[st.botaoCheio, { backgroundColor: orando ? COR_ORACAO : COR_ORACAO_CLARA, borderColor: COR_ORACAO }]}>
          <Text style={{ fontSize: 16 }}>🙏</Text>
          <Text style={{ color: TEXTO_ORACAO, fontWeight: '800', fontSize: 14 }}>
            {orando ? t('cartoes.voceEstaOrando') : t('cartoes.estouOrando')}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setVerNomes(true)} disabled={total === 0} style={{ alignSelf: 'center', paddingVertical: 2 }}>
          <Text style={{ color: total === 0 ? corSuave : cor, fontWeight: '700', fontSize: 12.5 }}>
            {total === 0 ? t('cartoes.ninguemOrandoAinda') : t('cartoes.pessoasOrando', { count: total })}
          </Text>
        </TouchableOpacity>
        <NomesModal visivel={verNomes} titulo={`🙏 ${t('cartoes.pedidoDeOracao')}`} cor={cor} onFechar={() => setVerNomes(false)}
          grupos={[{ rotulo: t('cartoes.orando'), nomes: c.respostas.orando ?? [] }]} />
      </Pressable>
    );
  }

  // ── Evento com presença ──
  if (c.tipo === 'evento') {
    const d = c.dados as DadosEvento;
    const opcoes: { r: RespostaCartao; txt: string; icone: string }[] = [
      { r: 'vou', txt: t('cartoes.vou'), icone: 'checkmark-circle' },
      { r: 'talvez', txt: t('cartoes.talvez'), icone: 'help-circle' },
      { r: 'nao', txt: t('cartoes.naoVou'), icone: 'close-circle' },
    ];
    const total = n('vou') + n('talvez') + n('nao');
    return (
      <Pressable onLongPress={onLongPress} delayLongPress={300} style={{ width: 260, gap: 7, paddingVertical: 2 }}>
        {/* Capa do evento (eventos dos grupos, 10/12/2026). */}
        {!!d.imagem && (
          <Image source={{ uri: d.imagem }} style={{ width: '100%', aspectRatio: 2, borderRadius: 10 }} resizeMode="cover" />
        )}
        {rotulo(t('cartoes.evento').toUpperCase(), 'calendar', COR_EVENTO)}
        <Text style={{ color: corTexto, fontSize: 16, fontWeight: '800' }}>{d.titulo}</Text>
        {(!!d.data || !!d.hora) && (
          <View style={st.linhaInfo}>
            <Ionicons name="time-outline" size={14} color={corSuave} />
            <Text style={{ color: corTexto, fontSize: 13.5 }}>{[d.data ? dataCurta(d.data) : null, d.hora].filter(Boolean).join(' · ')}</Text>
          </View>
        )}
        {!!d.local && (
          <View style={st.linhaInfo}>
            <Ionicons name="location-outline" size={14} color={corSuave} />
            <Text style={{ color: corTexto, fontSize: 13.5, flexShrink: 1 }}>{d.local}</Text>
          </View>
        )}
        {/* Um botão por linha, largura toda (03/12/2026): lado a lado os três
            ficavam espremidos e "Talvez" encostava em "Não vou". */}
        <View style={{ gap: 6, marginTop: 4 }}>
          {opcoes.map(o => {
            const minha = c.minha === o.r;
            return (
              <TouchableOpacity key={o.r} onPress={() => responder(o.r)} onLongPress={onLongPress} activeOpacity={0.8}
                style={[st.botaoEvento, { borderColor: minha ? COR_EVENTO : corTrilho, backgroundColor: minha ? COR_EVENTO : 'transparent' }]}>
                {/* Cor fixa (laranja + branco), não a do chat: na minha bolha de grupo a
                    cor do chat é branca e o botão marcado sumia (branco no branco). */}
                <Ionicons name={o.icone as any} size={19} color={minha ? '#fff' : corTexto} />
                <Text style={{ flex: 1, color: minha ? '#fff' : corTexto, fontSize: 14.5, fontWeight: '700' }} numberOfLines={1}>{o.txt}</Text>
                <Text style={{ color: minha ? '#fff' : corSuave, fontSize: 14, fontWeight: '800' }}>{n(o.r)}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 18 }}>
          <TouchableOpacity onPress={() => setVerNomes(true)} disabled={total === 0} style={{ paddingVertical: 2 }}>
            <Text style={{ color: total === 0 ? corSuave : cor, fontWeight: '700', fontSize: 12.5 }}>
              {total === 0 ? t('cartoes.ninguemRespondeu') : t('cartoes.verRespostas')}
            </Text>
          </TouchableOpacity>
          {!!d.agenda_id && !!onVerAgenda && (
            <TouchableOpacity onPress={() => onVerAgenda(d.agenda_id!)} style={{ paddingVertical: 2 }}>
              <Text style={{ color: cor, fontWeight: '700', fontSize: 12.5 }}>{t('cartoes.verNaAgenda')}</Text>
            </TouchableOpacity>
          )}
        </View>
        <NomesModal visivel={verNomes} titulo={`📅 ${d.titulo}`} cor={cor} onFechar={() => setVerNomes(false)}
          grupos={opcoes.map(o => ({ rotulo: o.txt, nomes: c.respostas[o.r] ?? [] }))} />
      </Pressable>
    );
  }

  // ── Versículo ──
  if (c.tipo === 'versiculo') {
    return (
      <Pressable onLongPress={onLongPress} delayLongPress={300} style={{ minWidth: 230, gap: 8, paddingVertical: 2 }}>
        {rotulo(t('cartoes.versiculo').toUpperCase(), 'book', '#C9A227')}
        <View style={{ borderLeftWidth: 3, borderLeftColor: '#C9A227', paddingLeft: 10 }}>
          <Text style={{ color: corTexto, fontSize: 15, lineHeight: 22, fontStyle: 'italic' }}>{c.dados.texto}</Text>
        </View>
        <Text style={{ color: corTexto, fontWeight: '800', fontSize: 13.5 }}>
          {c.dados.ref}{c.dados.versao ? <Text style={{ color: corSuave, fontWeight: '600' }}>{` · ${c.dados.versao}`}</Text> : null}
        </Text>
        {!!onAbrirVersiculo && !!c.dados.livro && (
          <TouchableOpacity onPress={() => onAbrirVersiculo(c.dados)} onLongPress={onLongPress}
            style={[st.botaoCheio, { borderColor: cor, backgroundColor: 'transparent' }]}>
            <Ionicons name="book-outline" size={16} color={cor} />
            <Text style={{ color: cor, fontWeight: '800', fontSize: 14 }}>{t('cartoes.abrirNaBiblia')}</Text>
          </TouchableOpacity>
        )}
      </Pressable>
    );
  }

  // ── Localização (1.8.0) ──
  if (c.tipo === 'localizacao') {
    const aoVivo = !!c.dados.ao_vivo;
    const ativo = aoVivo && !!c.dados.ate && new Date(c.dados.ate).getTime() > Date.now();
    return (
      <Pressable onPress={() => onAbrirMapa?.(c.dados, c.autor_id)} onLongPress={onLongPress} delayLongPress={300} style={{ gap: 8, paddingVertical: 2 }}>
        {onAbrirMapa ? <MiniMapa lat={c.dados.lat} lng={c.dados.lng} cor={cor} /> : null}
        {rotulo(aoVivo ? t('localizacao.aoVivoCurto').toUpperCase() : t('localizacao.tituloCurto').toUpperCase(), aoVivo ? 'radio' : 'location', ativo || !aoVivo ? cor : corSuave)}
        <Text style={{ color: corTexto, fontSize: 14 }} numberOfLines={2}>
          {aoVivo
            ? (ativo ? t('localizacao.ate', { h: horaCurta(c.dados.ate) }) : t('localizacao.encerrada'))
            : (c.dados.endereco ?? `${Number(c.dados.lat).toFixed(5)}, ${Number(c.dados.lng).toFixed(5)}`)}
        </Text>
        {!!onAbrirMapa && (
          <View style={[st.botaoCheio, { borderColor: cor, backgroundColor: 'transparent' }]}>
            <Ionicons name="map-outline" size={16} color={cor} />
            <Text style={{ color: cor, fontWeight: '800', fontSize: 14 }}>{t('localizacao.verNoMapa')}</Text>
          </View>
        )}
      </Pressable>
    );
  }

  // ── Contato ──
  return (
    <Pressable onLongPress={onLongPress} delayLongPress={300} style={{ minWidth: 220, gap: 8, paddingVertical: 2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={[st.avatar, { backgroundColor: cor }]}>
          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 17 }}>{(c.dados.nome ?? '?').trim().charAt(0).toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: corTexto, fontWeight: '800', fontSize: 15 }} numberOfLines={1}>{c.dados.nome}</Text>
          <Text style={{ color: corSuave, fontSize: 12 }}>{t('cartoes.contatoDaIgreja')}</Text>
        </View>
      </View>
      {!!onAbrirContato && (
        <TouchableOpacity onPress={() => onAbrirContato(c.dados.user_id, c.dados.nome)} onLongPress={onLongPress}
          style={[st.botaoCheio, { borderColor: cor, backgroundColor: 'transparent' }]}>
          <Ionicons name="chatbubble-ellipses-outline" size={16} color={cor} />
          <Text style={{ color: cor, fontWeight: '800', fontSize: 14 }}>{t('cartoes.mandarMensagem')}</Text>
        </TouchableOpacity>
      )}
    </Pressable>
  );
}

function NomesModal({ visivel, titulo, cor, grupos, onFechar }: {
  visivel: boolean; titulo: string; cor: string; grupos: { rotulo: string; nomes: string[] }[]; onFechar: () => void;
}) {
  return (
    <Modal visible={visivel} transparent animationType="fade" onRequestClose={onFechar}>
      <Pressable style={st.fundo} onPress={onFechar}>
        <Pressable style={st.cartaoBranco} onPress={() => {}}>
          <Text style={st.tituloEscuro} numberOfLines={2}>{titulo}</Text>
          <ScrollView style={{ maxHeight: 420 }}>
            {grupos.map((g, i) => (
              <View key={i} style={{ paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#ddd' }}>
                <Text style={{ fontWeight: '800', color: '#111' }}>{g.rotulo} · {g.nomes.length}</Text>
                {g.nomes.length > 0 && <Text style={{ color: '#555', marginTop: 3 }}>{g.nomes.join(', ')}</Text>}
              </View>
            ))}
          </ScrollView>
          <TouchableOpacity onPress={onFechar} style={{ alignSelf: 'flex-end', padding: 10 }}>
            <Text style={{ color: cor, fontWeight: '800' }}>OK</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

// ── Topo das telas cheias ───────────────────────────────────────────────────
function Topo({ titulo, cor, onFechar, direita }: { titulo: string; cor: string; onFechar: () => void; direita?: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[st.topo, { paddingTop: insets.top + 12, backgroundColor: cor }]}>
      <TouchableOpacity onPress={onFechar} hitSlop={10}><Ionicons name="close" size={24} color="#fff" /></TouchableOpacity>
      <Text style={st.topoTitulo} numberOfLines={1}>{titulo}</Text>
      <View style={{ minWidth: 24, alignItems: 'flex-end' }}>{direita}</View>
    </View>
  );
}

// ── Criar pedido de oração ──────────────────────────────────────────────────
export function CriarOracaoModal({ visivel, cor, C, onFechar, onCriar }: {
  visivel: boolean; cor: string; C: Cores; onFechar: () => void; onCriar: (pedido: string) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [pedido, setPedido] = useState('');
  const [enviando, setEnviando] = useState(false);
  useEffect(() => { if (visivel) setPedido(''); }, [visivel]);
  const pode = pedido.trim().length > 0 && !enviando;
  const criar = async () => {
    if (!pode) return;
    setEnviando(true);
    const ok = await onCriar(pedido.trim());
    setEnviando(false);
    if (ok) onFechar();
  };
  return (
    <Modal visible={visivel} animationType="slide" onRequestClose={onFechar}>
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.sheetBg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Topo titulo={t('cartoes.pedidoDeOracao')} cor={COR_TOPO_ORACAO} onFechar={onFechar} direita={
          <TouchableOpacity onPress={criar} disabled={!pode} hitSlop={10}>
            {enviando ? <ActivityIndicator color="#fff" /> : <Ionicons name="send" size={22} color={pode ? '#fff' : 'rgba(255,255,255,0.45)'} />}
          </TouchableOpacity>
        } />
        <ScrollView contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: insets.bottom + 30 }} keyboardShouldPersistTaps="handled">
          <Text style={{ color: C.textMuted, fontSize: 13.5, lineHeight: 19 }}>{t('cartoes.oracaoExplicacao')}</Text>
          <TextInput
            style={[st.campo, { backgroundColor: C.inputBg, color: C.text, minHeight: 120, textAlignVertical: 'top' }]}
            placeholder={t('cartoes.oracaoPlaceholder')}
            placeholderTextColor={C.textMuted}
            value={pedido}
            onChangeText={setPedido}
            maxLength={1000}
            multiline
            autoFocus
          />
          <Text style={{ color: C.textMuted, fontSize: 12.5, lineHeight: 18 }}>{t('cartoes.oracaoDica')}</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ── Criar evento ────────────────────────────────────────────────────────────
type EventoAgenda = { id: string; nome: string; data: string | null; horario: string | null; local: string | null };

export type ExtraEvento = { imagemLocal: string | null; naAgenda: boolean };

export function CriarEventoModal({ visivel, cor, C, onFechar, onCriar, podeAgenda }: {
  visivel: boolean; cor: string; C: Cores; onFechar: () => void;
  onCriar: (d: DadosEvento, extra: ExtraEvento) => Promise<boolean>;
  /** Líder/admin no chat de um grupo: pode pôr o evento também na Agenda (10/12/2026). */
  podeAgenda?: boolean;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [titulo, setTitulo] = useState('');
  const [data, setData] = useState('');
  const [hora, setHora] = useState('');
  const [local, setLocal] = useState('');
  const [agendaId, setAgendaId] = useState<string | null>(null);
  const [agenda, setAgenda] = useState<EventoAgenda[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [imagemLocal, setImagemLocal] = useState<string | null>(null);
  const [naAgenda, setNaAgenda] = useState(true);

  useEffect(() => {
    if (!visivel) return;
    setTitulo(''); setData(''); setHora(''); setLocal(''); setAgendaId(null);
    setImagemLocal(null); setNaAgenda(true);
    const hoje = new Date();
    const iso = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
    supabase.from('agenda_eventos').select('id, nome, data, horario, local').eq('recorrente', false).gte('data', iso)
      .order('data', { ascending: true }).limit(8)
      .then(({ data: ev }) => setAgenda((ev ?? []) as EventoAgenda[]));
  }, [visivel]);

  // Digitando a data: 03122026 → 03/12/2026.
  const mudarData = (v: string) => {
    const d = v.replace(/\D/g, '').slice(0, 8);
    setData(d.length > 4 ? `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}` : d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d);
  };
  const dataOk = !data.trim() || !!dataISO(data);
  // Na Agenda o evento precisa de data (evento já escolhido da Agenda não cria outro).
  const vaiParaAgenda = !!podeAgenda && naAgenda && !agendaId;
  const pode = titulo.trim().length > 0 && dataOk && (!vaiParaAgenda || !!dataISO(data)) && !enviando;

  const escolherImagem = async () => {
    const r = await escolherImagemDoEvento();
    if (r === 'sem_permissao') Alert.alert(t('cartoes.imagemEvento'), t('cartoes.semPermissaoFotos'));
    else if (r) setImagemLocal(r);
  };

  const usarDaAgenda = (e: EventoAgenda) => {
    setTitulo(e.nome);
    setData(e.data ? dataCurta(e.data) : '');
    setHora(e.horario ?? '');
    setLocal(e.local ?? '');
    setAgendaId(e.id);
  };

  const criar = async () => {
    if (!pode) return;
    setEnviando(true);
    const ok = await onCriar({
      titulo: titulo.trim(), data: data.trim() ? dataISO(data) ?? undefined : undefined,
      hora: hora.trim() || undefined, local: local.trim() || undefined, agenda_id: agendaId ?? undefined,
    }, { imagemLocal, naAgenda: vaiParaAgenda });
    setEnviando(false);
    if (ok) onFechar();
  };

  return (
    <Modal visible={visivel} animationType="slide" onRequestClose={onFechar}>
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.sheetBg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Topo titulo={t('cartoes.novoEvento')} cor={COR_EVENTO} onFechar={onFechar} direita={
          <TouchableOpacity onPress={criar} disabled={!pode} hitSlop={10}>
            {enviando ? <ActivityIndicator color="#fff" /> : <Ionicons name="send" size={22} color={pode ? '#fff' : 'rgba(255,255,255,0.45)'} />}
          </TouchableOpacity>
        } />
        <ScrollView contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: insets.bottom + 30 }} keyboardShouldPersistTaps="handled">
          {agenda.length > 0 && (
            <>
              <Text style={[st.rotulo, { color: C.textMuted }]}>{t('cartoes.daAgenda')}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {agenda.map(e => (
                  <TouchableOpacity key={e.id} onPress={() => usarDaAgenda(e)}
                    style={[st.chipAgenda, { backgroundColor: agendaId === e.id ? COR_EVENTO : C.chipBg }]}>
                    <Text style={{ color: agendaId === e.id ? '#fff' : C.text, fontWeight: '700', fontSize: 13 }} numberOfLines={1}>{e.nome}</Text>
                    {!!e.data && <Text style={{ color: agendaId === e.id ? '#fff' : C.textMuted, fontSize: 11.5 }}>{dataCurta(e.data)}</Text>}
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <Text style={[st.rotulo, { color: C.textMuted, marginTop: 8 }]}>{t('cartoes.ouEscreva')}</Text>
            </>
          )}
          <TextInput style={[st.campo, { backgroundColor: C.inputBg, color: C.text }]} placeholder={t('cartoes.tituloEvento')}
            placeholderTextColor={C.textMuted} value={titulo} onChangeText={v => { setTitulo(v); setAgendaId(null); }} maxLength={120} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TextInput style={[st.campo, { flex: 1, backgroundColor: C.inputBg, color: C.text }, !dataOk && { borderWidth: 1, borderColor: '#E84B1A' }]}
              placeholder="DD/MM/AAAA" placeholderTextColor={C.textMuted} value={data} onChangeText={mudarData}
              keyboardType="number-pad" maxLength={10} />
            <TextInput style={[st.campo, { flex: 1, backgroundColor: C.inputBg, color: C.text }]} placeholder={t('cartoes.horaPlaceholder')}
              placeholderTextColor={C.textMuted} value={hora} onChangeText={setHora} maxLength={20} />
          </View>
          <TextInput style={[st.campo, { backgroundColor: C.inputBg, color: C.text }]} placeholder={t('cartoes.localPlaceholder')}
            placeholderTextColor={C.textMuted} value={local} onChangeText={setLocal} maxLength={200} />
          {/* Imagem do evento (10/12/2026) */}
          {imagemLocal ? (
            <View style={{ gap: 8 }}>
              <Image source={{ uri: imagemLocal }} style={{ width: '100%', aspectRatio: 2, borderRadius: 12 }} resizeMode="cover" />
              <View style={{ flexDirection: 'row', gap: 18 }}>
                <TouchableOpacity onPress={escolherImagem}><Text style={{ color: COR_EVENTO, fontWeight: '700' }}>{t('cartoes.trocarImagem')}</Text></TouchableOpacity>
                <TouchableOpacity onPress={() => setImagemLocal(null)}><Text style={{ color: C.textMuted, fontWeight: '700' }}>{t('cartoes.tirarImagem')}</Text></TouchableOpacity>
              </View>
            </View>
          ) : (
            <TouchableOpacity onPress={escolherImagem}
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1.5, borderStyle: 'dashed', borderColor: COR_EVENTO, borderRadius: 12, paddingVertical: 16 }}>
              <Ionicons name="image-outline" size={20} color={COR_EVENTO} />
              <Text style={{ color: COR_EVENTO, fontWeight: '700' }}>{t('cartoes.adicionarImagem')}</Text>
            </TouchableOpacity>
          )}
          {podeAgenda && !agendaId && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.text, fontWeight: '700', fontSize: 14 }}>{t('cartoes.naAgenda')}</Text>
                <Text style={{ color: C.textMuted, fontSize: 12, lineHeight: 17, marginTop: 2 }}>{t('cartoes.naAgendaSub')}</Text>
              </View>
              <Switch value={naAgenda} onValueChange={setNaAgenda} trackColor={{ true: COR_EVENTO, false: C.inputBg }} />
            </View>
          )}
          <Text style={{ color: C.textMuted, fontSize: 12.5, lineHeight: 18 }}>{t('cartoes.eventoDica')}</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ── Escolher um membro para enviar como contato ─────────────────────────────
export function EscolherContatoModal({ visivel, cor, C, onFechar, onEscolher }: {
  visivel: boolean; cor: string; C: Cores; onFechar: () => void; onEscolher: (m: MembroParaConversa) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [busca, setBusca] = useState('');
  const [lista, setLista] = useState<MembroParaConversa[] | null>(null);
  const [enviando, setEnviando] = useState<string | null>(null);
  useEffect(() => { if (visivel) setBusca(''); }, [visivel]);
  useEffect(() => {
    if (!visivel) return;
    const id = setTimeout(() => membrosParaConversa(busca.trim()).then(setLista), busca ? 300 : 0);
    return () => clearTimeout(id);
  }, [busca, visivel]);
  return (
    <Modal visible={visivel} transparent animationType="slide" onRequestClose={onFechar}>
      <View style={st.fundoBaixo}>
        <View style={[st.folha, { backgroundColor: C.sheetBg, paddingBottom: insets.bottom + 12 }]}>
          <View style={st.folhaTopo}>
            <Text style={[st.folhaTitulo, { color: C.text }]}>{t('cartoes.enviarContato')}</Text>
            <TouchableOpacity onPress={onFechar} hitSlop={10}><Ionicons name="close" size={22} color={C.textMuted} /></TouchableOpacity>
          </View>
          <View style={[st.busca, { backgroundColor: C.inputBg }]}>
            <Ionicons name="search" size={16} color={C.textMuted} />
            <TextInput style={{ flex: 1, paddingVertical: 9, fontSize: 15, color: C.text }} placeholder={t('encaminhar.buscar')}
              placeholderTextColor={C.textMuted} value={busca} onChangeText={setBusca} autoCorrect={false} />
          </View>
          {!lista ? <ActivityIndicator color={cor} style={{ marginVertical: 30 }} /> : (
            <FlatList
              data={lista}
              keyExtractor={m => m.user_id}
              style={{ maxHeight: 420 }}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item: m }) => (
                <TouchableOpacity style={[st.linha, { borderBottomColor: C.bubbleOtherBorder }]} disabled={!!enviando}
                  onPress={async () => { setEnviando(m.user_id); const ok = await onEscolher(m); setEnviando(null); if (ok) onFechar(); }}>
                  <View style={[st.avatarPeq, { backgroundColor: cor }]}>
                    <Text style={{ color: '#fff', fontWeight: '800' }}>{m.nome.trim().charAt(0).toUpperCase()}</Text>
                  </View>
                  <Text style={{ flex: 1, color: C.text, fontSize: 15, fontWeight: '600' }} numberOfLines={1}>{m.nome}</Text>
                  {enviando === m.user_id ? <ActivityIndicator color={cor} /> : <Ionicons name="send" size={17} color={cor} />}
                </TouchableOpacity>
              )}
            />
          )}
        </View>
      </View>
    </Modal>
  );
}

// ── Mídia, links e documentos da conversa ───────────────────────────────────
type AbaMidia = 'midia' | 'links' | 'docs';

export function MidiaDoChatModal({ visivel, fonte, cor, C, onFechar, onIrPara }: {
  visivel: boolean; fonte: FonteChat; cor: string; C: Cores; onFechar: () => void; onIrPara: (id: string) => void;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [aba, setAba] = useState<AbaMidia>('midia');
  const [msgs, setMsgs] = useState<MensagemGeral[] | null>(null);

  useEffect(() => {
    if (!visivel) return;
    setMsgs(null);
    let q = supabase.from(fonte.tabela).select('*');
    if (fonte.grupo) q = q.eq('grupo', fonte.grupo);
    if (fonte.conversa) q = q.eq('conversa_id', fonte.conversa);
    q.order('created_at', { ascending: false }).limit(800).then(({ data }) => {
      setMsgs(((data ?? []) as any[]).map(r => deLinha(fonte, r)));
    });
  }, [visivel, fonte]);

  const midia = useMemo(() => (msgs ?? []).filter(m => (m.tipo === 'imagem' || m.tipo === 'video') && !!m.midia_path), [msgs]);
  const links = useMemo(() => (msgs ?? []).flatMap(m => (m.tipo === 'texto' ? linksDoTexto(m.texto).map(url => ({ url, m })) : [])), [msgs]);
  const docs = useMemo(() => (msgs ?? []).filter(m => m.tipo === 'arquivo' && !!m.midia_path), [msgs]);
  const lado = Math.floor((width - 4 * 4) / 3);

  const ir = (id: string) => { onFechar(); setTimeout(() => onIrPara(id), 350); };

  const abas: { id: AbaMidia; txt: string; n: number }[] = [
    { id: 'midia', txt: t('cartoes.midia'), n: midia.length },
    { id: 'links', txt: t('cartoes.links'), n: links.length },
    { id: 'docs', txt: t('cartoes.docs'), n: docs.length },
  ];

  return (
    <Modal visible={visivel} animationType="slide" onRequestClose={onFechar}>
      <View style={{ flex: 1, backgroundColor: C.sheetBg }}>
        <Topo titulo={fonte.titulo} cor={cor} onFechar={onFechar} />
        <View style={[st.abas, { borderBottomColor: C.bubbleOtherBorder }]}>
          {abas.map(a => (
            <TouchableOpacity key={a.id} onPress={() => setAba(a.id)} style={[st.aba, aba === a.id && { borderBottomColor: cor }]}>
              <Text style={{ color: aba === a.id ? cor : C.textMuted, fontWeight: '800', fontSize: 14 }}>{a.txt}{a.n ? ` · ${a.n}` : ''}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {!msgs ? <ActivityIndicator color={cor} style={{ marginTop: 40 }} /> : aba === 'midia' ? (
          <FlatList
            key="grade"
            data={midia}
            numColumns={3}
            keyExtractor={m => m.id}
            contentContainerStyle={{ padding: 2, paddingBottom: insets.bottom + 20 }}
            ListEmptyComponent={<Vazio texto={t('cartoes.semMidia')} C={C} />}
            renderItem={({ item: m }) => (
              <TouchableOpacity onPress={() => ir(m.id)} style={{ margin: 2 }}>
                {m.tipo === 'imagem'
                  ? <Miniatura caminho={m.midia_path!} bucket={fonte.bucket} lado={lado} />
                  : (
                    <View style={{ width: lado, height: lado, backgroundColor: '#111', alignItems: 'center', justifyContent: 'center' }}>
                      <Ionicons name="play-circle" size={36} color="rgba(255,255,255,0.85)" />
                      {!!m.duracao_ms && <Text style={st.duracao}>{Math.floor(m.duracao_ms / 60000)}:{String(Math.round((m.duracao_ms % 60000) / 1000)).padStart(2, '0')}</Text>}
                    </View>
                  )}
              </TouchableOpacity>
            )}
          />
        ) : aba === 'links' ? (
          <FlatList
            key="links"
            data={links}
            keyExtractor={(l, i) => `${l.m.id}-${i}`}
            contentContainerStyle={{ paddingBottom: insets.bottom + 20 }}
            ListEmptyComponent={<Vazio texto={t('cartoes.semLinks')} C={C} />}
            renderItem={({ item: l }) => (
              <TouchableOpacity style={[st.linha, { borderBottomColor: C.bubbleOtherBorder, paddingHorizontal: 16 }]}
                onPress={() => Linking.openURL(l.url).catch(() => {})} onLongPress={() => ir(l.m.id)}>
                <View style={[st.avatarPeq, { backgroundColor: C.chipBg }]}><Ionicons name="link" size={18} color={cor} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: C.text, fontSize: 14 }} numberOfLines={2}>{l.url.replace(/^https?:\/\/(www\.)?/, '')}</Text>
                  <Text style={{ color: C.textMuted, fontSize: 12, marginTop: 2 }}>{l.m.autor_nome} · {dataCurta(l.m.created_at.slice(0, 10))}</Text>
                </View>
              </TouchableOpacity>
            )}
          />
        ) : (
          <FlatList
            key="docs"
            data={docs}
            keyExtractor={m => m.id}
            contentContainerStyle={{ paddingBottom: insets.bottom + 20 }}
            ListEmptyComponent={<Vazio texto={t('cartoes.semDocs')} C={C} />}
            renderItem={({ item: m }) => (
              <TouchableOpacity style={[st.linha, { borderBottomColor: C.bubbleOtherBorder, paddingHorizontal: 16 }]}
                onPress={async () => { try { Linking.openURL(await urlDaMidia(m.midia_path!, fonte.bucket)); } catch { /* sem link */ } }}
                onLongPress={() => ir(m.id)}>
                <View style={[st.avatarPeq, { backgroundColor: C.chipBg }]}>
                  <Ionicons name={(m.midia_mime ?? '').startsWith('audio/') ? 'musical-notes' : 'document-text'} size={18} color={cor} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: C.text, fontSize: 14, fontWeight: '600' }} numberOfLines={2}>{m.midia_nome ?? t('chatGeral.arquivo')}</Text>
                  <Text style={{ color: C.textMuted, fontSize: 12, marginTop: 2 }}>
                    {m.autor_nome} · {dataCurta(m.created_at.slice(0, 10))}{m.midia_tamanho ? ` · ${(m.midia_tamanho / 1024 / 1024).toFixed(1)} MB` : ''}
                  </Text>
                </View>
              </TouchableOpacity>
            )}
          />
        )}
      </View>
    </Modal>
  );
}

function Miniatura({ caminho, bucket, lado }: { caminho: string; bucket: string; lado: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { let vivo = true; urlDaMidia(caminho, bucket).then(u => vivo && setUrl(u)).catch(() => {}); return () => { vivo = false; }; }, [caminho, bucket]);
  return url
    ? <Image source={{ uri: url }} style={{ width: lado, height: lado, backgroundColor: '#222' }} resizeMode="cover" />
    : <View style={{ width: lado, height: lado, backgroundColor: '#222' }} />;
}

function Vazio({ texto, C }: { texto: string; C: Cores }) {
  return <Text style={{ color: C.textMuted, textAlign: 'center', marginTop: 40, paddingHorizontal: 30 }}>{texto}</Text>;
}

// ── Mensagens favoritas (estrela) ───────────────────────────────────────────
export function FavoritasModal({ visivel, chave, cor, C, onFechar, onIrPara, onRemover }: {
  visivel: boolean; chave: string; cor: string; C: Cores; onFechar: () => void;
  onIrPara: (id: string) => void; onRemover: (id: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [lista, setLista] = useState<Favorita[] | null>(null);
  useEffect(() => { if (visivel) { setLista(null); minhasFavoritas(chave).then(setLista); } }, [visivel, chave]);
  return (
    <Modal visible={visivel} animationType="slide" onRequestClose={onFechar}>
      <View style={{ flex: 1, backgroundColor: C.sheetBg }}>
        <Topo titulo={t('cartoes.favoritas')} cor={cor} onFechar={onFechar} />
        {!lista ? <ActivityIndicator color={cor} style={{ marginTop: 40 }} /> : (
          <FlatList
            data={lista}
            keyExtractor={f => f.mensagem_id}
            contentContainerStyle={{ padding: 12, gap: 10, paddingBottom: insets.bottom + 20 }}
            ListEmptyComponent={<Vazio texto={t('cartoes.semFavoritas')} C={C} />}
            renderItem={({ item: f }) => (
              <TouchableOpacity activeOpacity={0.8} onPress={() => { onFechar(); setTimeout(() => onIrPara(f.mensagem_id), 350); }}
                style={[st.favorita, { backgroundColor: C.chipBg }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                  <Ionicons name="star" size={13} color="#F5B800" />
                  <Text style={{ color: cor, fontWeight: '800', fontSize: 13, flex: 1 }} numberOfLines={1}>{f.autor_nome ?? ''}</Text>
                  <Text style={{ color: C.textMuted, fontSize: 11.5 }}>{f.enviada_em ? dataCurta(f.enviada_em.slice(0, 10)) : ''}</Text>
                  <TouchableOpacity hitSlop={10} onPress={async () => { await onRemover(f.mensagem_id); setLista(prev => (prev ?? []).filter(x => x.mensagem_id !== f.mensagem_id)); }}>
                    <Ionicons name="star-outline" size={18} color={C.textMuted} />
                  </TouchableOpacity>
                </View>
                <Text style={{ color: C.text, fontSize: 14.5, lineHeight: 20 }} numberOfLines={8}>{(f.texto ?? '').replace(/\*/g, '')}</Text>
              </TouchableOpacity>
            )}
          />
        )}
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  botaoCheio: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1.5, borderRadius: 22, paddingVertical: 9, paddingHorizontal: 14 },
  botaoEvento: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1.5, borderRadius: 14, paddingVertical: 9, paddingHorizontal: 14 },
  linhaInfo: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  avatar: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  avatarPeq: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  fundo: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 24 },
  fundoBaixo: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  cartaoBranco: { backgroundColor: '#fff', borderRadius: 16, padding: 18 },
  tituloEscuro: { fontSize: 16, fontWeight: '800', color: '#111', marginBottom: 8 },
  topo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 16, paddingBottom: 14 },
  topoTitulo: { flex: 1, color: '#fff', fontSize: 18, fontWeight: '800', textAlign: 'center' },
  rotulo: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 },
  campo: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15.5 },
  chipAgenda: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, maxWidth: 200 },
  folha: { borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 16, paddingTop: 14 },
  folhaTopo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  folhaTitulo: { fontSize: 17, fontWeight: '800' },
  busca: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, paddingHorizontal: 12, marginBottom: 8 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth },
  abas: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  aba: { flex: 1, alignItems: 'center', paddingVertical: 12, borderBottomWidth: 2.5, borderBottomColor: 'transparent' },
  duracao: { position: 'absolute', bottom: 4, right: 6, color: '#fff', fontSize: 11, fontWeight: '700' },
  favorita: { borderRadius: 12, padding: 12 },
});
