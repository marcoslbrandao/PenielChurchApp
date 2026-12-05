// lib/materiaisDrive.ts
//
// Enviar material do grupo pelo próprio app (05/12/2026). Mesmo caminho da
// página docs/materiais.html: a função `materiais-drive` abre uma sessão de
// envio no Google Drive da igreja (pasta do grupo), o arquivo sobe direto para
// o Google e, no fim, `concluir_upload` sincroniza — o material aparece em
// Materiais na hora e o grupo recebe o push de sempre.
//
// Escolher arquivo usa o expo-document-picker e o upload usa o
// expo-file-system, ambos já no binário desde a 1.6.0: vai por OTA.
import * as FileSystem from 'expo-file-system/legacy';
import { supabase } from './supabase';
import type { ArquivoEscolhido } from './chatGeral';

export const MATERIAL_MAX_BYTES = 200 * 1024 * 1024;
const FN = `${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/materiais-drive`;

async function token(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const t = data.session?.access_token;
  if (!t) throw new Error('Sua sessão expirou. Entre de novo.');
  return t;
}

async function chamar(corpo: Record<string, unknown>): Promise<any> {
  const r = await fetch(FN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token()}` },
    body: JSON.stringify(corpo),
  });
  let d: any = {};
  try { d = await r.json(); } catch { /* corpo vazio */ }
  if (r.status === 401) throw new Error('Sua sessão expirou. Entre de novo.');
  if (!r.ok) throw new Error(d?.error || 'Algo deu errado. Tente de novo.');
  return d;
}

/** Nome no Drive: o título digitado + a extensão do arquivo (ou o nome original). */
export function nomeDoMaterial(titulo: string, nomeArquivo: string): string {
  const t = titulo.trim();
  if (!t) return nomeArquivo;
  const ext = nomeArquivo.match(/\.[A-Za-z0-9]{2,5}$/);
  return t + (ext ? ext[0] : '');
}

export async function tamanhoDoArquivo(a: ArquivoEscolhido): Promise<number> {
  if (a.tamanho) return a.tamanho;
  const info = await FileSystem.getInfoAsync(a.uri);
  return info.exists && 'size' in info ? (info.size ?? 0) : 0;
}

/**
 * Sobe o arquivo para a pasta do grupo no Drive da igreja.
 * `onProgresso` recebe de 0 a 1.
 */
export async function enviarMaterialDoGrupo(params: {
  grupo: string;
  arquivo: ArquivoEscolhido;
  titulo: string;
  onProgresso?: (p: number) => void;
}): Promise<void> {
  const { grupo, arquivo, titulo, onProgresso } = params;
  const tamanho = await tamanhoDoArquivo(arquivo);
  if (!tamanho) throw new Error('Não foi possível ler o arquivo.');
  if (tamanho > MATERIAL_MAX_BYTES) throw new Error('Esse arquivo passa de 200 MB. Para vídeo, use o YouTube e publique como short.');
  const mime = arquivo.mime || 'application/octet-stream';

  const { sessao } = await chamar({
    acao: 'iniciar_upload', grupo, nome: nomeDoMaterial(titulo, arquivo.nome), mime, tamanho,
  });

  const tarefa = FileSystem.createUploadTask(
    sessao,
    arquivo.uri,
    { httpMethod: 'PUT', uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT, headers: { 'Content-Type': mime } },
    p => {
      if (p.totalBytesExpectedToSend > 0) onProgresso?.(p.totalBytesSent / p.totalBytesExpectedToSend);
    },
  );
  let r = await tarefa.uploadAsync().catch(() => null);

  if (!r || r.status < 200 || r.status >= 300) {
    // Outro caminho: a função recebe o arquivo e repassa para o Google.
    const url = `${FN}?acao=enviar&grupo=${encodeURIComponent(grupo)}&sessao=${encodeURIComponent(sessao)}`;
    r = await FileSystem.uploadAsync(url, arquivo.uri, {
      httpMethod: 'POST',
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      headers: { 'Content-Type': mime, Authorization: `Bearer ${await token()}` },
    });
    if (r.status < 200 || r.status >= 300) throw new Error('Não foi possível enviar. Confira a internet e tente de novo.');
  }

  onProgresso?.(1);
  await chamar({ acao: 'concluir_upload', grupo });
}
