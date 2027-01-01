// components/ChatExtras.tsx
//
// Peças dos recursos do WhatsApp nos chats (pedido do Marcos, 01/12/2026):
// • ArrastarParaResponder — puxar a mensagem para o lado responde;
// • EnqueteCartao — a enquete dentro da bolha, com votos ao vivo;
// • CriarEnqueteModal — pergunta, opções e "várias respostas";
// • EncaminharModal — escolher para qual chat mandar;
// • AnexarFolha — o "+" virou uma folha (o Alert do Android só mostra 3
//   botões, e agora são 4 opções: galeria, câmera, arquivo e enquete).

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Modal, TextInput, Switch, ScrollView, Pressable,
  Animated, PanResponder, ActivityIndicator, FlatList, Alert, Platform, KeyboardAvoidingView, Vibration,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../lib/supabase';
import { resultadoEnquete, votarEnquete, type Enquete } from '../lib/chatRecursos';
import { destinosParaEncaminhar, type DestinoEncaminhar } from '../lib/encaminhar';

type Cores = { text: string; textMuted: string; sheetBg: string; chipBg: string; inputBg: string; bubbleOtherBorder: string };

// ── Arrastar para responder ─────────────────────────────────────────────────
export function ArrastarParaResponder({ children, onResponder, cor, ativo = true, paraEsquerda = false }: {
  children: React.ReactNode; onResponder: () => void; cor: string; ativo?: boolean; paraEsquerda?: boolean;
}) {
  // Mais fácil (03/12/2026, "está difícil de arrastar"):
  // • começa com um arrasto curto e não tão reto (antes: 12 px e o dobro do vertical);
  // • a lista não rouba o gesto no meio (antes, um tremido vertical cancelava);
  // • responde ASSIM que passa do ponto (35 px), sem esperar soltar, com um toque leve no Android;
  // • a função de responder fica numa ref: a tela redesenha o tempo todo (digitando…,
  //   online) e recriar o gesto no meio do arrasto o perdia.
  const x = useRef(new Animated.Value(0)).current;
  const disparou = useRef(false);
  const responderRef = useRef(onResponder);
  responderRef.current = onResponder;
  const ativoRef = useRef(ativo);
  ativoRef.current = ativo;
  const LIMITE = 35;
  const sinal = paraEsquerda ? -1 : 1;
  const pan = useMemo(() => {
    const quer = (_e: unknown, g: { dx: number; dy: number }) =>
      ativoRef.current && sinal * g.dx > 8 && Math.abs(g.dx) > Math.abs(g.dy) * 1.2;
    return PanResponder.create({
      onMoveShouldSetPanResponder: quer,
      onMoveShouldSetPanResponderCapture: quer,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: () => { disparou.current = false; },
      onPanResponderMove: (_e, g) => {
        const d = Math.max(0, Math.min(80, sinal * g.dx));
        x.setValue(sinal * d);
        if (d > LIMITE && !disparou.current) {
          disparou.current = true;
          if (Platform.OS === 'android') Vibration.vibrate(12);
          responderRef.current();
        }
      },
      onPanResponderRelease: () => {
        Animated.spring(x, { toValue: 0, useNativeDriver: true, bounciness: 6 }).start();
      },
      onPanResponderTerminate: () => {
        Animated.spring(x, { toValue: 0, useNativeDriver: true }).start();
      },
    });
  }, [sinal, x]);
  const opacidade = x.interpolate({ inputRange: paraEsquerda ? [-LIMITE, 0] : [0, LIMITE], outputRange: paraEsquerda ? [1, 0] : [0, 1], extrapolate: 'clamp' });
  return (
    <View>
      <Animated.View style={[st.iconeResponder, paraEsquerda ? { right: 8 } : { left: 8 }, { opacity: opacidade }]}>
        <Ionicons name="arrow-undo" size={20} color={cor} />
      </Animated.View>
      <Animated.View style={{ transform: [{ translateX: x }] }} {...pan.panHandlers}>
        {children}
      </Animated.View>
    </View>
  );
}

