import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { aplicarSaida, alternarSaida, useSaidaAudio, sensorDeProximidade } from '../lib/saidaAudio';
import { urlDoAudio, formatarTempo, esperarCarregar } from '../lib/chatAudio';
import TrilhaAudio from './TrilhaAudio';
import { playerDoChat, guardarPlayerDoChat, ehOPlayerAtual, pararAudioDoChat } from '../lib/audioDoChat';

// Velocidade do áudio (01/12/2026, como no WhatsApp): 1× → 1,5× → 2×. Fica
// lembrada entre as mensagens enquanto o app está aberto.
const VELOCIDADES = [1, 1.5, 2] as const;
let velocidadeAtual: number = 1;
const rotuloVelocidade = (v: number) => (v === 1.5 ? '1,5×' : `${v}×`);

// Bolha de mensagem de voz: play/pausa, trilha que se arrasta com o dedo para
// voltar ou adiantar (31/12/2026) e, embaixo dela, tempo, velocidade e saída.
//
// Um áudio por vez no chat inteiro: quem controla é o pai, pelo `ativo`.
// Tocar outro áudio desliga este (ativo vira false → pausa e solta o player).
// O player só é criado no primeiro toque — criar um por mensagem ao abrir o
// chat baixaria todos os áudios da conversa sem ninguém pedir.
export default function AudioMensagem({
  caminho, duracaoMs, ativo, onAtivar, onTerminar, corTexto, corTrilho, corProgresso, onLongPress, obterUrl,
}: {
  caminho: string;
  duracaoMs: number | null;
  ativo: boolean;
  onAtivar: () => void;
  onTerminar: () => void;
  corTexto: string;
  corTrilho: string;
  corProgresso: string;
  onLongPress?: () => void;
  /** De onde vem a URL assinada. Padrão: bucket `chat-audio` (grupos). O
   *  Chat da Igreja passa a dele (bucket `chat-geral`). */
  obterUrl?: (caminho: string) => Promise<string>;
}) {
  // O player mora em lib/audioDoChat (03/12/2026): se esta bolha for montada de
  // novo (chegou mensagem nova), ela se pendura no áudio que já está tocando.
  const playerRef = useRef<AudioPlayer | null>(playerDoChat(caminho));
  const assinatura = useRef<{ remove(): void } | null>(null);
  const onTerminarRef = useRef(onTerminar);
  onTerminarRef.current = onTerminar;
  const [carregando, setCarregando] = useState(false);
  const [tocando, setTocando] = useState(() => { try { return !!playerRef.current?.playing; } catch { return false; } });
  const [atual, setAtual] = useState(() => { try { return playerRef.current?.currentTime ?? 0; } catch { return 0; } });
  const [total, setTotal] = useState((duracaoMs ?? 0) / 1000);
  const [erro, setErro] = useState(false);
  // Com o dedo na trilha, o tempo do player não mexe a bolinha.
  const arrastando = useRef(false);
  const saida = useSaidaAudio();
  const [veloc, setVeloc] = useState(velocidadeAtual);

  const aplicarVelocidade = (p: AudioPlayer | null, v: number) => {
    if (!p) return;
    try { (p as any).setPlaybackRate?.(v, 'high'); } catch { /* binário antigo */ }
  };
  const trocarVelocidade = () => {
    const i = VELOCIDADES.indexOf(veloc as typeof VELOCIDADES[number]);
    const v = VELOCIDADES[(i + 1) % VELOCIDADES.length];
    velocidadeAtual = v;
    setVeloc(v);
    aplicarVelocidade(playerRef.current, v);
  };

  const desassinar = () => { try { assinatura.current?.remove(); } catch { /* player já solto */ } assinatura.current = null; };

  const soltar = () => {
    const p = playerRef.current;
    playerRef.current = null;
    desassinar();
    if (ehOPlayerAtual(p)) pararAudioDoChat();
    setTocando(false);
  };

  const assinar = (novo: AudioPlayer) => {
    desassinar();
    assinatura.current = novo.addListener('playbackStatusUpdate', st => {
      if (playerRef.current !== novo || !ehOPlayerAtual(novo)) return;
      if (st.duration > 0) setTotal(st.duration);
      if (!arrastando.current) setAtual(st.currentTime);
      // Só depois de carregar: antes disso `playing` é false e o ícone piscaria.
      if (st.isLoaded) { setCarregando(false); setTocando(st.playing); }
      if (st.didJustFinish) {
        soltar();
        setAtual(0);
        onTerminarRef.current();
      }
    });
  };

  // Sensor de proximidade só enquanto este áudio toca (encostar no rosto
  // passa para o ouvido e apaga a tela, como no WhatsApp).
  useEffect(() => {
    if (!tocando) return;
    sensorDeProximidade(true);
    return () => { sensorDeProximidade(false); };
  }, [tocando]);

  // Outro áudio começou (ou o chat fechou): para este. Na primeira vez, se a
  // bolha nasceu já pendurada num áudio tocando, avisa o pai em vez de parar.
  const primeira = useRef(true);
  useEffect(() => {
    if (primeira.current) {
      primeira.current = false;
      if (playerRef.current) { assinar(playerRef.current); if (!ativo) onAtivar(); }
      return;
    }
    if (!ativo && playerRef.current) soltar();
  }, [ativo]);
  // Desmontar a bolha NÃO para o áudio (só larga a assinatura).
  useEffect(() => () => desassinar(), []);

  const alternar = async (de = 0) => {
    const p = playerRef.current;
    if (p) {
      if (p.playing) { p.pause(); setTocando(false); } else { p.play(); setTocando(true); }
      return;
    }
    setErro(false);
    setCarregando(true);
    onAtivar();
    try {
      // Sem `playsInSilentMode`, no iPhone com a chave de silêncio ligada o
      // áudio "toca" mudo e parece defeito. `allowsRecording: false` devolve a
      // saída para o alto-falante depois de uma gravação (senão vai pro fone
      // de ouvido, baixinho).
      // Alto-falante ou ouvido, conforme o botão da bolha (lib/saidaAudio).
      await aplicarSaida();
      const url = await (obterUrl ?? urlDoAudio)(caminho);
      // Áudio curto: atualiza mais vezes, para a bolinha deslizar sem saltos.
      const novo = createAudioPlayer({ uri: url }, { updateInterval: total > 0 && total <= 60 ? 100 : 250 });
      guardarPlayerDoChat(caminho, novo);
      playerRef.current = novo;
      assinar(novo);
      if (de > 0) {
        await esperarCarregar(novo);
        if (playerRef.current !== novo) return;
        await novo.seekTo(de);
        arrastando.current = false;
        if (playerRef.current !== novo) return;
      }
      novo.play();
      aplicarVelocidade(novo, velocidadeAtual);
      setVeloc(velocidadeAtual);
      setTocando(true);
    } catch {
      setCarregando(false);
      setErro(true);
      soltar();
    }
  };

  // Trilha: soltou o dedo, vai para o ponto. Tocando, segue dali; pausado,
  // espera o play; ainda não carregado, começa a tocar dali.
  const irPara = async (fracao: number) => {
    const alvo = Math.max(0, Math.min(fracao * total, total - 0.3));
    arrastando.current = true;
    setAtual(alvo);
    const p = playerRef.current;
    if (!p) { await alternar(alvo); arrastando.current = false; return; }
    try { await p.seekTo(alvo); } catch { /* player solto */ }
    arrastando.current = false;
  };

  const progresso = total > 0 ? Math.min(1, atual / total) : 0;
  const icone = erro ? 'alert-circle' : tocando ? 'pause' : 'play';

  return (
    <TouchableOpacity
      style={st.linha}
      onPress={() => alternar(playerRef.current ? 0 : atual)}
      onLongPress={onLongPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={tocando ? 'Pausar mensagem de voz' : 'Tocar mensagem de voz'}
    >
      <View style={[st.botao, { borderColor: corTexto }]}>
        {carregando && tocando
          ? <ActivityIndicator size="small" color={corTexto} />
          : <Ionicons name={icone} size={18} color={corTexto} style={icone === 'play' ? { marginLeft: 2 } : undefined} />}
      </View>
      <View style={{ flex: 1 }}>
        <TrilhaAudio
          progresso={progresso}
          corTrilho={corTrilho}
          corProgresso={corProgresso}
          ativa={total > 0}
          onArrastar={f => { arrastando.current = true; setAtual(f * total); }}
          onSoltar={irPara}
          onCancelar={() => { arrastando.current = false; }}
          onLongPress={onLongPress}
        />
        <View style={st.rodape}>
          <Text style={[st.tempo, { color: corTexto }]}>
            {erro ? 'Não foi possível tocar. Toque para tentar de novo.'
              : tocando || atual > 0 ? `${formatarTempo(atual)} / ${formatarTempo(total)}` : formatarTempo(total)}
          </Text>
          {(tocando || atual > 0) && (
            <TouchableOpacity
              onPress={trocarVelocidade}
              hitSlop={8}
              style={[st.veloc, { borderColor: corTexto }]}
              accessibilityLabel={`Velocidade ${rotuloVelocidade(veloc)}`}
            >
              <Text style={[st.velocTexto, { color: corTexto }]}>{rotuloVelocidade(veloc)}</Text>
            </TouchableOpacity>
          )}
          {tocando && (
            // Alto-falante ↔ ouvido, enquanto toca (como no WhatsApp).
            <TouchableOpacity
              onPress={alternarSaida}
              hitSlop={8}
              style={[st.saida, { borderColor: corTexto }]}
              accessibilityLabel={saida === 'ouvido' ? 'Ouvir no alto-falante' : 'Ouvir no ouvido'}
            >
              <Ionicons name={saida === 'ouvido' ? 'ear' : 'volume-high'} size={14} color={corTexto} />
            </TouchableOpacity>
          )}
        </View>
      </View>
    </TouchableOpacity>
  );
}

const st = StyleSheet.create({
  linha: { flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 250, paddingVertical: 2 },
  botao: { width: 36, height: 36, borderRadius: 18, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  // Altura fixa: a bolha não muda de tamanho quando os botões aparecem.
  rodape: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 26, paddingLeft: 7 },
  tempo: { flex: 1, fontSize: 11, fontVariant: ['tabular-nums'] },
  veloc: { minWidth: 38, height: 24, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, opacity: 0.9 },
  velocTexto: { fontSize: 11.5, fontWeight: '800' },
  saida: { width: 26, height: 26, borderRadius: 13, borderWidth: 1, alignItems: 'center', justifyContent: 'center', opacity: 0.85 },
});
