// lib/chatCartoes.ts
//
// Cartões dos chats (pedido do Marcos, 03/12/2026), iguais em TODOS os chats
// (Igreja, grupos, Banda, conversas privadas e grupos de conversa):
//   • pedido de oração, com o botão "Estou orando" (quem pediu recebe aviso);
//   • evento com presença (Vou / Talvez / Não vou);
//   • versículo (vem da Bíblia do app, com "Abrir na Bíblia");
//   • contato de um membro (abre a conversa privada).
// Mais: mensagens favoritas (estrela) e "apagar só para mim".
// Regras no banco: migração 20261203200000_chat_cartoes_favoritas.

import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { decode } from 'base64-arraybuffer';
import { supabase } from './supabase';
import type { MensagemGeral } from './chatGeral';
import { chaveDaFonte, paraLinha, type FonteChat } from './chatFonte';
import { erroDaConversa } from './conversas';
import { TEXTO_CHAT_MAX } from './chatAnexos';
import type { TFunction } from 'i18next';

export type TipoCartao = 'oracao' | 'evento' | 'versiculo' | 'contato' | 'localizacao';
export type RespostaCartao = 'orando' | 'vou' | 'talvez' | 'nao';

export type DadosOracao = { pedido: string };
export type DadosEvento = { titulo: string; data?: string; hora?: string; local?: string; agenda_id?: string; imagem?: string; grupo_evento_id?: string };
export type DadosVersiculo = { ref: string; texto: string; versao?: string; livro?: string; capitulo?: number; versiculo?: number };
export type DadosContato = { user_id: string; nome: string };
/** Localização (1.8.0): ponto fixo ou ao vivo até `ate`. */
export type DadosLocalizacao = { lat: number; lng: number; ao_vivo?: boolean; ate?: string; endereco?: string };

export type Cartao = {
  id: string;
  tipo: TipoCartao;
  dados: any;
  autor_id: string;
  minha: RespostaCartao | null;
  /** Nomes de quem respondeu, por resposta. */
  respostas: Partial<Record<RespostaCartao, string[]>>;
};

/** Texto que vai na mensagem: é o que as versões antigas do app mostram. */
export function textoDoCartao(tipo: TipoCartao, dados: any): string {
  switch (tipo) {
    case 'oracao': return `🙏 ${dados.pedido}`;
    case 'evento': return `📅 ${dados.titulo}${dados.data ? ` · ${dataCurta(dados.data)}` : ''}${dados.hora ? ` · ${dados.hora}` : ''}`;
    case 'versiculo': return `📖 ${dados.texto} (${dados.ref})`;
    case 'contato': return `👤 ${dados.nome}`;
    case 'localizacao': return dados.ao_vivo ? '📍 Localização ao vivo' : `📍 Localização${dados.endereco ? `: ${dados.endereco}` : ''}`;
  }
}

