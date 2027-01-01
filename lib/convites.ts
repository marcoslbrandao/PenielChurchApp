// lib/convites.ts
//
// Compromissos para os quais o pastor convidou a pessoa (01/01/2027). Aqui é o
// lado de quem foi convidado; criar e convidar fica em lib/pastor.ts. O banco
// já devolve só o que o convidado pode ver (20270101150000_pastor_convites.sql).
import { supabase } from './supabase';
import type { CategoriaCal, DataCal } from './calendario';

export type Convite = {
  id: string; titulo: string; tipo: string; status: 'agendado' | 'feito' | 'cancelado'; inicio: string;
  data_inicio: string; hora_inicio: string; hora_fim: string | null; local: string | null; pastor: string;
  lembrete_min: number | null; token: string | null; sou_dono: boolean; data_igreja_id: string | null;
  /** null = ainda não respondeu. Volta a null quando o pastor muda a hora. */
  resposta?: 'sim' | 'nao' | null;
};
export const OPCOES_LEMBRETE: (number | null)[] = [null, 15, 60, 180, 1440];

/** Categoria só da pessoa, no calendário do app. Não existe no banco. */
export const CATEGORIA_CONVITES: CategoriaCal = {
  id: 'meus_convites', nome: 'Meus compromissos', emoji: '🤝', cor: '#3B2E8C', grupo: null, ordem: 999, ativa: true,
};

export async function meusConvites(): Promise<Convite[]> {
  const { data, error } = await supabase.rpc('meus_convites');
  return error ? [] : ((data ?? []) as Convite[]);
}
/** null = não existe mais (apagado, ou a pessoa saiu da lista). */
export async function umConvite(id: string): Promise<{ convite: Convite | null; erro: boolean }> {
  const { data, error } = await supabase.rpc('meus_convites', { p_id: id });
  return { convite: ((data ?? []) as Convite[])[0] ?? null, erro: !!error };
}
export async function escolherLembrete(id: string, min: number | null): Promise<'ok' | 'passou' | 'erro'> {
  const { data, error } = await supabase.rpc('convite_lembrete', { p_id: id, p_min: min });
  return error ? 'erro' : (data as 'ok' | 'passou');
}

/** Confirma ou diz que não pode. O pastor recebe a notificação. */
export async function responderConvite(id: string, resposta: 'sim' | 'nao'): Promise<'ok' | 'passou' | 'cancelado' | 'erro'> {
  const { data, error } = await supabase.rpc('convite_responder', { p_id: id, p_resposta: resposta });
  return error ? 'erro' : (data as 'ok' | 'passou' | 'cancelado');
}

export function conviteComoData(c: Convite): DataCal {
  return {
    id: c.id, categoria_id: CATEGORIA_CONVITES.id, titulo: c.titulo, descricao: null,
    data_inicio: c.data_inicio, data_fim: null, hora_inicio: c.hora_inicio, hora_fim: c.hora_fim,
    local: c.local, evento_id: null, convite: { token: c.token, souDono: c.sou_dono, dataIgrejaId: c.data_igreja_id, resposta: c.resposta ?? null },
  };
}
