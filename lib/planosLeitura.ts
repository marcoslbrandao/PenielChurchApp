// Planos de leitura da Biblia (07/12/2026).
//
// O catalogo (titulo, numero de dias, plano da igreja) fica na tabela
// `planos_leitura`. As leituras de cada dia dos planos "gerados" sao
// calculadas aqui, a partir da lista de livros (lib/bibliaLivros.ts): assim
// nao ha centenas de linhas de leitura no banco e o resultado e sempre igual.
// O progresso de cada pessoa fica em `planos_progresso` (RPCs plano_*).

import { livrosAT, livrosNT, Livro } from './bibliaLivros';
import { segmentarReferencias } from './referenciasBiblicas';

export type Capitulo = { livro: string; capitulo: number };
/** Um trecho continuo do mesmo livro: "Genesis 1–3", ou "Isaias 9:1–7"
 *  (v1/v2 so quando e um capitulo so, com versiculos). */
export type Trecho = { livro: string; de: number; ate: number; v1?: number; v2?: number };
export type DiaDoPlano = Trecho[];

const TODOS = [...livrosAT, ...livrosNT];
const livroPorSlug = (slug: string) => TODOS.find(l => l.slug === slug);

function capitulosDe(livros: Livro[]): Capitulo[] {
  const lista: Capitulo[] = [];
  livros.forEach(l => { for (let c = 1; c <= l.caps; c++) lista.push({ livro: l.slug, capitulo: c }); });
  return lista;
}
const capitulosDoLivro = (slug: string) => {
  const l = livroPorSlug(slug);
  return l ? capitulosDe([l]) : [];
};

/** Junta capitulos seguidos do mesmo livro em trechos. */
function emTrechos(caps: Capitulo[]): Trecho[] {
  const trechos: Trecho[] = [];
  caps.forEach(c => {
    const ult = trechos[trechos.length - 1];
    if (ult && ult.livro === c.livro && ult.ate + 1 === c.capitulo) ult.ate = c.capitulo;
    else trechos.push({ livro: c.livro, de: c.capitulo, ate: c.capitulo });
  });
  return trechos;
}

/** Divide os capitulos em `dias` partes quase iguais, na ordem. */
function dividir(caps: Capitulo[], dias: number): DiaDoPlano[] {
  const out: DiaDoPlano[] = [];
  for (let i = 0; i < dias; i++) {
    const ini = Math.floor((i * caps.length) / dias);
    const fim = Math.floor(((i + 1) * caps.length) / dias);
    out.push(emTrechos(caps.slice(ini, fim)));
  }
  return out;
}

const SALMOS_30 = [
  1, 8, 15, 16, 19, 23, 24, 27, 32, 34,
  37, 42, 46, 51, 62, 63, 67, 71, 84, 90,
  91, 100, 103, 116, 119, 121, 127, 130, 139, 150,
];

const EVANGELHOS = ['matthew', 'mark', 'luke', 'john'];

/** Geradores dos planos que vem com o app. A chave e o id em planos_leitura. */
const GERADORES: Record<string, () => DiaDoPlano[]> = {
  'salmos-30': () => SALMOS_30.map(n => [{ livro: 'psalms', de: n, ate: n }]),
  'proverbios-31': () => dividir(capitulosDoLivro('proverbs'), 31),
  'evangelhos-40': () => dividir(EVANGELHOS.flatMap(capitulosDoLivro), 40),
  'salmos-150': () => dividir(capitulosDoLivro('psalms'), 150),
  'nt-90': () => dividir(capitulosDe(livrosNT), 90),
  'nt-260': () => dividir(capitulosDe(livrosNT), 260),
  'biblia-365': () => dividir(capitulosDe(TODOS), 365),
  'biblia-365-at-nt': () => {
    const at = dividir(capitulosDe(livrosAT), 365);
    const nt = dividir(capitulosDe(livrosNT), 365);
    return at.map((d, i) => [...d, ...nt[i]]);
  },
};

