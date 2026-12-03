// lib/audioDoChat.ts
//
// O áudio que está tocando nos chats mora AQUI, fora da bolha (03/12/2026).
// Pedido do Marcos: "quando alguém manda mensagem, o áudio para". A bolha da
// mensagem de voz pode ser desmontada e montada de novo quando a lista muda
// (chega mensagem nova, a tela se ajusta); com o player dentro dela, isso
// cortava o áudio. Agora a bolha só se pendura no player daqui.
//
// Também usado pelas notificações: enquanto um áudio toca, a notificação que
// chega com o app aberto aparece sem som — o som da notificação tomava o
// áudio do celular (principalmente no Android) e pausava a mensagem.
import type { AudioPlayer } from 'expo-audio';

let atual: { caminho: string; player: AudioPlayer } | null = null;

export function playerDoChat(caminho: string): AudioPlayer | null {
  return atual && atual.caminho === caminho ? atual.player : null;
}

export function guardarPlayerDoChat(caminho: string, player: AudioPlayer): void {
  if (atual && atual.player !== player) pararAudioDoChat();
  atual = { caminho, player };
}

export function ehOPlayerAtual(player: AudioPlayer | null): boolean {
  return !!player && atual?.player === player;
}

/** Para e solta o áudio do chat (ao fechar o chat, ao tocar outro, no fim). */
export function pararAudioDoChat(): void {
  const a = atual;
  atual = null;
  if (a) { try { a.player.pause(); a.player.remove(); } catch { /* já liberado */ } }
}

export function audioDoChatTocando(): boolean {
  try { return !!atual?.player.playing; } catch { return false; }
}
