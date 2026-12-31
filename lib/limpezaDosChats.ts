// lib/limpezaDosChats.ts
//
// Limpeza automática SÓ DO MEU LADO (pedido do Marcos, 31/12/2026).
// Tudo o que passa pelos chats fica guardado no arquivo da igreja. Quem
// quiser liga uma limpeza de 7, 15 ou 30 dias: as mensagens mais antigas
// deixam de aparecer para ela, em todos os chats e aparelhos.
//
// O filtro mora no banco (tabela `chat_limpeza` + regra de leitura, migração
// 20261231140000). Sem linha = desligada = vê tudo.

import { supabase } from './supabase';

export type DiasLimpeza = 7 | 15 | 30;
/** null = desligada. */
export type Limpeza = DiasLimpeza | null;

/** `undefined` = não deu para ler (sem rede, banco sem a migração). */
export async function lerLimpeza(userId: string): Promise<Limpeza | undefined> {
  const { data, error } = await supabase.from('chat_limpeza').select('dias').eq('user_id', userId).maybeSingle();
  if (error) return undefined;
  return ((data as { dias: DiasLimpeza } | null)?.dias) ?? null;
}

export async function salvarLimpeza(userId: string, dias: Limpeza): Promise<boolean> {
  const { error } = dias === null
    ? await supabase.from('chat_limpeza').delete().eq('user_id', userId)
    : await supabase.from('chat_limpeza')
      .upsert({ user_id: userId, dias, atualizado_em: new Date().toISOString() }, { onConflict: 'user_id' });
  return !error;
}