const cache: Record<string, DiaDoPlano[]> = {};

/** Leituras de todos os dias de um plano gerado (null se o plano nao e gerado). */
export function diasDoPlano(planoId: string): DiaDoPlano[] | null {
  if (cache[planoId]) return cache[planoId];
  const g = GERADORES[planoId];
  if (!g) return null;
  cache[planoId] = g();
  return cache[planoId];
}

export const planoEhGerado = (planoId: string) => !!GERADORES[planoId];

type LangKey = 'pt' | 'en' | 'es' | 'fr';
const langDe = (lang: string): LangKey =>
  lang.startsWith('en') ? 'en' : lang.startsWith('es') ? 'es' : lang.startsWith('fr') ? 'fr' : 'pt';

/** "Gênesis 1–3", "Salmos 23". */
export function rotuloTrecho(t: Trecho, lang: string): string {
  const l = livroPorSlug(t.livro);
  const nome = l ? l[langDe(lang)] : t.livro;
  if (t.de === t.ate && t.v1) return `${nome} ${t.de}:${t.v1}${t.v2 && t.v2 !== t.v1 ? `–${t.v2}` : ''}`;
  return t.de === t.ate ? `${nome} ${t.de}` : `${nome} ${t.de}–${t.ate}`;
}

/** Versiculos destacados ao abrir o trecho no leitor (vazio = capitulo inteiro). */
export function versosDoTrecho(t: Trecho): number[] {
  if (!t.v1) return [];
  const fim = t.v2 && t.v2 >= t.v1 ? t.v2 : t.v1;
  return Array.from({ length: fim - t.v1 + 1 }, (_, i) => t.v1! + i);
}

/**
 * Le as leituras de um dia digitadas pelo Admin, separadas por ";" ou linha:
 * "Isaias 9:1-7; Lucas 2" ou "Mateus 5-7". Devolve os trechos e o que nao
 * foi entendido (para avisar quem esta montando o plano).
 */
export function lerLeituras(texto: string): { trechos: Trecho[]; erros: string[] } {
  const trechos: Trecho[] = [];
  const erros: string[] = [];
  texto.split(/[;\n]+/).map(x => x.trim()).filter(Boolean).forEach(parte => {
    const ref = segmentarReferencias(parte).find(p => p.ref)?.ref;
    const livro = ref ? TODOS[ref.livro] : undefined;
    if (!ref || !livro) { erros.push(parte); return; }
    // "Mateus 5-7": varios capitulos (o leitor de referencias so pega o primeiro)
    const faixa = !ref.versos.length ? parte.match(/(\d+)\s*[-–]\s*(\d+)\s*$/) : null;
    if (faixa) {
      const de = Number(faixa[1]); const ate = Number(faixa[2]);
      if (de === ref.capitulo && ate > de && ate <= livro.caps) { trechos.push({ livro: livro.slug, de, ate }); return; }
    }
    const t: Trecho = { livro: livro.slug, de: ref.capitulo, ate: ref.capitulo };
    if (ref.versos.length) { t.v1 = Math.min(...ref.versos); t.v2 = Math.max(...ref.versos); }
    trechos.push(t);
  });
  return { trechos, erros };
}

/** Trechos de volta para o texto editavel: "Isaias 9:1-7; Lucas 2". */
export function leiturasEmTexto(trechos: Trecho[]): string {
  return trechos.map(t => rotuloTrecho(t, 'pt').replace('–', '-')).join('; ');
}

/** "Gênesis 1–3 · Mateus 1". */
export const rotuloDia = (dia: DiaDoPlano, lang: string) => dia.map(t => rotuloTrecho(t, lang)).join(' · ');

export const livroDoTrecho = (t: Trecho) => livroPorSlug(t.livro) ?? null;

/** O capitulo faz parte das leituras deste dia? */
export const capituloNoDia = (dia: DiaDoPlano | undefined, livro: string, capitulo: number) =>
  !!dia?.some(t => t.livro === livro && capitulo >= t.de && capitulo <= t.ate);