// ── Enquete na bolha ────────────────────────────────────────────────────────
export function EnqueteCartao({ id, cor, corTexto, corSuave, corTrilho, onLongPress }: {
  id: string; cor: string; corTexto: string; corSuave: string; corTrilho: string; onLongPress?: () => void;
}) {
  const { t } = useTranslation();
  const [e, setE] = useState<Enquete | null>(null);
  const [votando, setVotando] = useState(false);
  const [verNomes, setVerNomes] = useState(false);

  useEffect(() => {
    let vivo = true;
    const ler = () => resultadoEnquete(id).then(r => { if (vivo) setE(r); });
    ler();
    const canal = supabase
      .channel(`enquete_${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_enquete_votos', filter: `enquete_id=eq.${id}` }, ler)
      .subscribe();
    return () => { vivo = false; supabase.removeChannel(canal); };
  }, [id]);

  if (!e) return <ActivityIndicator color={corTexto} style={{ margin: 12 }} />;
  const max = Math.max(1, ...e.opcoes.map(o => o.votos));
  const totalVotos = e.opcoes.reduce((s, o) => s + o.votos, 0);

  const votar = async (i: number) => {
    if (votando) return;
    const meus = new Set(e.meus);
    if (e.multipla) { if (meus.has(i)) meus.delete(i); else meus.add(i); }
    else if (meus.has(i)) meus.clear();
    else { meus.clear(); meus.add(i); }
    setVotando(true);
    // Mostra na hora; o servidor confirma pelo tempo real.
    setE(prev => prev ? {
      ...prev, meus: [...meus],
      opcoes: prev.opcoes.map((o, j) => ({ ...o, votos: o.votos + (meus.has(j) ? 1 : 0) - (prev.meus.includes(j) ? 1 : 0) })),
    } : prev);
    await votarEnquete(id, [...meus]);
    setVotando(false);
    resultadoEnquete(id).then(r => r && setE(r));
  };

  return (
    <Pressable onLongPress={onLongPress} delayLongPress={300} style={{ minWidth: 230, gap: 8, paddingVertical: 2 }}>
      <Text style={{ color: corTexto, fontWeight: '800', fontSize: 15 }}>📊 {e.pergunta}</Text>
      <Text style={{ color: corSuave, fontSize: 11.5 }}>
        {e.multipla ? t('enquete.variasRespostas') : t('enquete.umaResposta')}
      </Text>
      {e.opcoes.map((o, i) => {
        const minha = e.meus.includes(i);
        return (
          <TouchableOpacity key={i} onPress={() => votar(i)} onLongPress={onLongPress} activeOpacity={0.7} style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name={minha ? (e.multipla ? 'checkbox' : 'radio-button-on') : (e.multipla ? 'square-outline' : 'radio-button-off')} size={20} color={minha ? cor : corSuave} />
              <Text style={{ color: corTexto, flex: 1, fontSize: 14.5 }}>{o.texto}</Text>
              <Text style={{ color: corSuave, fontSize: 12.5, fontWeight: '700' }}>{o.votos}</Text>
            </View>
            <View style={{ height: 5, borderRadius: 3, backgroundColor: corTrilho, marginLeft: 28, overflow: 'hidden' }}>
              <View style={{ height: 5, borderRadius: 3, width: `${(o.votos / max) * 100}%`, backgroundColor: cor }} />
            </View>
          </TouchableOpacity>
        );
      })}
      <TouchableOpacity onPress={() => setVerNomes(true)} disabled={totalVotos === 0} style={{ alignSelf: 'center', paddingVertical: 4 }}>
        <Text style={{ color: totalVotos === 0 ? corSuave : cor, fontWeight: '700', fontSize: 13 }}>
          {totalVotos === 0 ? t('enquete.nenhumVoto') : t('enquete.verVotos', { n: e.pessoas })}
        </Text>
      </TouchableOpacity>
      <Modal visible={verNomes} transparent animationType="fade" onRequestClose={() => setVerNomes(false)}>
        <View style={st.fundo}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setVerNomes(false)} />
          <View style={[st.cartaoBranco, { maxHeight: '85%' }]}>
            <Text style={st.tituloEscuro}>📊 {e.pergunta}</Text>
            <ScrollView style={{ maxHeight: 420, flexShrink: 1 }}>
              {e.opcoes.map((o, i) => (
                <View key={i} style={{ paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#ddd' }}>
                  <Text style={{ fontWeight: '800', color: '#111' }}>{o.texto} · {o.votos}</Text>
                  {o.nomes.length > 0 && <Text style={{ color: '#555', marginTop: 3 }}>{o.nomes.join(', ')}</Text>}
                </View>
              ))}
            </ScrollView>
            <TouchableOpacity onPress={() => setVerNomes(false)} style={{ alignSelf: 'flex-end', padding: 10 }}>
              <Text style={{ color: cor, fontWeight: '800' }}>OK</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </Pressable>
  );
}

// ── Criar enquete ───────────────────────────────────────────────────────────
export function CriarEnqueteModal({ visivel, cor, C, onFechar, onCriar }: {
  visivel: boolean; cor: string; C: Cores; onFechar: () => void;
  onCriar: (pergunta: string, opcoes: string[], multipla: boolean) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [pergunta, setPergunta] = useState('');
  const [opcoes, setOpcoes] = useState<string[]>(['', '']);
  const [multipla, setMultipla] = useState(false);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => { if (visivel) { setPergunta(''); setOpcoes(['', '']); setMultipla(false); } }, [visivel]);

  const mudar = (i: number, v: string) => setOpcoes(prev => {
    const n = [...prev];
    n[i] = v;
    // Escreveu na última: aparece mais uma (até 12), como no WhatsApp.
    if (i === n.length - 1 && v.trim() && n.length < 12) n.push('');
    return n;
  });

  const validas = opcoes.map(o => o.trim()).filter(Boolean);
  const pode = pergunta.trim().length > 0 && validas.length >= 2 && !enviando;

  const criar = async () => {
    if (!pode) return;
    setEnviando(true);
    const ok = await onCriar(pergunta.trim(), validas, multipla);
    setEnviando(false);
    if (ok) onFechar();
  };

  return (
    <Modal visible={visivel} animationType="slide" onRequestClose={onFechar}>
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.sheetBg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[st.topo, { paddingTop: insets.top + 12, backgroundColor: cor }]}>
          <TouchableOpacity onPress={onFechar} hitSlop={10}><Ionicons name="close" size={24} color="#fff" /></TouchableOpacity>
          <Text style={st.topoTitulo}>{t('enquete.criar')}</Text>
          <TouchableOpacity onPress={criar} disabled={!pode} hitSlop={10}>
            {enviando ? <ActivityIndicator color="#fff" /> : <Ionicons name="send" size={22} color={pode ? '#fff' : 'rgba(255,255,255,0.45)'} />}
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: insets.bottom + 30 }} keyboardShouldPersistTaps="handled">
          <Text style={[st.rotulo, { color: C.textMuted }]}>{t('enquete.pergunta')}</Text>
          <TextInput
            style={[st.campo, { backgroundColor: C.inputBg, color: C.text }]}
            placeholder={t('enquete.perguntaPlaceholder')}
            placeholderTextColor={C.textMuted}
            value={pergunta}
            onChangeText={setPergunta}
            maxLength={300}
            multiline
            autoFocus
          />
          <Text style={[st.rotulo, { color: C.textMuted, marginTop: 8 }]}>{t('enquete.opcoes')}</Text>
          {opcoes.map((o, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <TextInput
                style={[st.campo, { flex: 1, backgroundColor: C.inputBg, color: C.text }]}
                placeholder={t('enquete.opcaoN', { n: i + 1 })}
                placeholderTextColor={C.textMuted}
                value={o}
                onChangeText={v => mudar(i, v)}
                maxLength={100}
              />
              {opcoes.length > 2 && (
                <TouchableOpacity onPress={() => setOpcoes(prev => prev.filter((_, j) => j !== i))} hitSlop={8}>
                  <Ionicons name="close-circle" size={20} color={C.textMuted} />
                </TouchableOpacity>
              )}
            </View>
          ))}
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 10 }}>
            <Text style={{ flex: 1, color: C.text, fontSize: 15 }}>{t('enquete.permitirVarias')}</Text>
            <Switch value={multipla} onValueChange={setMultipla} trackColor={{ true: cor, false: undefined }} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ── Encaminhar ──────────────────────────────────────────────────────────────
export function EncaminharModal({ visivel, userId, cor, C, onFechar, onEscolher }: {
  visivel: boolean; userId: string; cor: string; C: Cores; onFechar: () => void;
  onEscolher: (d: DestinoEncaminhar) => Promise<void>;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [lista, setLista] = useState<DestinoEncaminhar[] | null>(null);
  const [busca, setBusca] = useState('');
  const [enviandoPara, setEnviandoPara] = useState<string | null>(null);

  useEffect(() => {
    if (!visivel) return;
    setLista(null);
    setBusca('');
    destinosParaEncaminhar(t, userId).then(setLista);
  }, [visivel, userId, t]);

  const filtrada = (lista ?? []).filter(d => !busca.trim() || d.nome.toLowerCase().includes(busca.trim().toLowerCase()));

  return (
    <Modal visible={visivel} transparent animationType="slide" onRequestClose={onFechar}>
      <View style={st.fundoBaixo}>
        <View style={[st.folha, { backgroundColor: C.sheetBg, paddingBottom: insets.bottom + 12 }]}>
          <View style={st.folhaTopo}>
            <Text style={[st.folhaTitulo, { color: C.text }]}>{t('encaminhar.titulo')}</Text>
            <TouchableOpacity onPress={onFechar} hitSlop={10}><Ionicons name="close" size={22} color={C.textMuted} /></TouchableOpacity>
          </View>
          <View style={[st.busca, { backgroundColor: C.inputBg }]}>
            <Ionicons name="search" size={16} color={C.textMuted} />
            <TextInput style={[st.buscaInput, { color: C.text }]} placeholder={t('encaminhar.buscar')} placeholderTextColor={C.textMuted}
              value={busca} onChangeText={setBusca} autoCorrect={false} />
          </View>
          {!lista ? <ActivityIndicator color={cor} style={{ marginVertical: 30 }} /> : (
            <FlatList
              data={filtrada}
              keyExtractor={d => d.id}
              style={{ maxHeight: 420 }}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item: d }) => (
                <TouchableOpacity
                  style={[st.linhaDestino, { borderBottomColor: C.bubbleOtherBorder }]}
                  disabled={!!enviandoPara}
                  onPress={async () => {
                    setEnviandoPara(d.id);
                    try {
                      await onEscolher(d);
                      onFechar();
                      Alert.alert(t('encaminhar.titulo'), t('encaminhar.enviado', { destino: d.nome }));
                    } catch (e: any) {
                      Alert.alert(t('chatGeral.erroEnviar'), e?.message ?? t('chatGeral.erroEnviarTexto'));
                    } finally {
                      setEnviandoPara(null);
                    }
                  }}
                >
                  <View style={[st.iconeDestino, { backgroundColor: d.cor }]}>
                    <Ionicons name={d.icone as any} size={18} color="#fff" />
                  </View>
                  <Text style={{ flex: 1, color: C.text, fontSize: 15, fontWeight: '600' }} numberOfLines={1}>{d.nome}</Text>
                  {enviandoPara === d.id ? <ActivityIndicator color={cor} /> : <Ionicons name="arrow-redo-outline" size={18} color={cor} />}
                </TouchableOpacity>
              )}
            />
          )}
        </View>
      </View>
    </Modal>
  );
}

// ── Folha do "+" ────────────────────────────────────────────────────────────
export type OpcaoAnexo = { id: string; icone: string; cor: string; texto: string; onPress: () => void };

export function AnexarFolha({ visivel, opcoes, C, onFechar, titulo }: {
  visivel: boolean; opcoes: OpcaoAnexo[]; C: Cores; onFechar: () => void;
  /** Linha de título em cima dos ícones (ex.: "Silenciar notificações por"). */
  titulo?: string;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visivel} transparent animationType="fade" onRequestClose={onFechar}>
      <Pressable style={st.fundoBaixo} onPress={onFechar}>
        <Pressable style={[st.folha, st.grade, { backgroundColor: C.sheetBg, paddingBottom: insets.bottom + 18 }]} onPress={() => {}}>
          {!!titulo && (
            <Text style={{ width: '100%', color: C.text, fontSize: 16, fontWeight: '800', textAlign: 'center', marginBottom: 14 }}>{titulo}</Text>
          )}
          {opcoes.map(o => (
            <TouchableOpacity key={o.id} style={st.itemGrade} onPress={() => { onFechar(); setTimeout(o.onPress, 350); }}>
              <View style={[st.bolaGrade, { backgroundColor: o.cor }]}>
                <Ionicons name={o.icone as any} size={24} color="#fff" />
              </View>
              <Text style={{ color: C.text, fontSize: 12.5, marginTop: 6, textAlign: 'center', paddingHorizontal: 2 }} numberOfLines={3}>{o.texto}</Text>
            </TouchableOpacity>
          ))}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const st = StyleSheet.create({
  iconeResponder: { position: 'absolute', top: '40%', zIndex: 0 },
  fundo: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 24 },
  fundoBaixo: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  cartaoBranco: { backgroundColor: '#fff', borderRadius: 16, padding: 18 },
  tituloEscuro: { fontSize: 16, fontWeight: '800', color: '#111', marginBottom: 8 },
  topo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 14 },
  topoTitulo: { color: '#fff', fontSize: 18, fontWeight: '800' },
  rotulo: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 },
  campo: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15.5 },
  folha: { borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 16, paddingTop: 14 },
  folhaTopo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  folhaTitulo: { fontSize: 17, fontWeight: '800' },
  busca: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, paddingHorizontal: 12, marginBottom: 8 },
  buscaInput: { flex: 1, paddingVertical: 9, fontSize: 15 },
  linhaDestino: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth },
  iconeDestino: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  grade: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-around', paddingTop: 22 },
  itemGrade: { width: '25%', alignItems: 'center', marginBottom: 12 },
  bolaGrade: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center' },
});
