// components/GifDeVideo.tsx
//
// "GIF" que na verdade é um vídeo curto sem som (.mp4), como os do WhatsApp
// (18/12/2026). Toca sozinho, mudo e em repetição, sem controles, igual a um
// GIF. Usado na grade dos Meus e nas mensagens do chat.
import React from 'react';
import { View, Text, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';

export default function GifDeVideo({ url, largura, altura, raio = 12, selo = false, style }: {
  url: string; largura: number; altura: number; raio?: number;
  /** Mostra a etiqueta "GIF" no canto. */
  selo?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const player = useVideoPlayer(url, p => { p.loop = true; p.muted = true; p.play(); });
  return (
    <View style={[{ width: largura, height: altura, borderRadius: raio, overflow: 'hidden', backgroundColor: '#0002' }, style]}>
      <VideoView
        player={player}
        style={{ width: largura, height: altura }}
        contentFit="cover"
        nativeControls={false}
        pointerEvents="none"
      />
      {selo && (
        <View style={st.selo}><Text style={st.seloTexto}>GIF</Text></View>
      )}
    </View>
  );
}

/** Caminho de um GIF em vídeo mandado no chat (o nome termina em .gif.mp4). */
export const ehGifDeVideo = (caminho?: string | null) => !!caminho && /\.gif\.(mp4|mov)$/i.test(caminho);

const st = StyleSheet.create({
  selo: { position: 'absolute', left: 6, bottom: 6, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 5, paddingHorizontal: 5, paddingVertical: 1 },
  seloTexto: { color: '#fff', fontSize: 10.5, fontWeight: '900', letterSpacing: 0.4 },
});