/** AAAA-MM-DD → DD/MM/AAAA (padrão do app). */
export function dataCurta(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

/** DD/MM/AAAA → AAAA-MM-DD (ou null se inválida). */
export function dataISO(br: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(br.trim());
  if (!m) return null;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  if (d.getDate() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1) return null;
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

// ── Imagem do cartão de evento (10/12/2026) ─────────────────────────────────
// Bucket público 'eventos', pasta chat/<id da pessoa>/ (regra no Storage).
/** Abre a galeria. Devolve o arquivo local, 'sem_permissao' ou null (cancelou). */
export async function escolherImagemDoEvento(): Promise<string | 'sem_permissao' | null> {
  const p = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!p.granted) return 'sem_permissao';
  const r = await ImagePicker.launchImageLibraryAsync({
    // No iOS o corte do sistema é sempre quadrado: lá a foto vai inteira.
    mediaTypes: ['images'], allowsEditing: Platform.OS === 'android', aspect: [2, 1], quality: 0.7,
  });
  if (r.canceled || !r.assets?.[0]) return null;
  return r.assets[0].uri;
}

export async function enviarImagemDoEvento(uriLocal: string, userId: string): Promise<string> {
  const ext = (uriLocal.split('.').pop()?.toLowerCase() ?? 'jpg') === 'png' ? 'png' : 'jpg';
  const base64 = await FileSystem.readAsStringAsync(uriLocal, { encoding: FileSystem.EncodingType.Base64 });
  const caminho = `chat/${userId}/${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from('eventos')
    .upload(caminho, decode(base64), { contentType: ext === 'png' ? 'image/png' : 'image/jpeg', upsert: true });
  if (error) throw error;
  return supabase.storage.from('eventos').getPublicUrl(caminho).data.publicUrl;
}

/** Líder no chat do grupo: cria o evento na aba do grupo + Agenda + cartão no chat. */
export async function criarEventoDoGrupoPeloChat(grupo: string, d: DadosEvento, cor: string): Promise<void> {
  const { error } = await supabase.rpc('criar_evento_do_grupo_pelo_chat', {
    p_grupo: grupo, p_titulo: d.titulo, p_data: d.data, p_hora: d.hora ?? null, p_local: d.local ?? null,
    p_imagem: d.imagem ?? null, p_cor: cor,
  });
  if (error) throw error;
}

export async function criarCartao(chave: string, tipo: TipoCartao, dados: object): Promise<string> {
  const { data, error } = await supabase.rpc('criar_cartao', { p_chave: chave, p_tipo: tipo, p_dados: dados });
  if (error) throw error;
  return String(data);
}

export async function lerCartao(id: string): Promise<Cartao | null> {
  const { data, error } = await supabase.rpc('cartao_resultado', { p_cartao: id });
  return error ? null : ((data as Cartao | null) ?? null);
}

/** null = tirar a minha resposta. */
export async function responderCartao(id: string, resposta: RespostaCartao | null): Promise<boolean> {
  const { data, error } = await supabase.rpc('responder_cartao', { p_cartao: id, p_resposta: resposta });
  return !error && data === true;
}

/** Cria o cartão e manda a mensagem num chat qualquer (ex.: versículo vindo
 *  da Bíblia, ou um cartão encaminhado). */
export async function enviarCartaoPara(t: TFunction, destino: FonteChat, tipo: TipoCartao, dados: object, userId: string, autorNome: string): Promise<void> {
  const id = await criarCartao(chaveDaFonte(destino), tipo, dados);
  const c = await lerCartao(id);
  const texto = textoDoCartao(tipo, c?.dados ?? dados).slice(0, TEXTO_CHAT_MAX);
  const { error } = await supabase.from(destino.tabela)
    .insert(paraLinha(destino, { tipo: 'texto', texto, cartao_id: id, resposta_a: null }, userId, autorNome));
  if (error) {
    const traduzido = erroDaConversa(t, error.message);
    throw traduzido ? new Error(traduzido) : error;
  }
}

// ── Favoritas (estrela) ─────────────────────────────────────────────────────
export type Favorita = {
  mensagem_id: string; chave: string; autor_nome: string | null; tipo: string;
  texto: string | null; enviada_em: string | null; created_at: string;
};

export async function minhasFavoritas(chave?: string): Promise<Favorita[]> {
  let q = supabase.from('chat_favoritas')
    .select('mensagem_id, chave, autor_nome, tipo, texto, enviada_em, created_at')
    .order('created_at', { ascending: false }).limit(300);
  if (chave) q = q.eq('chave', chave);
  const { data, error } = await q;
  return error ? [] : ((data ?? []) as Favorita[]);
}

export async function idsFavoritos(chave: string): Promise<Set<string>> {
  const { data } = await supabase.from('chat_favoritas').select('mensagem_id').eq('chave', chave);
  return new Set(((data ?? []) as { mensagem_id: string }[]).map(f => f.mensagem_id));
}

export async function favoritar(chave: string, m: MensagemGeral, resumo: string, userId: string): Promise<boolean> {
  const { error } = await supabase.from('chat_favoritas').upsert({
    user_id: userId, mensagem_id: m.id, chave, autor_nome: m.autor_nome, tipo: m.tipo,
    texto: (m.tipo === 'texto' ? m.texto : resumo)?.slice(0, TEXTO_CHAT_MAX) ?? null, enviada_em: m.created_at,
  }, { onConflict: 'user_id,mensagem_id' });
  return !error;
}

export async function desfavoritar(mensagemId: string, userId: string): Promise<boolean> {
  const { error } = await supabase.from('chat_favoritas').delete().eq('user_id', userId).eq('mensagem_id', mensagemId);
  return !error;
}

// ── Apagar só para mim ──────────────────────────────────────────────────────
export async function idsOcultos(): Promise<Set<string>> {
  const { data } = await supabase.from('chat_ocultas').select('mensagem_id').order('created_at', { ascending: false }).limit(5000);
  return new Set(((data ?? []) as { mensagem_id: string }[]).map(o => o.mensagem_id));
}

export async function ocultarParaMim(mensagemId: string, userId: string): Promise<boolean> {
  const { error } = await supabase.from('chat_ocultas').upsert({ user_id: userId, mensagem_id: mensagemId }, { onConflict: 'user_id,mensagem_id' });
  return !error;
}

// ── Mídia, links e documentos da conversa ───────────────────────────────────
const RE_LINK = /\bhttps?:\/\/[^\s<>"')]+/gi;

export function linksDoTexto(texto: string | null | undefined): string[] {
  return (texto ?? '').match(RE_LINK) ?? [];
}
