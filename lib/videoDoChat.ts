// Vídeo nos chats (01/01/2027, pedido do Marcos): aceita vídeo de até 500 MB e
// compacta NO CELULAR antes de subir. Vale para todos os chats: galeria,
// câmera, arquivo e Compartilhar › Peniel.
//
// • 720p (lado maior 1280), 2,5 Mbps, H.264: o mesmo dos Shorts, ~19 MB por
//   minuto. Na tela do celular quase não se nota diferença.
// • Vídeo que já é leve sobe como está: compactar de novo só piora a imagem.
// • O que sobe tem de caber no bucket (250 MB, migração 20270101140000).
// • Os dados de local (GPS) do vídeo não vão junto quando ele é compactado.
import * as FileSystem from 'expo-file-system/legacy';
import { requireOptionalNativeModule } from 'expo-modules-core';
import type { TFunction } from 'i18next';
import { enviarArquivo, tamanhoLocal, VIDEO_MAX_SEGUNDOS, VIDEO_ORIGINAL_MAX_MB, VIDEO_ENVIO_MAX_MB } from './chatGeral';
import { duracaoDoAudio } from './chatAudio';

const MB = 1024 * 1024;
const LADO_MAIOR = 1280;
const BITRATE = 2_500_000;
/** Até aqui (vídeo + som, em bits por segundo) já está leve o bastante. */
const BITRATE_LEVE = 3_200_000;
const LEVE_SEM_DURACAO = 15 * MB;

const KeepAwake = requireOptionalNativeModule<{ activate(tag: string): Promise<void>; deactivate(tag: string): Promise<void> }>('ExpoKeepAwake');
const TAG_TELA = 'peniel-envio-video';

export type ProgressoVideo = { fase: 'compactando' | 'enviando'; pct: number };
export type VideoEnviado = { caminho: string; contentType: string; tamanho: number | null; duracaoMs: number };

export function textoDoProgresso(t: TFunction, p: ProgressoVideo): string {
  return t(p.fase === 'compactando' ? 'chatGeral.videoCompactando' : 'chatGeral.videoEnviando', { pct: p.pct });
}

/** O arquivo escolhido em "Arquivo" é um vídeo? */
export function ehArquivoDeVideo(nome: string, mime?: string | null): boolean {
  return (mime ?? '').toLowerCase().startsWith('video/') || /\.(mp4|mov|m4v)$/i.test(nome);
}

async function compactar(uri: string, onPct: (pct: number) => void): Promise<string> {
  // require tardio: módulo nativo só quando for usar.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { Video } = require('react-native-compressor') as typeof import('react-native-compressor');
  const saida = await Video.compress(uri, {
    compressionMethod: 'manual', maxSize: LADO_MAIOR, bitrate: BITRATE, preserveMetadata: false, progressDivider: 2,
  }, p => onPct(Math.round(p * 100)));
  return saida.startsWith('/') ? `file://${saida}` : saida;
}

/** Confere, compacta se precisar e sobe. Erro = mensagem já traduzida. */
export async function enviarVideoDoChat(o: {
  t: TFunction;
  uri: string;
  mime?: string | null;
  tamanho?: number | null;
  duracaoMs?: number | null;
  autorId: string;
  /** Vazio = Chat da Igreja. */
  destino?: { bucket: string; prefixo: string };
  onProgresso?: (p: ProgressoVideo) => void;
}): Promise<VideoEnviado> {
  const { t } = o;
  const temporarios: string[] = [];
  let ultimo = '';
  const avisar = (fase: ProgressoVideo['fase'], pct: number) => {
    const p = Math.max(0, Math.min(100, pct));
    if (ultimo === `${fase}${p}`) return;
    ultimo = `${fase}${p}`;
    o.onProgresso?.({ fase, pct: p });
  };
  // Tela acesa: com a tela apagada o sistema para o app no meio.
  KeepAwake?.activate(TAG_TELA).catch(() => {});
  try {
    let uri = o.uri;
    const original = o.tamanho || (await tamanhoLocal(uri));
    if (original && original > VIDEO_ORIGINAL_MAX_MB * MB) throw new Error(t('chatGeral.arquivoGrande', { mb: VIDEO_ORIGINAL_MAX_MB }));
    // content:// (Android): copia para o cache. Nem o compactador nem o envio
    // direto leem bem esse endereço, e em base64 um vídeo grande fecha o app.
    // Nome com espaço ou acento (comum no Compartilhar) também: o compactador
    // do iPhone pode fechar o app com um endereço assim.
    if (uri.startsWith('content://') || /[^A-Za-z0-9_\-./:~]/.test(uri)) {
      const ext = /\.mov$/i.test(uri) || (o.mime ?? '').toLowerCase().includes('quicktime') ? 'mov' : 'mp4';
      const copia = `${FileSystem.cacheDirectory}video-chat-${Date.now()}.${ext}`;
      temporarios.push(copia);
      await FileSystem.copyAsync({ from: uri, to: copia });
      uri = copia;
    }
    // Compartilhado ou vindo de "Arquivo" às vezes chega sem a duração.
    const duracaoMs = Math.round(o.duracaoMs || (await duracaoDoAudio(uri).catch(() => null)) || 0);
    if (duracaoMs > VIDEO_MAX_SEGUNDOS * 1000 + 4000) throw new Error(t('chatGeral.videoLongo'));

    let tamanho = original ?? (await tamanhoLocal(uri));
    let ehMov = /\.mov$/i.test(uri.split('?')[0]) || (o.mime ?? '').toLowerCase().includes('quicktime');
    const leve = !!tamanho && tamanho <= VIDEO_ENVIO_MAX_MB * MB
      && (duracaoMs > 0 ? (tamanho * 8000) / duracaoMs <= BITRATE_LEVE : tamanho <= LEVE_SEM_DURACAO);
    if (!leve) {
      avisar('compactando', 0);
      try {
        const menor = await compactar(uri, pct => avisar('compactando', pct));
        const tam = await tamanhoLocal(menor);
        if (menor !== uri) temporarios.push(menor);
        // Só troca se realmente diminuiu.
        if (tam && (!tamanho || tam < tamanho)) { uri = menor; tamanho = tam; ehMov = false; }
      } catch (e) {
        // Segue com o original, se couber.
        console.log('compactar video falhou:', e);
      }
    }
    if (tamanho && tamanho > VIDEO_ENVIO_MAX_MB * MB) throw new Error(t('chatGeral.videoNaoCompactou', { mb: VIDEO_ENVIO_MAX_MB }));

    avisar('enviando', 0);
    const contentType = ehMov ? 'video/quicktime' : 'video/mp4';
    const caminho = await enviarArquivo(uri, o.autorId, ehMov ? 'mov' : 'mp4', contentType, false, o.destino, pct => avisar('enviando', pct));
    return { caminho, contentType, tamanho: tamanho ?? null, duracaoMs: Math.min(VIDEO_MAX_SEGUNDOS * 1000 + 5000, Math.max(1, duracaoMs)) };
  } finally {
    KeepAwake?.deactivate(TAG_TELA).catch(() => {});
    for (const f of temporarios) FileSystem.deleteAsync(f, { idempotent: true }).catch(() => {});
  }
}
