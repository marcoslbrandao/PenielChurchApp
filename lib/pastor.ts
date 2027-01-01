// lib/pastor.ts
//
// Área do Pastor (12/11/2026): compromissos (reuniões, aconselhamentos,
// visitas), anotações do que foi falado e lembretes. Regras no banco
// (20261112160000_area_do_pastor.sql): só quem está em `pastores` entra; cada
// item é de quem criou, a não ser que esteja "compartilhado com os pastores".
import { supabase } from './supabase';

export type TipoCompromisso = 'reuniao' | 'aconselhamento' | 'visita' | 'oracao' | 'outro';
export const TIPOS: { id: TipoCompromisso; emoji: string; cor: string }[] = [
  { id: 'reuniao', emoji: '🤝', cor: '#534AB7' },
  { id: 'aconselhamento', emoji: '💬', cor: '#1F8A70' },
  { id: 'visita', emoji: '🏠', cor: '#D9480F' },
  { id: 'oracao', emoji: '🙏', cor: '#3AA0E0' },
  { id: 'outro', emoji: '📌', cor: '#8C8799' },
];
export const tipoDe = (id: string) => TIPOS.find(t => t.id === id) ?? TIPOS[TIPOS.length - 1];

export type Compromisso = {
  id: string; dono: string; titulo: string; tipo: TipoCompromisso; pessoa: string | null; member_id: string | null;
  inicio: string; fim: string | null; local: string | null; status: 'agendado' | 'feito' | 'cancelado';
  lembrete_min: number | null; compartilhado: boolean;
  /** Aparece no calendário da igreja (todos veem). Nunca em aconselhamento e visita. */
  no_calendario?: boolean;
};
/** Quem pode ser convidado. `recebe` = tem celular com notificação ligada. */
export type Convidavel = { id: string; nome: string; recebe: boolean; funcoes?: string[]; resposta?: 'sim' | 'nao' | null };
/** Convidados de um compromisso: quantos, quantos confirmaram e quantos não podem. */
export type ContaConvites = { n: number; sim: number; nao: number };
export const podeNoCalendario = (t: TipoCompromisso) => t !== 'aconselhamento' && t !== 'visita';
export type Nota = {
  id: string; dono: string; compromisso_id: string | null; pessoa: string | null; member_id: string | null;
  titulo: string; texto: string; proximo_passo: string | null; compartilhado: boolean; created_at: string; updated_at: string;
};
export type Lembrete = { id: string; texto: string; quando: string; feito: boolean };
export type PessoaIgreja = { id: string; nome: string; telefone: string | null };

export async function souPastor(): Promise<boolean> {
  const { data, error } = await supabase.rpc('eh_pastor');
  return !error && data === true;
}

export async function carregarTudo() {
  const [c, n, l, v] = await Promise.all([
    supabase.from('pastor_compromissos').select('*').order('inicio', { ascending: true }),
    supabase.from('pastor_notas').select('*').order('updated_at', { ascending: false }).limit(300),
    supabase.from('pastor_lembretes').select('id, texto, quando, feito').order('quando', { ascending: true }),
    supabase.from('pastor_convites').select('compromisso_id, resposta'),
  ]);
  // Convidados e respostas de cada compromisso.
  const convidados: Record<string, ContaConvites> = {};
  for (const x of (v.data ?? []) as { compromisso_id: string; resposta: 'sim' | 'nao' | null }[]) {
    const k = (convidados[x.compromisso_id] ??= { n: 0, sim: 0, nao: 0 });
    k.n++; if (x.resposta) k[x.resposta]++;
  }
  return {
    compromissos: (c.data ?? []) as Compromisso[],
    notas: (n.data ?? []) as Nota[],
    lembretes: (l.data ?? []) as Lembrete[],
    convidados,
  };
}

const erro = (e: any) => (e ? (e.message || 'erro') : 'ok');

/** Grava e devolve o id (para convidar em seguida). */
export async function salvarCompromisso(c: Partial<Compromisso>): Promise<{ id?: string; erro?: string }> {
  const linha = {
    titulo: c.titulo?.trim(), tipo: c.tipo ?? 'reuniao', pessoa: c.pessoa?.trim() || null, member_id: c.member_id ?? null,
    inicio: c.inicio, fim: c.fim ?? null, local: c.local?.trim() || null, status: c.status ?? 'agendado',
    lembrete_min: c.lembrete_min ?? null, compartilhado: !!c.compartilhado,
    no_calendario: !!c.no_calendario && podeNoCalendario(c.tipo ?? 'reuniao'),
  };
  const { data, error } = c.id
    ? await supabase.from('pastor_compromissos').update(linha).eq('id', c.id).select('id').maybeSingle()
    : await supabase.from('pastor_compromissos').insert(linha).select('id').single();
  if (error) return { erro: error.message || 'erro' };
  return { id: data?.id ?? c.id };
}

