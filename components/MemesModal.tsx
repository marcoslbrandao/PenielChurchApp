// components/MemesModal.tsx
//
// GIFs, memes e figurinhas do chat.
// • 12/11/2026: "Meus" (cada um os seus) e "Da igreja" (o admin monta o
//   pacote). Tocar envia no chat; segurar apaga; "+" guarda da galeria.
// • 01/12/2026 (pedido do Marcos: "o pessoal quer os GIFs e as figurinhas do
//   WhatsApp"): aba GIFs com busca (GIPHY, só classificação livre), "segurar"
//   um GIF guarda nos Meus, e "Importar figurinhas" pega vários arquivos de
//   uma vez (no Android, a pasta de figurinhas do WhatsApp). A galeria agora
//   guarda o GIF animado (antes virava foto parada no iPhone).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Modal, FlatList, Image, ActivityIndicator, Alert,
  useWindowDimensions, TextInput, Platform, KeyboardAvoidingView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../lib/theme';
import { listarMemes, salvarMeme, apagarMeme, ehMemeVideo, MEME_VIDEO_MAX_SEGUNDOS, type Meme } from '../lib/memes';
import GifDeVideo from './GifDeVideo';
import CriarFigurinhaModal, { figurinhaDisponivel } from './CriarFigurinhaModal';
import { buscarGifs, gifParaEnviar, type Gif } from '../lib/gifs';
import { binarioTemSeletorDeArquivos } from '../lib/chatGeral';

type Aba = 'gifs' | 'meus' | 'igreja';

