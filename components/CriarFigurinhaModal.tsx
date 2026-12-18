// components/CriarFigurinhaModal.tsx
//
// "Criar figurinha" (1.8.0, pedido do Marcos em 18/12/2026), dentro de
// GIF › Meus (e Da igreja, para o admin):
//   1. a pessoa escolhe uma foto (ou "Só texto");
//   2. o celular recorta sozinho a pessoa/objeto, sem o fundo
//      (modules/recorte: iOS 17+ Vision / Android ML Kit). Sem recorte, dá
//      para usar a foto em quadrado ou em círculo;
//   3. texto por cima, arrastável, com estilos (Neon, Contorno, Sombra,
//      Faixa, Simples), fontes e cores;
//   4. "Salvar" tira a "foto" do quadro (react-native-view-shot, PNG
//      transparente 512×512) e guarda nos Meus — vale em todos os chats.
//
// Os dois módulos nativos só existem a partir da 1.8.0: num binário antigo
// `figurinhaDisponivel()` devolve false e o botão nem aparece.
import React, { useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Modal, Image, ActivityIndicator, Alert, TextInput,
  PanResponder, Platform, ScrollView, TurboModuleRegistry, NativeModules, KeyboardAvoidingView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../lib/theme';
import { salvarMeme } from '../lib/memes';
import Recorte from '../modules/recorte';

const QUADRO = 300;

/** O binário tem o que a tela precisa (1.8.0+)? */
export function figurinhaDisponivel(): boolean {
  try {
    return !!(TurboModuleRegistry.get('RNViewShot') || (NativeModules as any).RNViewShot);
  } catch {
    return false;
  }
}

type Estilo = 'neon' | 'contorno' | 'sombra' | 'faixa' | 'simples';
type Forma = 'recorte' | 'quadrado' | 'circulo' | 'texto';

const ESTILOS: Estilo[] = ['neon', 'contorno', 'sombra', 'faixa', 'simples'];
const CORES = ['#FFFFFF', '#111111', '#F5C842', '#FF4D8D', '#00E5FF', '#39FF14', '#FF8A00', '#7B61FF', '#1F4E9C', '#E53935'];
const FONTES: { id: string; ios: string; android: string; peso?: '400' | '700' | '900' }[] = [
  { id: 'forte', ios: 'Avenir-Heavy', android: 'sans-serif-black', peso: '900' },
  { id: 'cartaz', ios: 'Impact', android: 'sans-serif-condensed', peso: '700' },
  { id: 'redonda', ios: 'ChalkboardSE-Bold', android: 'casual', peso: '700' },
  { id: 'manuscrita', ios: 'SnellRoundhand-Bold', android: 'cursive', peso: '700' },
  { id: 'classica', ios: 'Georgia-Bold', android: 'serif', peso: '700' },
];

export default function CriarFigurinhaModal({ visivel, onFechar, onSalvo, userId, daIgreja, cor }: {
  visivel: boolean; onFechar: () => void; onSalvo: () => void;
  userId: string; daIgreja: boolean; cor: string;
}) {
  const { t } = useTranslation();
  const { colors: C } = useTheme();
  const insets = useSafeAreaInsets();
  const quadroRef = useRef<View>(null);

  const [etapa, setEtapa] = useState<'inicio' | 'editor'>('inicio');
  const [trabalhando, setTrabalhando] = useState<string | null>(null);
  const [foto, setFoto] = useState<{ uri: string; largura: number; altura: number } | null>(null);
  const [original, setOriginal] = useState<{ uri: string; largura: number; altura: number } | null>(null);
  const [forma, setForma] = useState<Forma>('recorte');
  const [fundo, setFundo] = useState<string | null>(null); // só texto: null = transparente

  const [texto, setTexto] = useState('');
  const [estilo, setEstilo] = useState<Estilo>('neon');
  const [corTexto, setCorTexto] = useState('#FF4D8D');
  const [fonte, setFonte] = useState(FONTES[0].id);
  const [tamanho, setTamanho] = useState(38);
  const [pos, setPos] = useState({ x: 0, y: QUADRO * 0.32 });
  const inicioArrasto = useRef({ x: 0, y: 0 });

  const arrastar = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: () => { inicioArrasto.current = { ...posRef.current }; },
    onPanResponderMove: (_, g) => {
      const lim = QUADRO / 2;
      setPos({
        x: Math.max(-lim, Math.min(lim, inicioArrasto.current.x + g.dx)),
        y: Math.max(-lim, Math.min(lim, inicioArrasto.current.y + g.dy)),
      });
    },
  }), []);
  const posRef = useRef(pos);
  posRef.current = pos;

  const zerar = () => {
    setEtapa('inicio'); setFoto(null); setOriginal(null); setForma('recorte'); setFundo(null);
    setTexto(''); setEstilo('neon'); setCorTexto('#FF4D8D'); setFonte(FONTES[0].id); setTamanho(38);
    setPos({ x: 0, y: QUADRO * 0.32 }); setTrabalhando(null);
  };
  const fechar = () => { zerar(); onFechar(); };

  const quadradoDaFoto = async (f: { uri: string; largura: number; altura: number }) => {
    const lado = Math.min(f.largura, f.altura);
    const r = await ImageManipulator.manipulateAsync(f.uri, [
      { crop: { originX: Math.floor((f.largura - lado) / 2), originY: Math.floor((f.altura - lado) / 2), width: lado, height: lado } },
      { resize: { width: Math.min(lado, 1024) } },
    ], { format: ImageManipulator.SaveFormat.PNG });
    return { uri: r.uri, largura: r.width, altura: r.height };
  };

  const escolherFoto = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (r.canceled || !r.assets?.length) return;
    const a = r.assets[0];
    const f = { uri: a.uri, largura: a.width, altura: a.height };
    setOriginal(f);
    setTrabalhando(t('figurinha.recortando'));
    try {
      if (Recorte && (await Recorte.disponivel())) {
        const rec = await Recorte.recortar(a.uri);
        setFoto(rec); setForma('recorte');
      } else {
        setFoto(await quadradoDaFoto(f)); setForma('quadrado');
        Alert.alert(t('figurinha.titulo'), t('figurinha.semRecorte'));
      }
    } catch (e: any) {
      setFoto(await quadradoDaFoto(f)); setForma('quadrado');
      Alert.alert(t('figurinha.titulo'), e?.code === 'baixando' ? t('figurinha.baixando') : t('figurinha.naoAchou'));
    }
    setTrabalhando(null);
    setEtapa('editor');
  };

  const soTexto = () => {
    setFoto(null); setOriginal(null); setForma('texto'); setFundo(null);
    setPos({ x: 0, y: 0 }); setTamanho(46); setEtapa('editor');
  };

  const trocarForma = async (nova: Forma) => {
    if (!original || nova === forma) return;
    setTrabalhando(nova === 'recorte' ? t('figurinha.recortando') : null);
    try {
      if (nova === 'recorte') {
        if (!Recorte || !(await Recorte.disponivel())) throw new Error('indisponivel');
        setFoto(await Recorte.recortar(original.uri));
      } else if (forma === 'recorte') {
        setFoto(await quadradoDaFoto(original));
      }
      setForma(nova);
    } catch (e: any) {
      Alert.alert(t('figurinha.titulo'), e?.code === 'baixando' ? t('figurinha.baixando') : t('figurinha.naoAchou'));
    }
    setTrabalhando(null);
  };

  const salvar = async () => {
    if (forma === 'texto' && !texto.trim()) { Alert.alert(t('figurinha.titulo'), t('figurinha.escrevaAlgo')); return; }
    setTrabalhando(t('figurinha.salvando'));
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { captureRef } = require('react-native-view-shot') as typeof import('react-native-view-shot');
      const uri = await captureRef(quadroRef, { format: 'png', quality: 1, width: 512, height: 512, result: 'tmpfile' });
      const r = await salvarMeme(uri, 'image/png', userId, daIgreja, { width: 512, height: 512 });
      setTrabalhando(null);
      if (r === 'ok') { onSalvo(); fechar(); }
      else Alert.alert(t('figurinha.titulo'), r === 'limite' ? t('memes.limite') : r);
    } catch (e: any) {
      setTrabalhando(null);
      Alert.alert(t('figurinha.titulo'), e?.message ?? t('chatGeral.erroEnviarTexto'));
    }
  };

  const familia = (() => {
    const f = FONTES.find(x => x.id === fonte) ?? FONTES[0];
    return { fontFamily: Platform.OS === 'ios' ? f.ios : f.android, fontWeight: f.peso ?? '700' } as const;
  })();

  const camadaTexto = texto.trim() ? (
    <View {...arrastar.panHandlers} style={[st.textoCaixa, { transform: [{ translateX: pos.x }, { translateY: pos.y }] }]}>
      <TextoEstilizado texto={texto} estilo={estilo} cor={corTexto} tamanho={tamanho} familia={familia} />
    </View>
  ) : null;

  // Tamanho da imagem dentro do quadro (contain), com folga para o texto.
  const imgTam = (() => {
    if (!foto) return { w: 0, h: 0 };
    const caixa = forma === 'recorte' ? QUADRO * 0.92 : QUADRO * 0.86;
    const p = foto.largura / foto.altura;
    return p >= 1 ? { w: caixa, h: caixa / p } : { w: caixa * p, h: caixa };
  })();

  return (
    <Modal visible={visivel} animationType="slide" onRequestClose={fechar}>
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[st.topo, { paddingTop: insets.top + 8, borderBottomColor: C.border }]}>
          <TouchableOpacity onPress={fechar} hitSlop={10}><Ionicons name="close" size={26} color={C.text} /></TouchableOpacity>
          <Text style={[st.topoTitulo, { color: C.text }]}>{t('figurinha.titulo')}</Text>
          {etapa === 'editor' ? (
            <TouchableOpacity onPress={salvar} disabled={!!trabalhando} hitSlop={10}>
              <Text style={[st.salvar, { color: cor }]}>{t('figurinha.salvar')}</Text>
            </TouchableOpacity>
          ) : <View style={{ width: 26 }} />}
        </View>

        {etapa === 'inicio' ? (
          <View style={st.inicio}>
            <Text style={[st.inicioTexto, { color: C.textMuted }]}>{t('figurinha.explica')}</Text>
            <TouchableOpacity style={[st.grande, { backgroundColor: cor }]} onPress={escolherFoto} disabled={!!trabalhando}>
              <Ionicons name="images" size={22} color="#fff" />
              <Text style={st.grandeTexto}>{t('figurinha.escolherFoto')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[st.grande, { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: cor }]} onPress={soTexto}>
              <Ionicons name="text" size={22} color={cor} />
              <Text style={[st.grandeTexto, { color: cor }]}>{t('figurinha.soTexto')}</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 24 }} keyboardShouldPersistTaps="handled">
            {/* Xadrez atrás do quadro só para mostrar o transparente; não sai na figurinha. */}
            <View style={st.palco}>
              <Xadrez />
              <View ref={quadroRef} collapsable={false}
                style={[st.quadro, forma === 'texto' && fundo ? { backgroundColor: fundo, borderRadius: 36 } : null]}>
                {!!foto && (
                  <Image source={{ uri: foto.uri }} resizeMode="contain"
                    style={{ width: imgTam.w, height: imgTam.h, borderRadius: forma === 'circulo' ? imgTam.w / 2 : forma === 'quadrado' ? 24 : 0 }} />
                )}
                {camadaTexto}
              </View>
            </View>
            {!!texto.trim() && <Text style={[st.dica, { color: C.textMuted }]}>{t('figurinha.arraste')}</Text>}

            {forma !== 'texto' && (
              <Linha titulo={t('figurinha.forma')} C={C}>
                {(['recorte', 'quadrado', 'circulo'] as Forma[]).map(f => (
                  <Chip key={f} ativo={forma === f} cor={cor} C={C} onPress={() => trocarForma(f)} texto={t(`figurinha.forma_${f}`)} />
                ))}
              </Linha>
            )}
            {forma === 'texto' && (
              <Linha titulo={t('figurinha.fundo')} C={C}>
                <TouchableOpacity onPress={() => setFundo(null)} style={[st.bola, { borderColor: fundo === null ? cor : C.border }]}>
                  <Ionicons name="close" size={16} color={C.textMuted} />
                </TouchableOpacity>
                {CORES.map(c => (
                  <TouchableOpacity key={c} onPress={() => setFundo(c)}
                    style={[st.bola, { backgroundColor: c, borderColor: fundo === c ? cor : C.border }]} />
                ))}
              </Linha>
            )}

            <View style={[st.campo, { backgroundColor: C.surface, borderColor: C.border }]}>
              <TextInput
                value={texto} onChangeText={setTexto} placeholder={t('figurinha.escreva')} placeholderTextColor={C.textDim}
                style={[st.campoTexto, { color: C.text }]} maxLength={60} multiline
              />
              <TouchableOpacity onPress={() => setTamanho(v => Math.max(18, v - 4))} hitSlop={6}><Text style={[st.aa, { color: C.text }]}>A−</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => setTamanho(v => Math.min(90, v + 4))} hitSlop={6}><Text style={[st.aa, { color: C.text, fontSize: 19 }]}>A+</Text></TouchableOpacity>
            </View>

            <Linha titulo={t('figurinha.estilo')} C={C}>
              {ESTILOS.map(e => (
                <Chip key={e} ativo={estilo === e} cor={cor} C={C} onPress={() => setEstilo(e)} texto={t(`figurinha.estilo_${e}`)} />
              ))}
            </Linha>
            <Linha titulo={t('figurinha.fonte')} C={C}>
              {FONTES.map(f => (
                <TouchableOpacity key={f.id} onPress={() => setFonte(f.id)}
                  style={[st.chip, { borderColor: fonte === f.id ? cor : C.border, backgroundColor: fonte === f.id ? cor + '22' : 'transparent' }]}>
                  <Text style={{ color: C.text, fontSize: 15, fontFamily: Platform.OS === 'ios' ? f.ios : f.android, fontWeight: f.peso ?? '700' }}>Aa</Text>
                </TouchableOpacity>
              ))}
            </Linha>
            <Linha titulo={t('figurinha.cor')} C={C}>
              {CORES.map(c => (
                <TouchableOpacity key={c} onPress={() => setCorTexto(c)}
                  style={[st.bola, { backgroundColor: c, borderColor: corTexto === c ? cor : C.border }]} />
              ))}
            </Linha>
          </ScrollView>
        )}

        {!!trabalhando && (
          <View style={st.carregando}>
            <View style={[st.carregandoCaixa, { backgroundColor: C.surface }]}>
              <ActivityIndicator color={cor} />
              <Text style={{ color: C.text, marginTop: 10 }}>{trabalhando}</Text>
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

function TextoEstilizado({ texto, estilo, cor, tamanho, familia }: {
  texto: string; estilo: Estilo; cor: string; tamanho: number;
  familia: { fontFamily: string; fontWeight: '400' | '700' | '900' };
}) {
  const base = { fontSize: tamanho, lineHeight: Math.round(tamanho * 1.15), textAlign: 'center' as const, ...familia };
  if (estilo === 'faixa') {
    const claro = ['#FFFFFF', '#F5C842', '#39FF14', '#00E5FF'].includes(cor);
    return (
      <View style={{ backgroundColor: cor, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 4 }}>
        <Text style={[base, { color: claro ? '#111' : '#fff' }]}>{texto}</Text>
      </View>
    );
  }
  if (estilo === 'neon') {
    // Brilho em camadas: duas sombras largas da cor + miolo quase branco.
    return (
      <View>
        <Text style={[base, { color: cor, textShadowColor: cor, textShadowRadius: tamanho * 0.6, textShadowOffset: { width: 0, height: 0 } }]}>{texto}</Text>
        <Text style={[base, st.sobre, { color: '#FFFFFFEE', textShadowColor: cor, textShadowRadius: tamanho * 0.25, textShadowOffset: { width: 0, height: 0 } }]}>{texto}</Text>
      </View>
    );
  }
  if (estilo === 'contorno') {
    // RN não tem contorno de letra: 8 cópias escuras deslocadas + a letra por cima.
    const d = Math.max(2, Math.round(tamanho / 16));
    const borda = cor === '#111111' ? '#FFFFFF' : '#111111';
    const desloc = [[-d, -d], [0, -d], [d, -d], [-d, 0], [d, 0], [-d, d], [0, d], [d, d]];
    return (
      <View>
        <Text style={[base, { color: borda, opacity: 0 }]}>{texto}</Text>
        {desloc.map(([x, y], i) => (
          <Text key={i} style={[base, st.sobre, { color: borda, transform: [{ translateX: x }, { translateY: y }] }]}>{texto}</Text>
        ))}
        <Text style={[base, st.sobre, { color: cor }]}>{texto}</Text>
      </View>
    );
  }
  if (estilo === 'sombra') {
    return <Text style={[base, { color: cor, textShadowColor: '#000000CC', textShadowRadius: 3, textShadowOffset: { width: 3, height: 3 } }]}>{texto}</Text>;
  }
  return <Text style={[base, { color: cor }]}>{texto}</Text>;
}

function Xadrez() {
  const n = 10; const lado = QUADRO / n;
  return (
    <View style={[StyleSheet.absoluteFill, { flexDirection: 'row', flexWrap: 'wrap', borderRadius: 16, overflow: 'hidden' }]} pointerEvents="none">
      {Array.from({ length: n * n }).map((_, i) => (
        <View key={i} style={{ width: lado, height: lado, backgroundColor: (Math.floor(i / n) + i) % 2 ? '#DADADA' : '#F4F4F4' }} />
      ))}
    </View>
  );
}

function Linha({ titulo, C, children }: { titulo: string; C: any; children: React.ReactNode }) {
  return (
    <View style={{ marginTop: 14 }}>
      <Text style={[st.linhaTitulo, { color: C.textMuted }]}>{titulo}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
        {children}
      </ScrollView>
    </View>
  );
}

function Chip({ ativo, cor, C, onPress, texto }: { ativo: boolean; cor: string; C: any; onPress: () => void; texto: string }) {
  return (
    <TouchableOpacity onPress={onPress}
      style={[st.chip, { borderColor: ativo ? cor : C.border, backgroundColor: ativo ? cor + '22' : 'transparent' }]}>
      <Text style={{ color: C.text, fontWeight: ativo ? '800' : '600', fontSize: 13.5 }}>{texto}</Text>
    </TouchableOpacity>
  );
}

const st = StyleSheet.create({
  topo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  topoTitulo: { fontSize: 17, fontWeight: '800' },
  salvar: { fontSize: 16, fontWeight: '800' },
  inicio: { flex: 1, padding: 24, justifyContent: 'center', gap: 14 },
  inicioTexto: { fontSize: 15, lineHeight: 21, textAlign: 'center', marginBottom: 10 },
  grande: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, borderRadius: 14, paddingVertical: 15 },
  grandeTexto: { color: '#fff', fontSize: 16, fontWeight: '800' },
  palco: { width: QUADRO, height: QUADRO, alignSelf: 'center', marginTop: 18 },
  quadro: { width: QUADRO, height: QUADRO, alignItems: 'center', justifyContent: 'center', backgroundColor: 'transparent', overflow: 'hidden' },
  textoCaixa: { position: 'absolute', maxWidth: QUADRO - 16, alignItems: 'center' },
  sobre: { position: 'absolute', left: 0, right: 0, top: 0 },
  dica: { textAlign: 'center', fontSize: 12, marginTop: 8 },
  campo: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 16, marginTop: 16, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  campoTexto: { flex: 1, fontSize: 16, maxHeight: 80 },
  aa: { fontSize: 15, fontWeight: '800' },
  linhaTitulo: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 8, paddingHorizontal: 16 },
  chip: { borderWidth: 1.5, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 7 },
  bola: { width: 32, height: 32, borderRadius: 16, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
  carregando: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
  carregandoCaixa: { borderRadius: 16, padding: 22, alignItems: 'center', minWidth: 180 },
});