// ── Convidados (01/01/2027) ──
export async function lideresDaIgreja(): Promise<Convidavel[]> {
  const { data } = await supabase.rpc('pastor_lideres');
  return (data ?? []) as Convidavel[];
}
export async function buscarConvidaveis(busca: string): Promise<Convidavel[]> {
  if (busca.trim().length < 2) return [];
  const { data } = await supabase.rpc('pastor_buscar_contas', { p_busca: busca.trim() });
  return (data ?? []) as Convidavel[];
}
/** A conta no app de quem está em "Com quem". null = não tem conta; 'erro' = não deu para ler. */
export async function contaDoMembro(memberId: string): Promise<Convidavel | null | 'erro'> {
  const { data, error } = await supabase.rpc('pastor_conta_do_membro', { p_member: memberId });
  return error ? 'erro' : (((data ?? []) as Convidavel[])[0] ?? null);
}
/** null = não deu para ler (não confundir com "ninguém"). */
export async function convidadosDe(id: string): Promise<Convidavel[] | null> {
  const { data, error } = await supabase.rpc('pastor_convidados', { p_id: id });
  return error ? null : ((data ?? []) as Convidavel[]);
}
/** Deixa a lista igual a `ids`; os novos recebem a notificação. */
export async function convidar(id: string, ids: string[], avisarMudanca: boolean) {
  return erro((await supabase.rpc('pastor_convidar', { p_id: id, p_users: ids, p_avisar_mudanca: avisarMudanca })).error);
}
export async function apagarCompromisso(id: string) {
  return erro((await supabase.from('pastor_compromissos').delete().eq('id', id)).error);
}
export async function statusCompromisso(id: string, status: Compromisso['status']) {
  return erro((await supabase.from('pastor_compromissos').update({ status }).eq('id', id)).error);
}

export async function salvarNota(n: Partial<Nota>) {
  const linha = {
    titulo: n.titulo?.trim(), texto: n.texto ?? '', pessoa: n.pessoa?.trim() || null, member_id: n.member_id ?? null,
    compromisso_id: n.compromisso_id ?? null, proximo_passo: n.proximo_passo?.trim() || null, compartilhado: !!n.compartilhado,
  };
  const { error } = n.id
    ? await supabase.from('pastor_notas').update(linha).eq('id', n.id)
    : await supabase.from('pastor_notas').insert(linha);
  return erro(error);
}
export async function apagarNota(id: string) {
  return erro((await supabase.from('pastor_notas').delete().eq('id', id)).error);
}

export async function salvarLembrete(l: { id?: string; texto: string; quando: string }) {
  const { error } = l.id
    ? await supabase.from('pastor_lembretes').update({ texto: l.texto.trim(), quando: l.quando }).eq('id', l.id)
    : await supabase.from('pastor_lembretes').insert({ texto: l.texto.trim(), quando: l.quando });
  return erro(error);
}
export async function marcarLembrete(id: string, feito: boolean) {
  return erro((await supabase.from('pastor_lembretes').update({ feito }).eq('id', id)).error);
}
export async function apagarLembrete(id: string) {
  return erro((await supabase.from('pastor_lembretes').delete().eq('id', id)).error);
}

export async function buscarPessoas(busca: string): Promise<PessoaIgreja[]> {
  if (busca.trim().length < 2) return [];
  const { data } = await supabase.rpc('pastor_buscar_membros', { p_busca: busca.trim() });
  return (data ?? []) as PessoaIgreja[];
}

// ── Pastores (o admin escolhe) ──
export async function listaPastores(): Promise<{ user_id: string; nome: string }[]> {
  const { data } = await supabase.rpc('pastores_lista');
  return (data ?? []) as { user_id: string; nome: string }[];
}
export async function adicionarPastor(userId: string) {
  const { error } = await supabase.from('pastores').insert({ user_id: userId });
  return error && !String(error.message).includes('duplicate') ? error.message : 'ok';
}
export async function removerPastor(userId: string) {
  return erro((await supabase.from('pastores').delete().eq('user_id', userId)).error);
}

// ── Datas (Londres = horário do celular, que está no Reino Unido) ──
/** "DD/MM/AAAA" + "HH:MM" → ISO (com o fuso do celular). */
export function paraISO(dataBR: string, hora: string): string | null {
  const d = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dataBR.trim());
  const h = /^(\d{2}):(\d{2})$/.exec(hora.trim());
  if (!d || !h) return null;
  const dt = new Date(Number(d[3]), Number(d[2]) - 1, Number(d[1]), Number(h[1]), Number(h[2]));
  if (dt.getMonth() !== Number(d[2]) - 1 || Number(h[1]) > 23 || Number(h[2]) > 59) return null;
  return dt.toISOString();
}
const p2 = (n: number) => String(n).padStart(2, '0');
export const dataDe = (iso: string) => { const d = new Date(iso); return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`; };
export const horaDe = (iso: string) => { const d = new Date(iso); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; };
export const chaveDia = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
