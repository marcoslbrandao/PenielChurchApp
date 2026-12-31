// lib/conversas.ts
//
// Conversas privadas entre membros (pedido do Marcos, 11/11/2026). As regras
// moram no banco (migração 20261111220000_conversas_privadas.sql); aqui só
// as chamadas e a tradução dos erros.
//
// • Só membros; mensagens guardadas sem prazo (31/12/2026; antes 15 dias).
// • Adulto ↔ menor de 18: conversa "protegida" — guarda 4 meses, sem envio
//   entre 22h e 7h, supervisores de proteção podem ler (com motivo, fica
//   registrado), responsáveis vinculados veem com quem o filho conversa.
// • O admin não lê; só o que for denunciado.

import type { TFunction } from 'i18next';
import { supabase } from './supabase';
import type { TipoMensagem } from './chatGeral';

export type ConversaResumo = {
  conversa_id: string;
  outro_id: string;
  outro_nome: string;
  outro_foto: string | null;
  ultima_tipo: TipoMensagem | null;
  ultima_texto: string | null;
  ultima_minha: boolean | null;
  ultima_em: string;
  nao_lidas: number;
  protegida: boolean;
  /** Grupo criado por um membro (01/12/2026). No grupo, `outro_nome` é o
   *  nome do grupo e `outro_id` vem nulo. Opcionais: o banco antigo não manda. */
  grupo?: boolean;
  membros?: number;
  dono?: boolean;
  ultima_autor?: string | null;
  grupo_foto?: string | null;
  silenciada?: boolean;
};

export type MembroParaConversa = { user_id: string; nome: string; foto: string | null };

export type SituacaoPrivadas = {
  membro: boolean;
  aceita: boolean;
  tem_nascimento: boolean;
  menor: boolean;
  supervisor: boolean;
  responsaveis: string[];
  tem_filhos_vinculados: boolean;
};

export type ResultadoAbrir =
  | { status: 'ok'; conversa_id: string; protegida: boolean }
  | { status: 'sem_acesso' | 'propria' | 'nao_membro' | 'sem_nascimento' | 'bloqueado' | 'nao_aceita' };

export async function minhasConversas(): Promise<ConversaResumo[]> {
  const { data, error } = await supabase.rpc('minhas_conversas');
  if (error) return [];
  return (data ?? []) as ConversaResumo[];
}

export async function conversasNaoLidas(): Promise<number> {
  const { data, error } = await supabase.rpc('conversas_nao_lidas');
  return error ? 0 : Number(data ?? 0);
}

export async function membrosParaConversa(busca: string): Promise<MembroParaConversa[]> {
  const { data, error } = await supabase.rpc('membros_para_conversa', { p_busca: busca || null });
  return error ? [] : ((data ?? []) as MembroParaConversa[]);
}

export async function abrirConversa(outroId: string): Promise<ResultadoAbrir> {
  const { data, error } = await supabase.rpc('abrir_conversa', { p_outro: outroId });
  if (error || !data) return { status: 'sem_acesso' };
  return data as ResultadoAbrir;
}

export async function minhaSituacao(): Promise<SituacaoPrivadas | null> {
  const { data, error } = await supabase.rpc('minha_situacao_privadas');
  return error ? null : (data as SituacaoPrivadas | null);
}

/** 'ok' | 'data_invalida' | 'sem_ficha' | 'ja_tinha' | 'sem_acesso' */
export async function definirMinhaDataNascimento(iso: string): Promise<string> {
  const { data, error } = await supabase.rpc('definir_minha_data_nascimento', { p_data: iso });
  return error ? 'erro' : String(data);
}

export async function definirAceitaPrivadas(aceita: boolean): Promise<boolean> {
  const { error } = await supabase.rpc('definir_aceita_privadas', { p_aceita: aceita });
  return !error;
}

// ── Responsável ↔ filho ─────────────────────────────────────────────────────
export async function gerarCodigoVinculo(): Promise<string | null> {
  const { data, error } = await supabase.rpc('gerar_codigo_vinculo');
  return error ? null : String(data);
}

export async function usarCodigoVinculo(codigo: string): Promise<{ status: string; nome?: string }> {
  const { data, error } = await supabase.rpc('usar_codigo_vinculo', { p_codigo: codigo });
  if (error || !data) return { status: 'erro' };
  return data as { status: string; nome?: string };
}

export type ConversaDoFilho = { filho_id: string; filho_nome: string; com_nome: string | null; ultima_em: string | null };

export async function conversasDosMeusFilhos(): Promise<ConversaDoFilho[]> {
  const { data, error } = await supabase.rpc('conversas_dos_meus_filhos');
  return error ? [] : ((data ?? []) as ConversaDoFilho[]);
}

// ── Supervisão de proteção ──────────────────────────────────────────────────
export type ConversaSupervisao = { conversa_id: string; nome_a: string; nome_b: string; ultima_em: string; mensagens: number };
export type MensagemSupervisao = {
  id: string; autor_id: string; autor_nome: string; tipo: TipoMensagem; texto: string;
  midia_path: string | null; midia_nome: string | null; duracao_ms: number | null; created_at: string;
};

export async function supervisaoConversas(): Promise<ConversaSupervisao[]> {
  const { data, error } = await supabase.rpc('supervisao_conversas');
  return error ? [] : ((data ?? []) as ConversaSupervisao[]);
}