export default function MemesModal({ visivel, onFechar, onEscolher, onEscolherGif, userId, ehAdmin, cor }: {
  visivel: boolean; onFechar: () => void; onEscolher: (m: Meme) => void;
  /** Envia um GIF da busca. Sem isto, a aba GIFs não aparece. */
  onEscolherGif?: (g: Gif) => void;
  userId: string; ehAdmin: boolean; cor: string;
}) {
  const { t, i18n } = useTranslation();
  const { colors: C } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [aba, setAba] = useState<Aba>(onEscolherGif ? 'gifs' : 'meus');
  const [memes, setMemes] = useState<Meme[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  // Criar figurinha (1.8.0): só aparece no binário que tem os módulos.
  const [criando, setCriando] = useState(false);
  const podeCriar = figurinhaDisponivel();

  // GIFs
  const [busca, setBusca] = useState('');
  const [gifs, setGifs] = useState<Gif[]>([]);
  const [proximo, setProximo] = useState<number | null>(null);
  const [gifsDisponivel, setGifsDisponivel] = useState(true);
  const [buscandoGifs, setBuscandoGifs] = useState(false);
  const pedido = useRef(0);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setMemes(await listarMemes());
    setCarregando(false);
  }, []);
  useEffect(() => { if (visivel) carregar(); }, [visivel, carregar]);

  const lerGifs = useCallback(async (q: string, offset: number) => {
    const n = ++pedido.current;
    setBuscandoGifs(true);
    const r = await buscarGifs(q, offset, i18n.language);
    if (n !== pedido.current) return;
    setGifsDisponivel(r.disponivel);
    setGifs(prev => (offset === 0 ? r.itens : [...prev, ...r.itens.filter(i => !prev.some(p => p.id === i.id))]));
    setProximo(r.proximo);
    setBuscandoGifs(false);
  }, [i18n.language]);

  useEffect(() => {
    if (!visivel || aba !== 'gifs' || !onEscolherGif) return;
    const id = setTimeout(() => lerGifs(busca.trim(), 0), busca ? 400 : 0);
    return () => clearTimeout(id);
  }, [busca, visivel, aba, lerGifs, onEscolherGif]);

  const lista = memes.filter(m => (aba === 'meus' ? m.dono === userId : m.dono === null));
  const lado = Math.floor((width - 16 * 2 - 8 * 3) / 4);
  const ladoGif = Math.floor((width - 16 * 2 - 8 * 2) / 3);
  const podeAdicionar = aba === 'meus' || ehAdmin;

  const guardarVarios = async (itens: { uri: string; mimeType?: string | null; width?: number | null; height?: number | null }[]) => {
    setSalvando(true);
    let erro: string | null = null;
    let ok = 0;
    for (const a of itens) {
      const res = await salvarMeme(a.uri, a.mimeType, userId, aba === 'igreja', { width: a.width, height: a.height });
      if (res !== 'ok') { erro = res; break; }
      ok++;
    }
    setSalvando(false);
    if (erro) Alert.alert(t('memes.titulo'), erro === 'limite' ? t('memes.limite') : erro === 'grande' ? t('memes.grande') : erro);
    else if (itens.length > 1) Alert.alert(t('memes.titulo'), t('memes.importados', { n: ok }));
    carregar();
  };

  const adicionar = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({
      // Vídeos também (18/12/2026): os GIFs do WhatsApp são .mp4 curtos.
      mediaTypes: ['images', 'videos'],
      // quality 1 + "current": o iPhone entrega o GIF animado como está, em
      // vez de convertê-lo para uma foto parada.
      quality: 1,
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
      allowsMultipleSelection: true,
      selectionLimit: 30,
    });
    if (r.canceled || !r.assets?.length) return;
    const longos = r.assets.filter(a => a.type === 'video' && (a.duration ?? 0) > MEME_VIDEO_MAX_SEGUNDOS * 1000 + 500);
    const bons = r.assets.filter(a => !longos.includes(a));
    if (longos.length) Alert.alert(t('memes.titulo'), t('memes.videoLongo', { s: MEME_VIDEO_MAX_SEGUNDOS }));
    if (!bons.length) return;
    await guardarVarios(bons.map(a => ({
      uri: a.uri, mimeType: a.mimeType ?? (a.type === 'video' ? 'video/mp4' : null), width: a.width, height: a.height,
    })));
  };

  // Vários arquivos de uma vez (figurinhas .webp do WhatsApp no Android, ou
  // imagens salvas no app Arquivos do iPhone).
  const importarFigurinhas = async () => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const DocumentPicker = require('expo-document-picker') as typeof import('expo-document-picker');
      const r = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'video/mp4', 'video/quicktime'], multiple: true, copyToCacheDirectory: true });
      if (r.canceled || !r.assets?.length) return;
      await guardarVarios(r.assets.slice(0, 60).map(a => ({ uri: a.uri, mimeType: a.mimeType ?? null })));
    } catch (e: any) {
      Alert.alert(t('memes.titulo'), e?.message ?? t('chatGeral.erroEnviarTexto'));
    }
  };

  const comoImportar = () => Alert.alert(t('memes.comoTitulo'), Platform.OS === 'android' ? t('memes.comoAndroid') : t('memes.comoIphone'));

  const apagar = (m: Meme) => {
    if (m.dono === null && !ehAdmin) return;
    Alert.alert(t('memes.apagarTitulo'), undefined, [
      { text: t('common.cancelar'), style: 'cancel' },
      { text: t('memes.apagar'), style: 'destructive', onPress: async () => { await apagarMeme(m); carregar(); } },
    ]);
  };

  // Segurar um GIF: guarda nos Meus.
  const guardarGif = (g: Gif) => {
    Alert.alert(t('memes.guardarGifTitulo'), undefined, [
      { text: t('common.cancelar'), style: 'cancel' },
      {
        text: t('memes.guardar'), onPress: async () => {
          setSalvando(true);
          const a = await gifParaEnviar(g);
          const r = a ? await salvarMeme(a.uri, a.mimeType, userId, false, { width: a.width, height: a.height }) : 'erro';
          setSalvando(false);
          Alert.alert(t('memes.titulo'), r === 'ok' ? t('memes.salvo') : r === 'limite' ? t('memes.limite') : t('chatGeral.erroEnviarTexto'));
          if (r === 'ok') carregar();
        },
      },
    ]);
  };

  const abas: Aba[] = onEscolherGif ? ['gifs', 'meus', 'igreja'] : ['meus', 'igreja'];

  return (
    <Modal visible={visivel} transparent animationType="slide" onRequestClose={onFechar}>
      <KeyboardAvoidingView style={st.fundo} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[st.folha, { backgroundColor: C.surface, paddingBottom: insets.bottom + 12 }]}>
          <View style={st.topo}>
            <Text style={[st.titulo, { color: C.text }]}>{t('memes.tituloNovo')}</Text>
            <TouchableOpacity onPress={onFechar} hitSlop={10}><Ionicons name="close" size={22} color={C.textMuted} /></TouchableOpacity>
          </View>
          <View style={st.abas}>
            {abas.map(a => (
              <TouchableOpacity key={a} onPress={() => setAba(a)} style={[st.aba, { borderColor: cor + '55', backgroundColor: aba === a ? cor : 'transparent' }]}>
                <Text style={{ color: aba === a ? '#fff' : C.text, fontWeight: '700', fontSize: 13 }}>{t(`memes.aba_${a}`)}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {aba === 'gifs' && onEscolherGif ? (
            <>
              <View style={[st.busca, { backgroundColor: C.surfaceAlt }]}>
                <Ionicons name="search" size={16} color={C.textMuted} />
                <TextInput
                  style={[st.buscaInput, { color: C.text }]}
                  placeholder={t('memes.buscarGif')}
                  placeholderTextColor={C.textDim}
                  value={busca}
                  onChangeText={setBusca}
                  autoCorrect={false}
                  returnKeyType="search"
                />
                {!!busca && <TouchableOpacity onPress={() => setBusca('')} hitSlop={8}><Ionicons name="close-circle" size={16} color={C.textMuted} /></TouchableOpacity>}
              </View>
              {!gifsDisponivel ? (
                <Text style={[st.vazio, { color: C.textMuted }]}>{t('memes.gifsEmBreve')}</Text>
              ) : (
                <FlatList
                  data={gifs}
                  keyExtractor={g => g.id}
                  numColumns={3}
                  columnWrapperStyle={{ gap: 8 }}
                  contentContainerStyle={{ gap: 8, paddingBottom: 10 }}
                  style={{ height: 380 }}
                  keyboardShouldPersistTaps="handled"
                  onEndReachedThreshold={0.4}
                  onEndReached={() => { if (proximo != null && !buscandoGifs) lerGifs(busca.trim(), proximo); }}
                  ListEmptyComponent={buscandoGifs
                    ? <ActivityIndicator color={cor} style={{ marginVertical: 40 }} />
                    : <Text style={[st.vazio, { color: C.textMuted }]}>{t('memes.nenhumGif')}</Text>}
                  ListFooterComponent={buscandoGifs && gifs.length > 0 ? <ActivityIndicator color={cor} style={{ marginVertical: 10 }} /> : null}
                  renderItem={({ item: g }) => (
                    <TouchableOpacity onPress={() => onEscolherGif(g)} onLongPress={() => guardarGif(g)} delayLongPress={350}
                      style={[st.celula, { width: ladoGif, height: ladoGif, backgroundColor: C.surfaceAlt }]}>
                      <Image source={{ uri: g.previa }} style={{ width: ladoGif, height: ladoGif, borderRadius: 12 }} resizeMode="cover" />
                    </TouchableOpacity>
                  )}
                />
              )}
              <Text style={[st.dica, { color: C.textMuted }]}>{t('memes.dicaGif')} · Powered by GIPHY</Text>
            </>
          ) : (
            <>
              {carregando ? <ActivityIndicator color={cor} style={{ marginVertical: 40 }} /> : (
                <FlatList
                  data={podeAdicionar ? [{ id: '__novo' } as Meme, ...lista] : lista}
                  keyExtractor={m => m.id}
                  numColumns={4}
                  columnWrapperStyle={{ gap: 8 }}
                  contentContainerStyle={{ gap: 8, paddingBottom: 10 }}
                  style={{ maxHeight: 380 }}
                  ListEmptyComponent={<Text style={[st.vazio, { color: C.textMuted }]}>{aba === 'meus' ? t('memes.vazioMeus') : t('memes.vazioIgreja')}</Text>}
                  renderItem={({ item: m }) => m.id === '__novo' ? (
                    <TouchableOpacity onPress={adicionar} disabled={salvando}
                      style={[st.celula, { width: lado, height: lado, borderColor: cor + '66', borderStyle: 'dashed', borderWidth: 1.5 }]}>
                      {salvando ? <ActivityIndicator color={cor} /> : <Ionicons name="add" size={28} color={cor} />}
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity onPress={() => onEscolher(m)} onLongPress={() => apagar(m)} delayLongPress={350}
                      style={[st.celula, { width: lado, height: lado, backgroundColor: C.surfaceAlt }]}>
                      {ehMemeVideo(m.path) && m.url ? (
                        <GifDeVideo url={m.url} largura={lado} altura={lado} selo />
                      ) : (
                        <Image source={{ uri: m.url }} style={{ width: lado, height: lado, borderRadius: 12 }}
                          resizeMode={/\.(webp|png)$/i.test(m.path) ? 'contain' : 'cover'} />
                      )}
                    </TouchableOpacity>
                  )}
                />
              )}
              {!carregando && lista.length === 0 && podeAdicionar && (
                <Text style={[st.dica, { color: C.textMuted }]}>{aba === 'meus' ? t('memes.vazioMeus') : t('memes.vazioIgreja')}</Text>
              )}
              {podeAdicionar && podeCriar && (
                <TouchableOpacity onPress={() => setCriando(true)} style={[st.botao, { borderColor: cor, backgroundColor: cor, alignSelf: 'center', marginTop: 10 }]}>
                  <Ionicons name="sparkles" size={16} color="#fff" />
                  <Text style={[st.botaoTexto, { color: '#fff' }]}>{t('figurinha.criar')}</Text>
                </TouchableOpacity>
              )}
              {podeAdicionar && binarioTemSeletorDeArquivos() && (
                <View style={st.linhaBotoes}>
                  <TouchableOpacity onPress={importarFigurinhas} disabled={salvando} style={[st.botao, { borderColor: cor }]}>
                    <Ionicons name="albums-outline" size={16} color={cor} />
                    <Text style={[st.botaoTexto, { color: cor }]}>{t('memes.importar')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={comoImportar} hitSlop={8}>
                    <Ionicons name="help-circle-outline" size={22} color={C.textMuted} />
                  </TouchableOpacity>
                </View>
              )}
              <Text style={[st.dica, { color: C.textMuted }]}>{t('memes.dica')}</Text>
            </>
          )}
        </View>
      </KeyboardAvoidingView>
      <CriarFigurinhaModal
        visivel={criando}
        onFechar={() => setCriando(false)}
        onSalvo={() => { carregar(); Alert.alert(t('figurinha.titulo'), t('figurinha.salva')); }}
        userId={userId}
        daIgreja={aba === 'igreja'}
        cor={cor}
      />
    </Modal>
  );
}

const st = StyleSheet.create({
  fundo: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  folha: { borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 16, paddingTop: 14 },
  topo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  titulo: { fontSize: 17, fontWeight: '800' },
  abas: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  aba: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, borderWidth: 1 },
  celula: { borderRadius: 12, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  vazio: { textAlign: 'center', marginVertical: 30, fontSize: 13, paddingHorizontal: 10 },
  dica: { fontSize: 11.5, textAlign: 'center', marginTop: 6 },
  busca: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, paddingHorizontal: 12, marginBottom: 10 },
  buscaInput: { flex: 1, paddingVertical: 9, fontSize: 15 },
  linhaBotoes: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, marginTop: 8 },
  botao: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  botaoTexto: { fontSize: 13, fontWeight: '700' },
});
