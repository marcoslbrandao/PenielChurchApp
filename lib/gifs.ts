// lib/gifs.ts
//
// GIFs no chat (01/12/2026), pelo GIPHY através da Edge Function `gifs` (a
// chave fica no servidor). Enviar um GIF = baixar para o celular e mandar
// como foto .gif comum: passa pela mesma moderação e anima no iPhone e no
// Android (o binário já tem o suporte a GIF ligado).
import * as FileSystem from 'expo-file-system/legacy';
import { supabase } from './supabase';

export type Gif = { id: string; previa: string; gif: string; largura: number | null; altura: number | null };
export type PaginaGifs = { disponivel: boolean; itens: Gif[]; proximo: number | null };

export async function buscarGifs(q: string, offset = 0, lang = 'pt'): Promise<PaginaGifs> {
  const { data, error } = await supabase.functions.invoke('gifs', { body: { q, offset, lang } });
  if (error || !data) return { disponivel: true, itens: [], proximo: null };
  return data as PaginaGifs;
}

/** Baixa o GIF para o celular, pronto para ir no chat como foto. */
export async function gifParaEnviar(g: Gif): Promise<{ uri: string; mimeType: string; width: number | null; height: number | null } | null> {
  try {
    const d = await FileSystem.downloadAsync(g.gif, `${FileSystem.cacheDirectory}gif-${g.id}-${Date.now()}.gif`);
    if (d.status < 200 || d.status >= 300) return null;
    return { uri: d.uri, mimeType: 'image/gif', width: g.largura, height: g.altura };
  } catch {
    return null;
  }
}