export async function supervisaoLer(conversa: string, motivo: string): Promise<{ ok: true; msgs: MensagemSupervisao[] } | { ok: false; erro: string }> {
  const { data, error } = await supabase.rpc('supervisao_ler', { p_conversa: conversa, p_motivo: motivo });
  if (error) return { ok: false, erro: error.message };
  return { ok: true, msgs: (data ?? []) as MensagemSupervisao[] };
}

/** Erros do banco começam com "peniel_" (gatilho de envio). Devolve a frase
 *  traduzida, ou null se não for um deles. */
export function erroDaConversa(t: TFunction, mensagem?: string | null): string | null {
  const m = /peniel_[a-z_]+/.exec(mensagem ?? '')?.[0];
  switch (m) {
    case 'peniel_fora_do_horario': return t('conversas.erroHorario');
    case 'peniel_bloqueado': return t('conversas.erroBloqueado');
    case 'peniel_nao_aceita': return t('conversas.erroNaoAceita');
    case 'peniel_suspenso': return t('conversas.erroSuspenso');
    case 'peniel_sem_acesso': return t('conversas.erroSemAcesso');
    case 'peniel_motivo': return t('conversas.erroMotivo');
    case 'peniel_so_menor': return t('conversas.erroSoMenor');
    case 'peniel_grupo_dois': return t('grupoConversa.erroDois');
    case 'peniel_so_admins': return t('grupoConversa.soAdminsAviso');
    case 'peniel_enquete_opcoes': return t('enquete.erroOpcoes');
    default: return null;
  }
}

// ── Grupos de conversa (01/12/2026) ─────────────────────────────────────────
// Qualquer membro cria; o dono adiciona, tira, renomeia e apaga. Mensagens
// ficam guardadas sem prazo (31/12/2026). Sem a proteção de menores da conversa a dois (decisão do
// Marcos) — mas se o grupo ficar só com um adulto e um menor, o envio para
// (peniel_grupo_dois). Regras no banco: migração 20261201120000.

export type MembroDoGrupo = { user_id: string; nome: string; foto: string | null; dono: boolean; admin?: boolean };

export type ResultadoCriarGrupo =
  | { status: 'ok'; conversa_id: string }
  | { status: 'sem_acesso' | 'nome' | 'poucos' | 'erro' };

export async function criarGrupoConversa(nome: string, membros: string[]): Promise<ResultadoCriarGrupo> {
  const { data, error } = await supabase.rpc('criar_grupo_conversa', { p_nome: nome, p_membros: membros });
  if (error || !data) return { status: 'erro' };
  return data as ResultadoCriarGrupo;
}

export async function membrosDoGrupo(conversa: string): Promise<MembroDoGrupo[]> {
  const { data, error } = await supabase.rpc('grupo_conversa_membros', { p_conversa: conversa });
  return error ? [] : ((data ?? []) as MembroDoGrupo[]);
}

export async function adicionarAoGrupo(conversa: string, membros: string[]): Promise<number> {
  const { data, error } = await supabase.rpc('grupo_conversa_adicionar', { p_conversa: conversa, p_membros: membros });
  return error ? -1 : Number(data ?? 0);
}

export async function removerDoGrupo(conversa: string, userId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('grupo_conversa_remover', { p_conversa: conversa, p_user: userId });
  return !error && data === true;
}

export async function sairDoGrupo(conversa: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('grupo_conversa_sair', { p_conversa: conversa });
  return !error && data === true;
}

export async function renomearGrupo(conversa: string, nome: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('grupo_conversa_renomear', { p_conversa: conversa, p_nome: nome });
  return !error && data === true;
}

export async function apagarGrupo(conversa: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('grupo_conversa_apagar', { p_conversa: conversa });
  return !error && data === true;
}

/** Apagar conversa só para mim (10/12/2026): some da minha lista; a outra
 *  pessoa continua vendo. Mensagem nova depois traz a conversa de volta. */
// ── Arquivar e marcar como não lida (18/12/2026), só para mim ──────────────
export type EstadoConversa = { arquivada: boolean; nao_lida: boolean };
export async function meusEstadosDeConversa(): Promise<Map<string, EstadoConversa>> {
  const { data, error } = await supabase.rpc('meus_estados_de_conversa');
  const m = new Map<string, EstadoConversa>();
  if (!error) for (const e of (data ?? []) as { conversa_id: string; arquivada: boolean; nao_lida: boolean }[]) {
    m.set(e.conversa_id, { arquivada: e.arquivada, nao_lida: e.nao_lida });
  }
  return m;
}
export async function arquivarConversa(conversa: string, arquivar: boolean): Promise<boolean> {
  const { data, error } = await supabase.rpc('conversa_arquivar', { p_conversa: conversa, p_arquivar: arquivar });
  return !error && data === true;
}
export async function marcarConversaNaoLida(conversa: string, naoLida: boolean): Promise<boolean> {
  const { data, error } = await supabase.rpc('conversa_marcar_nao_lida', { p_conversa: conversa, p_nao_lida: naoLida });
  return !error && data === true;
}

export async function apagarConversaParaMim(conversa: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('apagar_conversa_para_mim', { p_conversa: conversa });
  return !error && data === true;
}
