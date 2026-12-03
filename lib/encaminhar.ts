// lib/encaminhar.ts
//
// Encaminhar uma mensagem para outro chat (01/12/2026, como no WhatsApp).
// Texto vai como texto. Foto, vídeo, áudio e arquivo são baixados do chat de
// origem e enviados de novo no destino: cada chat guarda os arquivos no seu
// próprio lugar (e com as suas regras de acesso), então não dá para só
// apontar para o arquivo do outro.

import * as FileSystem from 'expo-file-system/legacy';
import type { TFunction } from 'i18next';
import { supabase } from './supabase';
import { enviarArquivo, urlDaMidia, apagarMidia, type MensagemGeral } from './chatGeral';
import { type FonteChat, fonteIgreja, fonteGrupo, fonteBanda, fontePrivada, fonteGrupoConversa, paraLinha, COR_IGREJA, COR_GRUPO_CONVERSA, COR_PRIVADA } from './chatFonte';
import { minhasConversas } from './conversas';
import { erroDaConversa } from './conversas';
import { lerCartao, enviarCartaoPara } from './chatCartoes';

export type DestinoEncaminhar = { id: string; nome: string; icone: string; cor: string; fonte: FonteChat };

const GRUPOS: { id: string; chave: string; padrao: string; icone: string; cor: string }[] = [
  { id: 'mulheres', chave: 'grupos.mulheresNome', padrao: 'Grupo de Mulheres', icone: 'flower-outline', cor: '#C2185B' },
  { id: 'homens', chave: 'grupos.homensNome', padrao: 'Grupo de Homens', icone: 'shield-outline', cor: '#1565C0' },
  { id: 'jovens', chave: 'grupos.jovensNome', padrao: 'Peniel Alive', icone: 'flash-outline', cor: '#4A1AA8' },
  { id: 'estudo_biblico', chave: 'grupos.estudoBiblicoNome', padrao: 'Estudo Bíblico', icone: 'book-outline', cor: '#2E7D32' },
  { id: 'infantil', chave: 'compartilhar.infantil', padrao: 'Ministério Infantil', icone: 'happy-outline', cor: '#EF6C00' },
];

/** Todos os chats em que a pessoa pode escrever. */
export async function destinosParaEncaminhar(t: TFunction, userId: string): Promise<DestinoEncaminhar[]> {
  const [{ data: perfil }, { data: liderados }, { data: grupos }, conversas] = await Promise.all([
    supabase.from('profiles').select('role, banda_acesso').eq('id', userId).single(),
    supabase.from('group_leaders').select('grupo').eq('profile_id', userId),
    supabase.rpc('meus_grupos'),
    minhasConversas(),
  ]);
  const admin = (perfil as any)?.role === 'admin';
  const meus = new Set<string>([
    ...((grupos ?? []) as string[]),
    ...(((liderados ?? []) as { grupo: string }[]).map(l => l.grupo)),
  ]);
  const lista: DestinoEncaminhar[] = [
    { id: 'geral', nome: t('chatGeral.titulo'), icone: 'chatbubbles', cor: COR_IGREJA, fonte: fonteIgreja(t) },
  ];
  for (const c of conversas) {
    lista.push(c.grupo
      ? { id: `privada:${c.conversa_id}`, nome: c.outro_nome, icone: 'people', cor: COR_GRUPO_CONVERSA,
          fonte: fonteGrupoConversa(t, c.conversa_id, c.outro_nome, c.membros ?? 0) }
      : { id: `privada:${c.conversa_id}`, nome: c.outro_nome, icone: 'person', cor: COR_PRIVADA,
          fonte: fontePrivada(t, c.conversa_id, c.outro_nome, c.protegida) });
  }
  for (const g of GRUPOS) {
    if (admin || meus.has(g.id)) {
      const nome = t(g.chave, g.padrao);
      lista.push({ id: `grupo:${g.id}`, nome, icone: g.icone, cor: g.cor, fonte: fonteGrupo(t, g.id, nome, g.cor) });
    }
  }
  if (admin || (perfil as any)?.banda_acesso) {
    lista.push({ id: 'banda', nome: t('chatGeral.tituloBanda'), icone: 'musical-notes', cor: '#F2A93B', fonte: fonteBanda(t, '#F2A93B') });
  }
  return lista;
}

function extensao(caminho: string): string {
  return (caminho.split('?')[0].split('.').pop() ?? 'bin').toLowerCase();
}

function contentTypeDe(m: MensagemGeral, ext: string): string {
  if (m.midia_mime) return m.midia_mime;
  if (m.tipo === 'audio') return 'audio/mp4';
  if (m.tipo === 'video') return ext === 'mov' ? 'video/quicktime' : 'video/mp4';
  if (ext === 'png') return 'image/png';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'webp') return 'image/webp';
  return 'image/jpeg';
}

/** Manda uma cópia da mensagem no chat de destino. */
export async function encaminhar(o: {
  t: TFunction; msg: MensagemGeral; origem: FonteChat; destino: FonteChat; userId: string; autorNome: string;
}): Promise<void> {
  const { msg, origem, destino, userId, autorNome } = o;
  // Cartão (oração, evento, versículo, contato): um cartão novo no destino,
  // com as respostas zeradas (03/12/2026).
  if (msg.cartao_id) {
    const c = await lerCartao(msg.cartao_id);
    if (c) { await enviarCartaoPara(o.t, destino, c.tipo, c.dados, userId, autorNome); return; }
  }
  const base: Partial<MensagemGeral> = { tipo: msg.tipo, texto: msg.texto ?? '', resposta_a: null };
  let novoCaminho: string | null = null;

  if (msg.tipo !== 'texto' && msg.midia_path) {
    const ext = extensao(msg.midia_path);
    const url = await urlDaMidia(msg.midia_path, origem.bucket);
    const local = `${FileSystem.cacheDirectory}encaminhar-${Date.now()}.${ext}`;
    const d = await FileSystem.downloadAsync(url, local);
    if (d.status < 200 || d.status >= 300) throw new Error(o.t('chatGeral.erroEnviarTexto'));
    const destinoUpload = destino.prefixo ? { bucket: destino.bucket, prefixo: destino.prefixo } : undefined;
    novoCaminho = await enviarArquivo(d.uri, userId, ext, contentTypeDe(msg, ext), true, destinoUpload);
    Object.assign(base, {
      midia_path: novoCaminho,
      midia_largura: msg.midia_largura, midia_altura: msg.midia_altura, duracao_ms: msg.duracao_ms,
      midia_nome: msg.midia_nome ?? null, midia_tamanho: msg.midia_tamanho ?? null, midia_mime: msg.midia_mime ?? null,
    });
  } else {
    base.tipo = 'texto';
  }

  const { error } = await supabase.from(destino.tabela).insert(paraLinha(destino, base, userId, autorNome));
  if (error) {
    if (novoCaminho) apagarMidia(novoCaminho, destino.bucket);
    const traduzido = erroDaConversa(o.t, error.message);
    throw traduzido ? new Error(traduzido) : error;
  }
}
