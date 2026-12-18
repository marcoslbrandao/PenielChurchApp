// lib/chatRecursos.ts
//
// Recursos do WhatsApp nos chats (pedido do Marcos, 01/12/2026), iguais em
// todos: Igreja, grupos, Banda, conversas privadas e grupos de conversa.
// As regras moram no banco (migração 20261201150000_chat_recursos_whatsapp).
// Cada chat é uma CHAVE: 'geral' · 'grupo:<g>' · 'banda' · 'privada:<id>'
// (a mesma de chaveDaFonte).

import * as FileSystem from 'expo-file-system/legacy';
import { supabase } from './supabase';

// ── Editar (até 15 min) ─────────────────────────────────────────────────────
export const EDITAR_MINUTOS = 15;

export function aindaPodeEditar(criadaEm: string): boolean {
  return Date.now() - new Date(criadaEm).getTime() < EDITAR_MINUTOS * 60 * 1000;
}

/** 'ok' | 'prazo' | 'sem_acesso' | 'vazia' | 'nao_texto' | 'erro' */
export async function editarMensagem(chave: string, id: string, texto: string): Promise<string> {
  const { data, error } = await supabase.rpc('editar_mensagem', { p_chave: chave, p_id: id, p_texto: texto });
  return error ? 'erro' : String(data);
}

// ── Fixar ───────────────────────────────────────────────────────────────────
export type Fixada = { chave: string; mensagem_id: string; autor_nome: string | null; resumo: string | null };

export async function lerFixada(chave: string): Promise<Fixada | null> {
  const { data } = await supabase.from('chat_fixadas').select('chave, mensagem_id, autor_nome, resumo').eq('chave', chave).maybeSingle();
  return (data as Fixada | null) ?? null;
}

/** mensagem nula = desafixar. 'ok' | 'sem_acesso' | 'nao_achei' | 'erro' */
export async function fixarMensagem(chave: string, mensagemId: string | null): Promise<string> {
  const { data, error } = await supabase.rpc('fixar_mensagem', { p_chave: chave, p_mensagem: mensagemId });
  return error ? 'erro' : String(data);
}

export async function possoModerar(chave: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('posso_moderar_chave', { p_chave: chave });
  return !error && data === true;
}

// ── Enquetes ────────────────────────────────────────────────────────────────
export type OpcaoEnquete = { texto: string; votos: number; nomes: string[] };
export type Enquete = {
  id: string; pergunta: string; multipla: boolean; autor_id: string;
  pessoas: number; meus: number[]; opcoes: OpcaoEnquete[];
};

export async function criarEnquete(chave: string, pergunta: string, opcoes: string[], multipla: boolean): Promise<string> {
  const { data, error } = await supabase.rpc('criar_enquete', {
    p_chave: chave, p_pergunta: pergunta, p_opcoes: opcoes, p_multipla: multipla,
  });
  if (error) throw error;
  return String(data);
}

export async function resultadoEnquete(id: string): Promise<Enquete | null> {
  const { data, error } = await supabase.rpc('enquete_resultado', { p_enquete: id });
  return error ? null : ((data as Enquete | null) ?? null);
}

export async function votarEnquete(id: string, opcoes: number[]): Promise<boolean> {
  const { data, error } = await supabase.rpc('votar_enquete', { p_enquete: id, p_opcoes: opcoes });
  return !error && data === true;
}

// ── @Menção ─────────────────────────────────────────────────────────────────
export type Participante = { user_id: string; nome: string; foto: string | null };

const cacheParticipantes = new Map<string, { quando: number; lista: Participante[] }>();

export async function participantesDoChat(chave: string): Promise<Participante[]> {
  const c = cacheParticipantes.get(chave);
  if (c && Date.now() - c.quando < 5 * 60 * 1000) return c.lista;
  const { data, error } = await supabase.rpc('participantes_do_chat', { p_chave: chave });
  const lista = error ? [] : ((data ?? []) as Participante[]);
  cacheParticipantes.set(chave, { quando: Date.now(), lista });
  return lista;
}

/** A palavra que está sendo digitada depois de um "@" (ou null). */
export function buscaDeMencao(texto: string, cursor: number): { inicio: number; termo: string } | null {
  const antes = texto.slice(0, cursor);
  const m = /(^|\s)@([^\s@*]{0,30})$/.exec(antes);
  if (!m) return null;
  return { inicio: antes.length - m[2].length - 1, termo: m[2] };
}

/** Troca o "@termo" pelo nome em negrito ("*@Maria Souza* "), que já sai
 *  destacado com o negrito dos chats. */
export function inserirMencao(texto: string, inicio: number, cursor: number, nome: string): { texto: string; cursor: number } {
  const marca = `*@${nome.trim()}* `;
  const novo = texto.slice(0, inicio) + marca + texto.slice(cursor);
  return { texto: novo, cursor: inicio + marca.length };
}

/** Só as menções cujo nome ainda está no texto na hora de enviar. */
export function mencoesNoTexto(texto: string, escolhidas: Map<string, string>): string[] {
  const ids: string[] = [];
  escolhidas.forEach((nome, id) => { if (texto.includes(`@${nome.trim()}`)) ids.push(id); });
  return ids.slice(0, 20);
}

