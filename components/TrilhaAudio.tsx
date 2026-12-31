import React, { useMemo, useRef, useState } from 'react';
import { View, StyleSheet, PanResponder } from 'react-native';

// Trilha dos áudios do chat (31/12/2026, pedido do Marcos): tocar ou arrastar
// a bolinha com o dedo volta ou adianta o áudio. Usada na bolha da mensagem de
// voz (AudioMensagem) e na revisão antes de enviar (GravadorAudio).
//
// O gesto é pego já no toque e NÃO é devolvido no meio: senão a lista rolaria,
// ou o "arrastar para responder" (ChatExtras) roubaria o arrasto para a direita.
// Os filhos têm pointerEvents="none" para o `locationX` ser sempre da trilha.
const BOLINHA = 14;
const SEGURAR_MS = 500;
const limitar = (n: number) => Math.min(1, Math.max(0, n));

export default function TrilhaAudio({ progresso, corTrilho, corProgresso, ativa = true, onArrastar, onSoltar, onCancelar, onLongPress }: {
  /** De 0 a 1. */
  progresso: number;
  corTrilho: string;
  corProgresso: string;
  /** false enquanto a duração não é conhecida. */
  ativa?: boolean;
  /** Durante o arrasto (0 a 1): só para mostrar o tempo. */
  onArrastar: (fracao: number) => void;
  /** Soltou o dedo: ir para este ponto. */
  onSoltar: (fracao: number) => void;
  /** O gesto virou outra coisa (segurar, interrupção): esquecer o arrasto. */
  onCancelar: () => void;
  /** Segurar parado continua abrindo o menu da mensagem. */
  onLongPress?: () => void;
}) {
  const [largura, setLargura] = useState(0);
  const r = useRef({ largura, ativa, onArrastar, onSoltar, onCancelar, onLongPress });
  r.current = { largura, ativa, onArrastar, onSoltar, onCancelar, onLongPress };

  const pan = useMemo(() => {
    let inicio = 0;
    let segurou = false;
    let mexeu = false;
    let relogio: ReturnType<typeof setTimeout> | null = null;
    const parar = () => { if (relogio) clearTimeout(relogio); relogio = null; };
    const fracao = (dx: number) => {
      const util = Math.max(1, r.current.largura - BOLINHA);
      return limitar((inicio + dx - BOLINHA / 2) / util);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => r.current.ativa && r.current.largura > 0,
      onMoveShouldSetPanResponder: () => r.current.ativa && r.current.largura > 0,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: e => {
        inicio = e.nativeEvent.locationX;
        segurou = false;
        mexeu = false;
        parar();
        if (r.current.onLongPress) {
          relogio = setTimeout(() => {
            segurou = true;
            r.current.onCancelar();
            r.current.onLongPress?.();
          }, SEGURAR_MS);
        }
      },
      onPanResponderMove: (_e, g) => {
        if (segurou) return;
        if (!mexeu && Math.abs(g.dx) < 4) return;
        mexeu = true;
        parar();
        r.current.onArrastar(fracao(g.dx));
      },
      onPanResponderRelease: (_e, g) => {
        parar();
        if (!segurou) r.current.onSoltar(fracao(g.dx));
      },
      onPanResponderTerminate: () => { parar(); if (!segurou) r.current.onCancelar(); },
    });
  }, []);

  const p = limitar(progresso);
  const x = p * Math.max(0, largura - BOLINHA);
  return (
    <View
      style={st.area}
      onLayout={e => setLargura(e.nativeEvent.layout.width)}
      {...pan.panHandlers}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Posição do áudio"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(p * 100) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={e => {
        if (ativa) onSoltar(limitar(p + (e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1)));
      }}
    >
      <View pointerEvents="none" style={[st.trilho, { backgroundColor: corTrilho }]} />
      <View pointerEvents="none" style={[st.feito, { width: x, backgroundColor: corProgresso }]} />
      <View pointerEvents="none" style={[st.bolinha, { left: x, backgroundColor: corProgresso }]} />
    </View>
  );
}

const st = StyleSheet.create({
  // 30 px de altura: área confortável para o dedo, com a linha fina no meio.
  area: { height: 30, justifyContent: 'center' },
  trilho: { height: 5, borderRadius: 2.5, marginHorizontal: BOLINHA / 2 },
  feito: { position: 'absolute', left: BOLINHA / 2, height: 5, borderRadius: 2.5 },
  bolinha: { position: 'absolute', width: BOLINHA, height: BOLINHA, borderRadius: BOLINHA / 2 },
});
