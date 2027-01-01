// components/PlayerDeVideo.tsx
//
// Vídeo do chat (e da fila de Shorts) tocando DENTRO do app.
// • 11/11/2026: primeira versão, com um <video> HTML numa WebView (dava para
//   mandar por OTA).
// • 16/11/2026 (app 1.6.0): player nativo do expo-video. Abre mais rápido,
//   toca o .mov/HEVC do iPhone também no Android, tem tela cheia de verdade e,
//   no iPhone, Picture-in-Picture. Botão "Salvar" grava o vídeo na galeria.
// • 04/12/2026 (app 1.7.0): virar o celular deixa o vídeo na horizontal em tela
//   cheia. O giro só fica liberado enquanto o player está aberto (lib/orientacao).
// • 01/01/2027: Fechar e Salvar têm um espaço só deles, FORA do vídeo. Por cima
//   dele, ficavam embolados com os controles do sistema e pareciam cortados.
//   Em pé: uma faixa no topo. Deitado: uma coluna de cada lado.
import React, { useEffect, useState } from 'react';
import { Modal, View, TouchableOpacity, ActivityIndicator, StyleSheet, StatusBar, Linking, Text, Platform, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets, initialWindowMetrics } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEvent } from 'expo';
import { salvarNaGaleria } from '../lib/salvarNaGaleria';
import { liberarGiro, travarEmRetrato } from '../lib/orientacao';

function Tocador({ url }: { url: string }) {
  const { t } = useTranslation();
  const player = useVideoPlayer(url, p => { p.loop = false; p.play(); });
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  return (
    <>
      <VideoView
        player={player}
        style={st.video}
        contentFit="contain"
        nativeControls
        fullscreenOptions={{ enable: true }}
        allowsPictureInPicture={Platform.OS === 'ios'}
      />
      {(status === 'loading' || status === 'idle') && (
        <View style={st.centro} pointerEvents="none"><ActivityIndicator color="#fff" size="large" /></View>
      )}
      {status === 'error' && (
        <View style={st.centro}>
          <Text style={st.erroTexto}>{t('player.naoTocou')}</Text>
          <TouchableOpacity style={st.botao} onPress={() => Linking.openURL(url).catch(() => {})}>
            <Ionicons name="open-outline" size={16} color="#fff" />
            <Text style={st.botaoTexto}>{t('player.abrirFora')}</Text>
          </TouchableOpacity>
        </View>
      )}
    </>
  );
}

export default function PlayerDeVideo({ url, onFechar, podeSalvar = true }: {
  url: string | null; onFechar: () => void; podeSalvar?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const deitado = width > height;
  // Dentro de um Modal a margem do topo pode vir zerada: usa a maior conhecida.
  const margemTopo = deitado ? insets.top
    : Math.max(insets.top, initialWindowMetrics?.insets.top ?? 0, Platform.OS === 'ios' ? 20 : StatusBar.currentHeight ?? 24);
  const topoBotao = margemTopo + 14;
  const lado = Math.max(insets.left, insets.right, BOTAO + 20);
  const borda = deitado ? (lado - BOTAO) / 2 : 18;
  const { t } = useTranslation();
  const [salvando, setSalvando] = useState(false);

  // Player aberto: o celular pode girar. Fechou: volta a travar em retrato.
  const aberto = !!url;
  useEffect(() => {
    if (!aberto) return;
    liberarGiro();
    return () => travarEmRetrato();
  }, [aberto]);

  const salvar = async () => {
    if (!url || salvando) return;
    setSalvando(true);
    await salvarNaGaleria(url, 'video');
    setSalvando(false);
  };

  return (
    <Modal visible={!!url} animationType="fade" onRequestClose={onFechar}
      supportedOrientations={['portrait', 'landscape-left', 'landscape-right']}>
      <StatusBar barStyle="light-content" />
      <View style={st.fundo}>
        {/* Só o espaço muda ao girar; o player não é remontado e o vídeo não para. */}
        <View style={{ flex: 1, paddingTop: deitado ? 0 : topoBotao + BOTAO + 12, paddingHorizontal: deitado ? lado : 0 }}>
          <View style={{ flex: 1 }}>{!!url && <Tocador key={url} url={url} />}</View>
        </View>
        <TouchableOpacity style={[st.redondo, { top: topoBotao, left: borda }]} onPress={onFechar} hitSlop={12} accessibilityLabel={t('player.fechar')}>
          <Ionicons name="close" size={24} color="#fff" />
        </TouchableOpacity>
        {podeSalvar && !!url && (
          <TouchableOpacity style={[st.redondo, { top: topoBotao, right: borda }]} onPress={salvar} hitSlop={12}
            accessibilityLabel={t('galeria.titulo')} disabled={salvando}>
            {salvando ? <ActivityIndicator color="#fff" /> : <Ionicons name="download-outline" size={22} color="#fff" />}
          </TouchableOpacity>
        )}
      </View>
    </Modal>
  );
}

const BOTAO = 44;

const st = StyleSheet.create({
  fundo: { flex: 1, backgroundColor: '#000' },
  video: { flex: 1, backgroundColor: '#000' },
  centro: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', gap: 14 },
  redondo: { position: 'absolute', width: BOTAO, height: BOTAO, borderRadius: BOTAO / 2, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  erroTexto: { color: '#fff', fontSize: 15 },
  botao: { flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: 999, paddingVertical: 10, paddingHorizontal: 16 },
  botaoTexto: { color: '#fff', fontWeight: '700' },
});