// ── Silenciar ───────────────────────────────────────────────────────────────
// O Chat da Igreja usa a chave que já existe no Perfil (profiles.push_chat_igreja).
// Desde 18/12/2026 ele respeita o tempo como os outros chats: 8 h e 1 semana
// desligam a chave do Perfil e guardam o "até" em chat_mudos (chave 'geral');
// o servidor religa sozinho quando vence (reativar_chat_igreja_vencido).
export async function estaSilenciado(chave: string, userId: string): Promise<boolean> {
  if (chave === 'geral') {
    const { data } = await supabase.from('profiles').select('push_chat_igreja').eq('id', userId).maybeSingle();
    return (data as { push_chat_igreja?: boolean } | null)?.push_chat_igreja === false;
  }
  const { data } = await supabase.from('chat_mudos').select('ate').eq('user_id', userId).eq('chave', chave).maybeSingle();
  if (!data) return false;
  const ate = (data as { ate: string | null }).ate;
  return !ate || new Date(ate).getTime() > Date.now();
}

/** horas: 8, 168 (1 semana) ou null (sempre). `false` = voltar a avisar. */
export async function silenciar(chave: string, userId: string, horas: number | null | false): Promise<boolean> {
  if (chave === 'geral') {
    const { error } = await supabase.from('profiles').update({ push_chat_igreja: horas === false }).eq('id', userId);
    if (error) return false;
    if (horas === false || horas == null) {
      // Voltar a avisar ou "Sempre": sem prazo para religar.
      await supabase.from('chat_mudos').delete().eq('user_id', userId).eq('chave', 'geral');
    } else {
      const ate = new Date(Date.now() + horas * 3600 * 1000).toISOString();
      await supabase.from('chat_mudos').upsert({ user_id: userId, chave: 'geral', ate }, { onConflict: 'user_id,chave' });
    }
    return true;
  }
  if (horas === false) {
    const { error } = await supabase.from('chat_mudos').delete().eq('user_id', userId).eq('chave', chave);
    return !error;
  }
  const ate = horas == null ? null : new Date(Date.now() + horas * 3600 * 1000).toISOString();
  const { error } = await supabase.from('chat_mudos').upsert({ user_id: userId, chave, ate }, { onConflict: 'user_id,chave' });
  return !error;
}

// ── Tiques ✓✓ (conversas privadas e grupos de conversa) ─────────────────────
export async function leituraDosOutros(conversa: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('leitura_dos_outros', { p_conversa: conversa });
  return error ? null : ((data as string | null) ?? null);
}

// ── Grupo de conversa: foto, descrição, admins ──────────────────────────────
export type DadosGrupo = {
  nome: string; descricao: string | null; foto_path: string | null;
  so_admins: boolean; dono: string; sou_admin: boolean;
};

export async function dadosDoGrupo(conversa: string): Promise<DadosGrupo | null> {
  const { data, error } = await supabase.rpc('grupo_conversa_dados', { p_conversa: conversa });
  return error ? null : ((data as DadosGrupo | null) ?? null);
}

export async function configurarGrupo(conversa: string, campos: {
  descricao?: string | null; fotoPath?: string | null; soAdmins?: boolean | null; tirarFoto?: boolean;
}): Promise<boolean> {
  const { data, error } = await supabase.rpc('grupo_conversa_configurar', {
    p_conversa: conversa,
    p_descricao: campos.descricao ?? null,
    p_foto_path: campos.fotoPath ?? null,
    p_so_admins: campos.soAdmins ?? null,
    p_tirar_foto: campos.tirarFoto ?? false,
  });
  return !error && data === true;
}

export async function definirAdmin(conversa: string, userId: string, admin: boolean): Promise<boolean> {
  const { data, error } = await supabase.rpc('grupo_conversa_admin', { p_conversa: conversa, p_user: userId, p_admin: admin });
  return !error && data === true;
}

const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
  const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
});

/** Sobe a foto do grupo para o bucket da conversa e devolve o caminho. */
export async function subirFotoDoGrupo(conversa: string, userId: string, uriLocal: string): Promise<string | null> {
  const caminho = `${conversa}/${userId}/${uuid()}.jpg`;
  const { data: sessao } = await supabase.auth.getSession();
  const token = sessao.session?.access_token;
  if (!token) return null;
  const r = await FileSystem.uploadAsync(`${process.env.EXPO_PUBLIC_SUPABASE_URL}/storage/v1/object/chat-privado/${caminho}`, uriLocal, {
    httpMethod: 'POST',
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: { Authorization: `Bearer ${token}`, apikey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!, 'Content-Type': 'image/jpeg', 'x-upsert': 'false' },
  });
  return r.status >= 200 && r.status < 300 ? caminho : null;
}

const cacheFotos = new Map<string, { url: string; quando: number }>();
export async function urlDaFotoDoGrupo(caminho: string): Promise<string | null> {
  const c = cacheFotos.get(caminho);
  if (c && Date.now() - c.quando < 50 * 60 * 1000) return c.url;
  const { data } = await supabase.storage.from('chat-privado').createSignedUrl(caminho, 3600);
  if (!data?.signedUrl) return null;
  cacheFotos.set(caminho, { url: data.signedUrl, quando: Date.now() });
  return data.signedUrl;
}
