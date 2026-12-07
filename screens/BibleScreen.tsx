import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, Modal, Alert, Share, ActivityIndicator, KeyboardAvoidingView, Platform, StatusBar } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useRoute, useNavigation, useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/useAuth';
import { useVersiculoDoDia, parseReferencia, getTextoVersiculo, getReferenciaVersiculo, getVersaoVersiculo } from '../lib/versiculoDoDia';
import { linhaCompartilharApp } from '../lib/appLinks';
import { useAcesso } from '../lib/acesso';
import { EncaminharModal } from '../components/ChatExtras';
import { enviarCartaoPara } from '../lib/chatCartoes';
import { livrosAT, livrosNT, Livro } from '../lib/bibliaLivros';
import { useTheme } from '../lib/theme';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// LeitorModal (tela de leitura) tem paleta propria: Creme ou Noite (marrom),
// escolhida no botao Aa (PALETAS_LEITOR). Esta e a da tela de livros/versao.
// 07/12/2026: tons de papel, como o leitor. Claro = creme; escuro = marrom.
// O azul fica so nos detalhes (cabecalho, versiculo do dia, plano, aba ativa).
function paletaBiblia(isDark: boolean) {
  return isDark ? {
    bg: '#1C1713', cardBg: '#2A231D', cardBorder: 'rgba(255,248,236,0.1)', chipBg: '#352C24',
    textPrimary: '#FFF8EC', textMuted: '#BFAF98', accent: '#E9C46A', placeholder: '#CDBFA9',
    abaAtiva: '#E9C46A', abaAtivaTexto: '#231D18',
  } : {
    bg: '#F6EFDF', cardBg: '#FFFBF2', cardBorder: 'rgba(60,50,30,0.12)', chipBg: '#EDE3CC',
    textPrimary: '#2E2A26', textMuted: '#8C8374', accent: '#534AB7', placeholder: '#7A7062',
    abaAtiva: '#1A1740', abaAtivaTexto: '#FFFFFF',
  };
}
type PaletaBiblia = ReturnType<typeof paletaBiblia>;

// ─── Versões com API IDs ──────────────────────────────────────────────────────
// Fonte: bolls.life (trocado de abibliadigital.com.br em 23 Ago 2026 — esse
// provedor antigo ficou fora do ar por dias seguidos, sem previsão de volta).
// apiId é o "short_name" da tradução na Bolls API (bolls.life/static/bolls/
// app/views/languages.json). Bônus: a Bolls tem tradução em francês
// disponível (FRLSG), então o francês volta a ter Bíblia completa no app —
// antes só tinha o versículo do dia estático (ver lib/versiculoDoDia.ts).
// Duas fontes:
//  - 'yv'    = YouVersion Platform, licenciado oficialmente pelas editoras
//              (conta "Peniel Church", 08/10/2026). Passa pela Edge Function
//              `biblia-youversion`, que guarda a App Key. `yvId` = id da Biblia.
//  - 'bolls' = bolls.life (gratuito, sem contrato com as editoras). A NVI saiu
//              de la em 08/10/2026 porque a Biblica proibiu o site de servi-la;
//              por isso a NVI agora vem do YouVersion.
export type Versao = {
  sigla: string; nome: string; idioma: string; apiId: string;
  fonte: 'yv' | 'bolls'; yvId?: number;
};
export const versoes: Versao[] = [
  { sigla: 'NVI', nome: 'Nova Versão Internacional',    idioma: '🇧🇷 Português', apiId: 'YV129',  fonte: 'yv', yvId: 129 },
  { sigla: 'NBV', nome: 'Nova Bíblia Viva',             idioma: '🇧🇷 Português', apiId: 'YV1966', fonte: 'yv', yvId: 1966 },
  { sigla: 'NAA', nome: 'Nova Almeida Atualizada',      idioma: '🇧🇷 Português', apiId: 'NAA',    fonte: 'bolls' },
  { sigla: 'NTLH', nome: 'Nova Tradução na Linguagem de Hoje', idioma: '🇧🇷 Português', apiId: 'NTLH', fonte: 'bolls' },
  { sigla: 'ARA', nome: 'Almeida Revista e Atualizada', idioma: '🇧🇷 Português', apiId: 'ARA',    fonte: 'bolls' },
  { sigla: 'ACF', nome: 'Almeida Corrigida Fiel',       idioma: '🇧🇷 Português', apiId: 'ACF11',  fonte: 'bolls' },
  { sigla: 'BLT', nome: 'Bíblia Livre Para Todos',      idioma: '🇧🇷 Português', apiId: 'YV3254', fonte: 'yv', yvId: 3254 },
  { sigla: 'NIV', nome: 'New International Version',    idioma: '🇬🇧 English',   apiId: 'YV111',  fonte: 'yv', yvId: 111 },
  { sigla: 'KJV', nome: 'King James Version',           idioma: '🇬🇧 English',   apiId: 'KJV',    fonte: 'bolls' },
  { sigla: 'NVI-S', nome: 'Nueva Versión Internacional', idioma: '🇪🇸 Español',  apiId: 'YV128',  fonte: 'yv', yvId: 128 },
  { sigla: 'RVR', nome: 'Reina Valera',                 idioma: '🇪🇸 Español',   apiId: 'RV1960', fonte: 'bolls' },
  { sigla: 'LSG', nome: 'Louis Segond',                 idioma: '🇫🇷 Français',  apiId: 'FRLSG',  fonte: 'bolls' },
];

// Codigos USFM dos 66 livros, na ordem de livrosAT + livrosNT (a mesma do
// bookIdBolls). O YouVersion identifica o capitulo como "JHN.3".
const USFM = [
  'GEN','EXO','LEV','NUM','DEU','JOS','JDG','RUT','1SA','2SA','1KI','2KI','1CH','2CH','EZR','NEH','EST','JOB','PSA','PRO','ECC','SNG','ISA','JER','LAM','EZK','DAN','HOS','JOL','AMO','OBA','JON','MIC','NAM','HAB','ZEP','HAG','ZEC','MAL',
  'MAT','MRK','LUK','JHN','ACT','ROM','1CO','2CO','GAL','EPH','PHP','COL','1TH','2TH','1TI','2TI','TIT','PHM','HEB','JAS','1PE','2PE','1JN','2JN','3JN','JUD','REV',
];


// Resolve o livro e capítulo do versículo do dia, para o botão "Ler capítulo inteiro".
function resolverLivroDoVersiculo(ref: string): { livro: Livro; capitulo: number } | null {
  const parsed = parseReferencia(ref);
  if (!parsed) return null;
  const livro = [...livrosAT, ...livrosNT].find(l => l.pt === parsed.livroNome);
  if (!livro) return null;
  return { livro, capitulo: parsed.capitulo };
}

// ─── Plano de leitura: 30 dias com os Salmos ─────────────────────────────────
// Cada posição é o número do Salmo lido naquele dia do plano.
const PLANO_SALMOS = [
  1, 8, 15, 16, 19, 23, 24, 27, 32, 34,
  37, 42, 46, 51, 62, 63, 67, 71, 84, 90,
  91, 100, 103, 116, 119, 121, 127, 130, 139, 150,
];

type Verso = { book_name: string; chapter: number; verse: number; text: string };

// Estado do plano devolvido pelas RPCs plano_salmos_* (data de Londres no
// servidor — o app nao calcula "hoje" sozinho).
type PlanoEstado = { dia_atual: number; lido_hoje: boolean; sequencia: number; dias_sem_ler: number | null };

// Marcacoes e notas pessoais (tabela biblia_marcacoes, 07/12/2026).
type CorMarcacao = 'amarelo' | 'verde' | 'azul' | 'rosa';
type Marcacao = { cor: CorMarcacao | null; nota: string | null };
const CORES_MARCACAO: { id: CorMarcacao; hex: string }[] = [
  { id: 'amarelo', hex: '#F5C842' },
  { id: 'verde', hex: '#4CC38A' },
  { id: 'azul', hex: '#5AA9F0' },
  { id: 'rosa', hex: '#F06BA8' },
];
const hexDaCor = (cor: CorMarcacao | null) => CORES_MARCACAO.find(c => c.id === cor)?.hex ?? null;

// Temas do leitor (07/12/2026): Creme (papel, letra grafite) e Noite (marrom
// escuro, letra clara). "Automatico" segue o modo claro/escuro do app.
type TemaLeitor = 'auto' | 'creme' | 'noite';
const CHAVE_TEMA_LEITOR = '@biblia_tema_leitor';
const PALETAS_LEITOR = {
  creme: {
    fundo: '#F6EFDF', barra: '#EFE5CF', textoForte: '#2E2A26', texto: '#33302B', notaTexto: '#5E574C',
    // Caixa da nota embaixo do versiculo: branca, letra escura.
    notaCaixaFundo: '#FFFFFF', notaCaixaTexto: '#2E2A26', notaCaixaIcone: '#8A6A1F', notaCaixaBorda: 'rgba(60,50,30,0.14)',
    textoSuave: '#6B6255', textoFraco: '#8C8374', icone: '#6B6255', iconeOff: 'rgba(60,50,30,0.2)',
    borda: 'rgba(60,50,30,0.12)', chip: 'rgba(60,50,30,0.07)', bolinhaBorda: 'rgba(60,50,30,0.2)',
    destaque: '#8A6A1F', destaqueFundo: 'rgba(138,106,31,0.1)', destaqueBorda: 'rgba(138,106,31,0.45)',
    selecao: 'rgba(138,106,31,0.16)', botao: '#E9C46A', botaoTexto: '#2E2A26',
    perigo: '#B03A2E', marcaAlpha: '70', statusBar: 'dark-content' as 'dark-content' | 'light-content',
  },
  noite: {
    fundo: '#231D18', barra: '#2F2721', textoForte: '#FFF8EC', texto: 'rgba(255,248,236,0.9)', notaTexto: 'rgba(255,248,236,0.75)',
    // Caixa da nota: creme com letra marrom (nao tao escura).
    notaCaixaFundo: '#F3E8D0', notaCaixaTexto: '#5A4330', notaCaixaIcone: '#8A6A1F', notaCaixaBorda: 'rgba(233,196,106,0.35)',
    textoSuave: 'rgba(255,248,236,0.6)', textoFraco: 'rgba(255,248,236,0.45)', icone: 'rgba(255,248,236,0.7)', iconeOff: 'rgba(255,248,236,0.2)',
    borda: 'rgba(255,248,236,0.1)', chip: 'rgba(255,248,236,0.08)', bolinhaBorda: 'rgba(255,248,236,0.25)',
    destaque: '#E9C46A', destaqueFundo: 'rgba(233,196,106,0.12)', destaqueBorda: 'rgba(233,196,106,0.5)',
    selecao: 'rgba(233,196,106,0.16)', botao: '#E9C46A', botaoTexto: '#231D18',
    perigo: '#F08A7E', marcaAlpha: '40', statusBar: 'light-content' as 'dark-content' | 'light-content',
  },
};
type PaletaLeitor = typeof PALETAS_LEITOR.creme;
type LangKey = 'pt' | 'en' | 'es' | 'fr';

function getLangKey(apiId: string): LangKey {
  if (apiId === 'KJV' || apiId === 'WEB') return 'en';
  if (apiId === 'RV1960') return 'es';
  if (apiId === 'FRLSG') return 'fr';
  return 'pt';
}
function nomeLivro(livro: Livro, langKey: LangKey): string { return livro[langKey]; }

// A Bolls API identifica o livro por um número (1-66, ordem padrão protestante:
// AT = 1-39 na ordem de livrosAT, NT = 40-66 na ordem de livrosNT) — não por
// abreviação como a API antiga, então não depende mais de apiPt/apiEn.
function bookIdBolls(livro: Livro): number {
  const idxAT = livrosAT.findIndex(l => l.slug === livro.slug);
  if (idxAT !== -1) return idxAT + 1;
  const idxNT = livrosNT.findIndex(l => l.slug === livro.slug);
  return livrosAT.length + idxNT + 1;
}

// Algumas traduções da Bolls (ex.: a KJV com números de Strong) embutem
// marcação tipo <S>1234</S> ou <sup>nota</sup> dentro do texto do versículo —
// removida aqui pra exibir sempre texto puro, em qualquer versão.
function limparTextoVerso(texto: string): string {
  return texto
    .replace(/<S>[^<]*<\/S>/g, '')
    .replace(/<sup>[\s\S]*?<\/sup>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// Formata uma lista de números de versículo selecionados como referência
// legível, juntando sequências consecutivas em faixa: [3,4,5,9] → "3-5,9".
function formatarReferenciaVersos(nums: number[]): string {
  if (nums.length === 0) return '';
  const sorted = [...nums].sort((a, b) => a - b);
  const partes: string[] = [];
  let inicio = sorted[0];
  let fim = sorted[0];
  for (let i = 1; i <= sorted.length; i++) {
    const atual = sorted[i];
    if (atual === fim + 1) {
      fim = atual;
      continue;
    }
    partes.push(inicio === fim ? `${inicio}` : `${inicio}-${fim}`);
    if (atual !== undefined) {
      inicio = atual;
      fim = atual;
    }
  }
  return partes.join(',');
}

// Versao padrao para abrir um versiculo citado numa Mensagem, conforme o
// idioma do app (as mensagens sao escritas na NVI).
export function versaoPadraoDoIdioma(lang: string): Versao {
  const sigla = lang === 'en' ? 'NIV' : lang === 'es' ? 'NVI-S' : lang === 'fr' ? 'LSG' : 'NVI';
  return versoes.find(v => v.sigla === sigla) ?? versoes[0];
}

// ─── Leitor Modal ─────────────────────────────────────────────────────────────
// `destaque`: versiculos ja marcados ao abrir (ex.: tocou "Isaías 54:2" numa
// Mensagem) — o leitor rola ate o primeiro e deixa os marcados em amarelo,
// prontos para compartilhar so aquele trecho.
export function LeitorModal({ livro, versao, capInicial, destaque, onClose, plano }: {
  livro: Livro | null; versao: Versao; capInicial?: number; destaque?: number[]; onClose: () => void;
  // Aberto pelo plano de Salmos: no fim do capitulo do plano aparece
  // "Li este Salmo" (ou a confirmacao, se ja marcou hoje).
  plano?: { capitulo: number; estado: 'marcar' | 'feito'; onMarcar: () => void };
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { isDark: appEscuro } = useTheme();
  const [temaLeitor, setTemaLeitor] = useState<TemaLeitor>('auto');
  const [mostrarTema, setMostrarTema] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem(CHAVE_TEMA_LEITOR)
      .then(v => { if (v === 'creme' || v === 'noite' || v === 'auto') setTemaLeitor(v); })
      .catch(() => {});
  }, [livro?.slug]);
  const escolherTema = (tema: TemaLeitor) => {
    setTemaLeitor(tema);
    AsyncStorage.setItem(CHAVE_TEMA_LEITOR, tema).catch(() => {});
  };
  const temaEfetivo: 'creme' | 'noite' = temaLeitor === 'auto' ? (appEscuro ? 'noite' : 'creme') : temaLeitor;
  const P = PALETAS_LEITOR[temaEfetivo];
  const lr = useMemo(() => buildLr(P), [P]);
  const { ehMembro } = useAcesso();
  // "Enviar para um chat" (03/12/2026): o trecho vai como cartão de versículo.
  const [enviarParaChat, setEnviarParaChat] = useState(false);
  const [capitulo, setCapitulo] = useState(capInicial ?? 1);
  const [versos, setVersos] = useState<Verso[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [doCache, setDoCache] = useState(false);
  // Atribuicao exigida pela licenca do YouVersion (mostrada no fim do capitulo).
  const [copyright, setCopyright] = useState('');
  // Seleção de versículos pra compartilhar só um trecho, não o capítulo
  // inteiro — toca no(s) versículo(s) desejado(s) pra marcar/desmarcar.
  // Vazio = comportamento antigo (compartilha o capítulo todo).
  const [versiculosSelecionados, setVersiculosSelecionados] = useState<number[]>([]);
  // Posicao de cada versiculo na lista, para rolar ate o destacado.
  const scrollRef = useRef<ScrollView>(null);
  const posicoes = useRef<Record<number, number>>({});
  const rolarPara = useRef<number | null>(null);
  const toggleVersiculo = (num: number) => {
    setVersiculosSelecionados(prev =>
      prev.includes(num) ? prev.filter(n => n !== num) : [...prev, num].sort((a, b) => a - b)
    );
  };
  // ── Marcacoes e notas (privadas, valem para todas as versoes) ──
  const [marcacoes, setMarcacoes] = useState<Record<number, Marcacao>>({});
  const [notaEditando, setNotaEditando] = useState<{ verso: number; texto: string } | null>(null);

  useEffect(() => {
    setMarcacoes({});
    if (!user || !livro) return;
    let ativo = true;
    supabase.from('biblia_marcacoes')
      .select('versiculo, cor, nota')
      .eq('livro', livro.slug).eq('capitulo', capitulo)
      .then(({ data }) => {
        if (!ativo || !data) return;
        const mapa: Record<number, Marcacao> = {};
        data.forEach((m: any) => { mapa[m.versiculo] = { cor: m.cor, nota: m.nota }; });
        setMarcacoes(mapa);
      });
    return () => { ativo = false; };
  }, [user?.id, livro?.slug, capitulo]);

  const pedirLogin = () => {
    Alert.alert(t('biblia.facaLogin'), t('biblia.entreParaMarcar'));
  };

  // Grava (ou apaga, se ficou sem cor e sem nota) a marcacao de cada versiculo.
  const gravarMarcacoes = async (versiculos: number[], mudar: (m: Marcacao) => Marcacao) => {
    if (!user || !livro) return;
    const anteriores = marcacoes;
    const novas = { ...marcacoes };
    const upserts: any[] = [];
    const apagar: number[] = [];
    versiculos.forEach(v => {
      const m = mudar(marcacoes[v] ?? { cor: null, nota: null });
      if (!m.cor && !m.nota) { delete novas[v]; apagar.push(v); }
      else {
        novas[v] = m;
        upserts.push({ user_id: user.id, livro: livro.slug, capitulo, versiculo: v, cor: m.cor, nota: m.nota, atualizado_em: new Date().toISOString() });
      }
    });
    setMarcacoes(novas);
    const r1 = upserts.length ? await supabase.from('biblia_marcacoes').upsert(upserts) : { error: null };
    const r2 = apagar.length
      ? await supabase.from('biblia_marcacoes').delete()
          .eq('user_id', user.id).eq('livro', livro.slug).eq('capitulo', capitulo).in('versiculo', apagar)
      : { error: null };
    if (r1.error || r2.error) {
      setMarcacoes(anteriores);
      Alert.alert(t('biblia.erroAoSalvar'), t('biblia.marcacaoErro'));
    }
  };

  const aplicarCor = (cor: CorMarcacao | null) => {
    if (!user) { pedirLogin(); return; }
    gravarMarcacoes(versiculosSelecionados, m => ({ ...m, cor }));
    setVersiculosSelecionados([]);
  };

  const abrirNota = (verso: number) => {
    if (!user) { pedirLogin(); return; }
    setNotaEditando({ verso, texto: marcacoes[verso]?.nota ?? '' });
  };

  const salvarNota = (texto: string | null) => {
    if (!notaEditando) return;
    const nota = texto && texto.trim() ? texto.trim().slice(0, 2000) : null;
    gravarMarcacoes([notaEditando.verso], m => ({ ...m, nota }));
    setNotaEditando(null);
    setVersiculosSelecionados([]);
  };

  const langKey = getLangKey(versao.apiId);
  const nomeExibido = livro ? nomeLivro(livro, langKey) : '';

  // Registra a leitura no histórico do usuário (Perfil > Histórico de
  // Estudos) — silencioso, não bloqueia nem avisa em caso de erro, pra não
  // atrapalhar a leitura por causa de um log de fundo.
  const registrarLeitura = (nomeLivroLido: string, cap: number) => {
    if (!user) return;
    supabase.from('reading_history').insert({
      user_id: user.id, livro: nomeLivroLido, capitulo: cap, versao: versao.sigla,
    }).then(() => {});
  };

  // Cache local do que a própria pessoa já leu (não é uma cópia da Bíblia
  // inteira — só vai guardando capítulo por capítulo conforme o usuário
  // acessa). Serve pra continuar funcionando quando o provedor externo
  // (bolls.life) está fora do ar, sem depender de redistribuir o texto todo
  // — só o que já foi legitimamente carregado nesse aparelho.
  const chaveCache = (cap: number) => `@biblia_cache_${versao.apiId}_${livro?.slug}_${cap}`;

  const salvarNoCache = (cap: number, lista: Verso[]) => {
    AsyncStorage.setItem(chaveCache(cap), JSON.stringify(lista)).catch(() => {});
  };

  const carregarDoCache = async (cap: number): Promise<Verso[] | null> => {
    try {
      const raw = await AsyncStorage.getItem(chaveCache(cap));
      return raw ? (JSON.parse(raw) as Verso[]) : null;
    } catch {
      return null;
    }
  };

  const buscarCapitulo = async (cap: number) => {
    if (!livro) return;
    setLoading(true);
    setError('');
    setVersos([]);
    setDoCache(false);
    setVersiculosSelecionados([]);
    posicoes.current = {};
    rolarPara.current = null;
    // Distingue "sem internet" (fetch nunca chega a responder) de "o serviço
    // externo (bolls.life) está fora do ar" (respondeu, mas com erro/HTTP
    // não-ok/corpo inválido) — os dois casos caindo no mesmo catch mostravam
    // "sem conexão", o que confundia quando o problema era do provedor da
    // Bíblia, não da internet do usuário.
    setCopyright('');
    // YouVersion: texto licenciado, via Edge Function (a App Key fica no
    // servidor). Sem cache no aparelho: a licenca nao da direito a guardar o
    // texto offline.
    if (versao.fonte === 'yv' && versao.yvId) {
      try {
        const ref = `${USFM[bookIdBolls(livro) - 1]}.${cap}`;
        const { data, error: erroFn } = await supabase.functions.invoke('biblia-youversion', {
          body: { bible: versao.yvId, ref },
        });
        if (erroFn || !data || !Array.isArray(data.verses) || data.verses.length === 0) {
          setError(t('biblia.servicoIndisponivel'));
        } else {
          setVersos(data.verses.map((v: any) => ({
            book_name: nomeExibido, chapter: cap, verse: v.verse, text: String(v.text ?? ''),
          })));
          setCopyright(String(data.copyright ?? ''));
          registrarLeitura(nomeExibido, cap);
        }
      } catch {
        setError(t('biblia.semConexao'));
      }
      setLoading(false);
      return;
    }
    let recebeuAlgumaResposta = false;
    try {
      const bookId = bookIdBolls(livro);
      const url = `https://bolls.life/get-text/${versao.apiId}/${bookId}/${cap}/`;
      const res = await fetch(url);
      recebeuAlgumaResposta = true;
      let data: any = null;
      let servicoIndisponivel = false;
      if (!res.ok) {
        servicoIndisponivel = true;
      } else {
        try {
          data = await res.json();
        } catch {
          // Resposta não-JSON (ex.: página de erro HTML do provedor) — serviço fora do ar.
          servicoIndisponivel = true;
          data = null;
        }
      }
      if (servicoIndisponivel || !Array.isArray(data) || data.length === 0) {
        const doCacheLista = await carregarDoCache(cap);
        if (doCacheLista && doCacheLista.length > 0) {
          setVersos(doCacheLista);
          setDoCache(true);
        } else {
          setError(servicoIndisponivel ? t('biblia.servicoIndisponivel') : t('biblia.capituloNaoEncontrado'));
        }
      } else {
        const lista = data.map((v: any) => ({
          book_name: nomeExibido,
          chapter: cap,
          verse: v.verse,
          text: limparTextoVerso(v.text ?? ''),
        }));
        setVersos(lista);
        salvarNoCache(cap, lista);
        registrarLeitura(nomeExibido, cap);
      }
    } catch {
      // fetch nunca respondeu (falha de rede real) vs. respondeu e algo depois
      // deu erro inesperado — só o primeiro caso é "sem conexão" de verdade.
      // De qualquer forma, tenta o cache local antes de mostrar erro.
      const doCacheLista = await carregarDoCache(cap);
      if (doCacheLista && doCacheLista.length > 0) {
        setVersos(doCacheLista);
        setDoCache(true);
      } else {
        setError(recebeuAlgumaResposta ? t('biblia.servicoIndisponivel') : t('biblia.semConexao'));
      }
    }
    setLoading(false);
  };

  // Carrega o capítulo inicial (ou o 1º) ao abrir ou trocar de livro
  useEffect(() => {
    if (livro) {
      const cap = capInicial ?? 1;
      setCapitulo(cap);
      setVersos([]);
      setError('');
      buscarCapitulo(cap);
    }
  }, [livro?.slug, versao.apiId, capInicial]);

  // Ao abrir pelo versiculo de uma Mensagem: marca os versiculos citados assim
  // que o capitulo inicial carregar (so no capitulo de abertura).
  useEffect(() => {
    if (!destaque?.length || capitulo !== (capInicial ?? 1) || versos.length === 0) return;
    const existentes = destaque.filter(n => versos.some(v => v.verse === n));
    if (!existentes.length) return;
    setVersiculosSelecionados(existentes);
    const y = posicoes.current[existentes[0]];
    if (y !== undefined) {
      setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true }), 250);
    } else {
      rolarPara.current = existentes[0]; // rola quando a linha for desenhada
    }
  }, [versos]);

  const mudarCap = (cap: number) => {
    if (!livro || cap < 1 || cap > livro.caps) return;
    setCapitulo(cap);
    buscarCapitulo(cap);
  };

  // Antes de qualquer `return` condicional: hook que roda às vezes quebra a
  // ordem dos hooks. `paddingTop` fixo em 55 sobrava em aparelho sem entalhe
  // e faltava nos iPhone mais novos.
  const insets = useSafeAreaInsets();

  if (!livro) return null;

  return (
    <Modal visible={!!livro} animationType="slide" onRequestClose={onClose}>
      <View style={lr.container}>
        <StatusBar barStyle={P.statusBar} />
        {/* Header */}
        <View style={[lr.header, { paddingTop: insets.top + 12 }]}>
          <TouchableOpacity onPress={onClose} style={lr.closeBtn}>
            <Ionicons name="chevron-down" size={22} color={P.icone} />
          </TouchableOpacity>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={lr.headerTitle}>{nomeExibido}</Text>
            <Text style={lr.headerSub}>{t('biblia.capitulo')} {capitulo} · {versao.sigla}</Text>
          </View>
          <TouchableOpacity onPress={() => setMostrarTema(m => !m)} style={lr.closeBtn} accessibilityLabel={t('biblia.temaLeitura')}>
            <Text style={lr.aaTexto}>Aa</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => {
            // Com versículo(s) selecionado(s), compartilha só o trecho;
            // sem seleção, mantém o comportamento antigo (capítulo inteiro).
            if (versiculosSelecionados.length > 0) {
              const selecionados = versos.filter(v => versiculosSelecionados.includes(v.verse));
              const texto = selecionados.map(v => `${v.verse}. ${v.text.trim()}`).join('\n');
              const refVersos = formatarReferenciaVersos(versiculosSelecionados);
              const compartilhar = () => Share.share({ message: `${nomeExibido} ${capitulo}:${refVersos}\n\n${texto}\n\n— ${versao.sigla}\n\n${linhaCompartilharApp()}` });
              if (user && ehMembro) {
                Alert.alert(`${nomeExibido} ${capitulo}:${refVersos}`, undefined, [
                  { text: t('cartoes.enviarParaChat'), onPress: () => setEnviarParaChat(true) },
                  { text: t('cartoes.compartilharFora'), onPress: compartilhar },
                  { text: t('common.cancelar'), style: 'cancel' },
                ]);
              } else {
                compartilhar();
              }
            } else {
              const texto = versos.map(v => `${v.verse}. ${v.text.trim()}`).join('\n');
              Share.share({ message: `${nomeExibido} ${capitulo}\n\n${texto}\n\n— ${versao.sigla}\n\n${linhaCompartilharApp()}` });
            }
          }} style={lr.closeBtn}>
            <Ionicons name="share-outline" size={20} color={versiculosSelecionados.length > 0 ? P.destaque : P.icone} />
          </TouchableOpacity>
        </View>

        {mostrarTema && (
          <View style={lr.temaBar}>
            <Text style={lr.temaRotulo}>{t('biblia.temaLeitura')}</Text>
            {(['auto', 'creme', 'noite'] as TemaLeitor[]).map(tm => (
              <TouchableOpacity key={tm} style={[lr.temaChip, temaLeitor === tm && lr.temaChipAtivo]} onPress={() => escolherTema(tm)}>
                <Text style={[lr.temaChipTexto, temaLeitor === tm && lr.temaChipTextoAtivo]}>
                  {t(tm === 'auto' ? 'biblia.temaAuto' : tm === 'creme' ? 'biblia.temaCreme' : 'biblia.temaNoite')}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* Barra de seleção — só aparece com pelo menos 1 versículo tocado */}
        {versiculosSelecionados.length > 0 && (
          <View style={lr.selecaoBar}>
            <Text style={lr.selecaoTexto}>
              {t('biblia.versiculosSelecionados', { count: versiculosSelecionados.length })}
            </Text>
            <TouchableOpacity onPress={() => setVersiculosSelecionados([])} style={lr.selecaoLimpar}>
              <Ionicons name="close-circle" size={14} color={P.botaoTexto} />
              <Text style={lr.selecaoLimparTexto}>{t('biblia.limparSelecao')}</Text>
            </TouchableOpacity>
          </View>
        )}
        {versiculosSelecionados.length > 0 && (
          <View style={lr.marcarBar}>
            {CORES_MARCACAO.map(c => (
              <TouchableOpacity key={c.id} onPress={() => aplicarCor(c.id)} hitSlop={6}
                accessibilityLabel={t('biblia.marcarCor')}
                style={[lr.corBolinha, { backgroundColor: c.hex }]} />
            ))}
            {versiculosSelecionados.some(v => marcacoes[v]?.cor) && (
              <TouchableOpacity onPress={() => aplicarCor(null)} hitSlop={6} style={lr.corTirar}
                accessibilityLabel={t('biblia.tirarMarcacao')}>
                <Ionicons name="close" size={14} color={P.icone} />
              </TouchableOpacity>
            )}
            <View style={{ flex: 1 }} />
            <TouchableOpacity
              style={[lr.notaBtn, versiculosSelecionados.length !== 1 && { opacity: 0.35 }]}
              disabled={versiculosSelecionados.length !== 1}
              onPress={() => abrirNota(versiculosSelecionados[0])}
            >
              <Ionicons name="create-outline" size={15} color={P.destaque} />
              <Text style={lr.notaBtnTexto}>
                {versiculosSelecionados.length === 1 && marcacoes[versiculosSelecionados[0]]?.nota ? t('biblia.editarNota') : t('biblia.adicionarNota')}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Navegação de capítulos */}
        <View style={lr.capNav}>
          <TouchableOpacity style={[lr.capBtn, capitulo <= 1 && lr.capBtnDisabled]} onPress={() => mudarCap(capitulo - 1)}>
            <Ionicons name="chevron-back" size={18} color={capitulo <= 1 ? P.iconeOff : P.destaque} />
          </TouchableOpacity>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={lr.capScroll}>
            {Array.from({ length: livro.caps }, (_, i) => i + 1).map(cap => (
              <TouchableOpacity
                key={cap}
                style={[lr.capNum, cap === capitulo && lr.capNumAtivo]}
                onPress={() => mudarCap(cap)}
              >
                <Text style={[lr.capNumText, cap === capitulo && lr.capNumTextAtivo]}>{cap}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
          <TouchableOpacity style={[lr.capBtn, capitulo >= livro.caps && lr.capBtnDisabled]} onPress={() => mudarCap(capitulo + 1)}>
            <Ionicons name="chevron-forward" size={18} color={capitulo >= livro.caps ? P.iconeOff : P.destaque} />
          </TouchableOpacity>
        </View>

        {/* Conteúdo */}
        <ScrollView ref={scrollRef} contentContainerStyle={lr.scroll}>
          {loading && (
            <View style={lr.loadingWrap}>
              <ActivityIndicator color={P.destaque} size="large" />
              <Text style={lr.loadingText}>{t('midia.carregando')}</Text>
            </View>
          )}
          {!!error && (
            <View style={lr.errorWrap}>
              <Ionicons name="alert-circle-outline" size={32} color={P.textoFraco} />
              <Text style={lr.errorText}>{error}</Text>
              <TouchableOpacity style={lr.retryBtn} onPress={() => buscarCapitulo(capitulo)}>
                <Text style={lr.retryBtnText}>{t('biblia.tentarNovamente')}</Text>
              </TouchableOpacity>
            </View>
          )}
          {!loading && !error && doCache && (
            <View style={lr.cacheAviso}>
              <Ionicons name="cloud-offline-outline" size={14} color={P.destaque} />
              <Text style={lr.cacheAvisoTexto}>{t('biblia.mostrandoSalvoLocalmente')}</Text>
            </View>
          )}
          {!loading && !error && versos.map(v => {
            const selecionado = versiculosSelecionados.includes(v.verse);
            const marca = marcacoes[v.verse];
            const corHex = hexDaCor(marca?.cor ?? null);
            return (
              <TouchableOpacity
                key={v.verse}
                style={[lr.versoRow, !!corHex && { backgroundColor: corHex + P.marcaAlpha }, selecionado && lr.versoRowSelecionado]}
                activeOpacity={0.7}
                onPress={() => toggleVersiculo(v.verse)}
                onLayout={e => {
                  posicoes.current[v.verse] = e.nativeEvent.layout.y;
                  if (rolarPara.current === v.verse) {
                    rolarPara.current = null;
                    const y = Math.max(0, e.nativeEvent.layout.y - 12);
                    setTimeout(() => scrollRef.current?.scrollTo({ y, animated: true }), 250);
                  }
                }}
              >
                <Text style={[lr.versoNum, selecionado && lr.versoNumSelecionado]}>{v.verse}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={lr.versoText}>{v.text.trim()}</Text>
                  {!!marca?.nota && (
                    <TouchableOpacity style={lr.notaVerso} onPress={() => abrirNota(v.verse)}>
                      <Ionicons name="document-text-outline" size={13} color={P.notaCaixaIcone} style={{ marginTop: 2 }} />
                      <Text style={lr.notaVersoTexto} numberOfLines={3}>{marca.nota}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </TouchableOpacity>
            );
          })}
          {!loading && !error && !!copyright && (
            <Text style={lr.copyright}>{copyright}</Text>
          )}
          {!loading && !error && versos.length > 0 && plano && capitulo === plano.capitulo && (
            plano.estado === 'marcar' ? (
              <TouchableOpacity style={lr.planoLiBtn} onPress={plano.onMarcar}>
                <Ionicons name="checkmark-circle-outline" size={18} color={P.botaoTexto} />
                <Text style={lr.planoLiTexto}>{t('biblia.liEsteSalmo')}</Text>
              </TouchableOpacity>
            ) : (
              <View style={lr.planoFeito}>
                <Ionicons name="checkmark-circle" size={18} color={P.destaque} />
                <Text style={lr.planoFeitoTexto}>{t('biblia.salmoMarcado')}</Text>
              </View>
            )
          )}
          <View style={{ height: 40 }} />
        </ScrollView>
      </View>
        <Modal visible={!!notaEditando} transparent animationType="fade" onRequestClose={() => setNotaEditando(null)}>
          <KeyboardAvoidingView style={lr.notaFundo} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={lr.notaCaixa}>
              <Text style={lr.notaTitulo}>
                {t('biblia.notaEm', { ref: `${nomeExibido} ${capitulo}:${notaEditando?.verso ?? ''}` })}
              </Text>
              <TextInput
                style={lr.notaInput}
                multiline
                autoFocus
                maxLength={2000}
                placeholder={t('biblia.notaPlaceholder')}
                placeholderTextColor={P.textoFraco}
                value={notaEditando?.texto ?? ''}
                onChangeText={texto => setNotaEditando(n => (n ? { ...n, texto } : n))}
              />
              <View style={lr.notaAcoes}>
                {!!(notaEditando && marcacoes[notaEditando.verso]?.nota) && (
                  <TouchableOpacity style={lr.notaApagar} onPress={() => salvarNota(null)}>
                    <Text style={lr.notaApagarTexto}>{t('biblia.apagarNota')}</Text>
                  </TouchableOpacity>
                )}
                <View style={{ flex: 1 }} />
                <TouchableOpacity style={lr.notaCancelar} onPress={() => setNotaEditando(null)}>
                  <Text style={lr.notaCancelarTexto}>{t('common.cancelar')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={lr.notaSalvar} onPress={() => salvarNota(notaEditando?.texto ?? null)}>
                  <Text style={lr.notaSalvarTexto}>{t('common.salvar')}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardAvoidingView>
        </Modal>
        {!!user && (
          <EncaminharModal
            visivel={enviarParaChat}
            userId={user.id}
            cor="#F5C842"
            C={{ text: '#fff', textMuted: 'rgba(255,255,255,0.6)', sheetBg: '#1A1740', chipBg: 'rgba(255,255,255,0.08)',
              inputBg: 'rgba(255,255,255,0.08)', bubbleOtherBorder: 'rgba(255,255,255,0.12)' }}
            onFechar={() => setEnviarParaChat(false)}
            onEscolher={async d => {
              const nums = [...versiculosSelecionados].sort((a, b) => a - b);
              const sel = versos.filter(v => nums.includes(v.verse));
              const texto = sel.length === 1 ? sel[0].text.trim() : sel.map(v => `${v.verse}. ${v.text.trim()}`).join('\n');
              await enviarCartaoPara(t, d.fonte, 'versiculo', {
                ref: `${nomeExibido} ${capitulo}:${formatarReferenciaVersos(nums)}`, texto, versao: versao.sigla,
                livro: livro.slug, capitulo, versiculo: nums[0], versiculos: nums,
              }, user.id, '');
            }}
          />
        )}
    </Modal>
  );
}

function buildLr(P: PaletaLeitor) { return StyleSheet.create({
  container: { flex: 1, backgroundColor: P.fundo },
  header: { flexDirection: 'row', alignItems: 'center', paddingBottom: 12, paddingHorizontal: 16, backgroundColor: P.fundo, borderBottomWidth: 0.5, borderBottomColor: P.borda },
  closeBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '700', color: P.textoForte },
  headerSub: { fontSize: 11, color: P.destaque, marginTop: 2 },
  capNav: { flexDirection: 'row', alignItems: 'center', backgroundColor: P.barra, paddingVertical: 8 },
  capBtn: { paddingHorizontal: 12 },
  capBtnDisabled: { opacity: 0.3 },
  capScroll: { flexDirection: 'row', gap: 4, paddingHorizontal: 4 },
  capNum: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: P.chip },
  capNumAtivo: { backgroundColor: P.botao },
  capNumText: { fontSize: 12, color: P.textoSuave, fontWeight: '500' },
  capNumTextAtivo: { color: P.botaoTexto, fontWeight: '800' },
  scroll: { padding: 20 },
  planoLiBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: P.botao, borderRadius: 12, paddingVertical: 14, marginTop: 24 },
  planoLiTexto: { fontSize: 14, fontWeight: '700', color: P.botaoTexto },
  planoFeito: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 12, paddingVertical: 14, marginTop: 24, backgroundColor: P.destaqueFundo },
  planoFeitoTexto: { fontSize: 13, fontWeight: '600', color: P.destaque, flexShrink: 1, textAlign: 'center' },
  loadingWrap: { alignItems: 'center', paddingTop: 60, gap: 12 },
  loadingText: { color: P.textoFraco, fontSize: 14 },
  errorWrap: { alignItems: 'center', paddingTop: 60, gap: 12 },
  errorText: { color: P.textoFraco, fontSize: 14, textAlign: 'center', lineHeight: 22 },
  retryBtn: { backgroundColor: P.destaqueFundo, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 20, marginTop: 8 },
  cacheAviso: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: P.destaqueFundo, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12, marginBottom: 14 },
  cacheAvisoTexto: { fontSize: 11.5, color: P.destaque, flex: 1, lineHeight: 16 },
  retryBtnText: { color: P.destaque, fontWeight: '600' },
  versoRow: { flexDirection: 'row', marginBottom: 4, gap: 10, borderRadius: 8, padding: 4, marginHorizontal: -4 },
  versoRowSelecionado: { backgroundColor: P.selecao },
  versoNum: { fontSize: 11, color: P.destaque, fontWeight: '700', width: 22, paddingTop: 2 },
  versoNumSelecionado: { color: P.botaoTexto, backgroundColor: P.botao, borderRadius: 8, overflow: 'hidden', textAlign: 'center' },
  versoText: { fontSize: 17, color: P.texto, lineHeight: 28, marginBottom: 8 },
  notaVerso: { flexDirection: 'row', gap: 8, backgroundColor: P.notaCaixaFundo, borderWidth: 0.5, borderColor: P.notaCaixaBorda, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, marginBottom: 10 },
  notaVersoTexto: { flex: 1, fontSize: 14, color: P.notaCaixaTexto, lineHeight: 20 },
  marcarBar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: P.barra, borderBottomWidth: 0.5, borderBottomColor: P.borda },
  corBolinha: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: P.bolinhaBorda },
  corTirar: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: P.textoFraco, alignItems: 'center', justifyContent: 'center' },
  notaBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: P.destaqueBorda },
  notaBtnTexto: { fontSize: 12, fontWeight: '700', color: P.destaque },
  notaFundo: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 20 },
  notaCaixa: { backgroundColor: P.barra, borderRadius: 16, padding: 16 },
  notaTitulo: { fontSize: 15, fontWeight: '700', color: P.textoForte, marginBottom: 10 },
  notaInput: { minHeight: 120, maxHeight: 260, backgroundColor: P.chip, borderRadius: 10, padding: 12, color: P.textoForte, fontSize: 15, textAlignVertical: 'top' },
  notaAcoes: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 },
  notaApagar: { paddingVertical: 10, paddingHorizontal: 6 },
  notaApagarTexto: { fontSize: 13, fontWeight: '600', color: P.perigo },
  notaCancelar: { paddingVertical: 10, paddingHorizontal: 12 },
  notaCancelarTexto: { fontSize: 13, fontWeight: '600', color: P.textoSuave },
  notaSalvar: { backgroundColor: P.botao, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 18 },
  notaSalvarTexto: { fontSize: 13, fontWeight: '700', color: P.botaoTexto },
  copyright: { fontSize: 11, color: P.textoFraco, lineHeight: 16, marginTop: 18, paddingTop: 12, borderTopWidth: 0.5, borderTopColor: P.borda },
  selecaoBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: P.barra, paddingHorizontal: 16, paddingVertical: 8,
    borderBottomWidth: 0.5, borderBottomColor: P.borda,
  },
  selecaoTexto: { fontSize: 12, fontWeight: '700', color: P.destaque },
  selecaoLimpar: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: P.botao, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14 },
  temaBar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: P.barra, borderBottomWidth: 0.5, borderBottomColor: P.borda },
  temaRotulo: { fontSize: 12, fontWeight: '600', color: P.textoSuave, marginRight: 4 },
  temaChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, backgroundColor: P.chip },
  temaChipAtivo: { backgroundColor: P.botao },
  temaChipTexto: { fontSize: 12, fontWeight: '600', color: P.textoSuave },
  temaChipTextoAtivo: { color: P.botaoTexto },
  aaTexto: { fontSize: 15, fontWeight: '700', color: P.icone },
  selecaoLimparTexto: { fontSize: 11, fontWeight: '700', color: P.botaoTexto },
}); }

// ─── Main Screen ──────────────────────────────────────────────────────────────
export default function BibleScreen() {
  const { t, i18n } = useTranslation();
  const { user, isLoggedIn } = useAuth();
  const { isDark } = useTheme();
  const C = useMemo(() => paletaBiblia(isDark), [isDark]);
  const styles = useMemo(() => buildStyles(C), [C]);
  const route = useRoute<any>();
  const navigation = useNavigation<any>();
  const [busca, setBusca] = useState('');
  const [aba, setAba] = useState<'AT' | 'NT'>('AT');
  const [versaoSelecionada, setVersaoSelecionada] = useState(versoes[0]);
  const [modalVersoes, setModalVersoes] = useState(false);
  const [livroAberto, setLivroAberto] = useState<Livro | null>(null);
  const [capAbertura, setCapAbertura] = useState<number | undefined>(undefined);

  // Abre um capítulo específico quando chega via navegação (ex: botão "Ler
  // capítulo inteiro" do versículo do dia na Home).
  useEffect(() => {
    const { livroSlug, capitulo } = route.params ?? {};
    if (!livroSlug) return;
    const livro = [...livrosAT, ...livrosNT].find(l => l.slug === livroSlug);
    if (livro) {
      setCapAbertura(typeof capitulo === 'number' ? capitulo : 1);
      setLivroAberto(livro);
    }
    navigation.setParams({ livroSlug: undefined, capitulo: undefined });
  }, [route.params]);

  // Hook, não constante de módulo: a tela monta uma vez só e o app fica dias
  // aberto em segundo plano — como constante, quem não fecha o app
  // continuaria vendo o versículo de ontem.
  const VERSICULO_DIA_RAW = useVersiculoDoDia();
  const LIVRO_VERSICULO_DIA = useMemo(() => resolverLivroDoVersiculo(VERSICULO_DIA_RAW.ref), [VERSICULO_DIA_RAW.ref]);

  const abrirCapituloDoVersiculoDoDia = () => {
    if (!LIVRO_VERSICULO_DIA) return;
    setCapAbertura(LIVRO_VERSICULO_DIA.capitulo);
    setLivroAberto(LIVRO_VERSICULO_DIA.livro);
  };
  const [salvandoVersiculo, setSalvandoVersiculo] = useState(false);

  // ── Plano de leitura ──────────────────────────────────────────────────────
  // Uma leitura por dia (07/12/2026): marcar so libera o proximo Salmo no dia
  // seguinte, com sequencia de dias seguidos e "Desfazer" no mesmo dia. A
  // linha so e criada na primeira marcacao (antes era criada so de abrir a aba).
  const [plano, setPlano] = useState<PlanoEstado | null>(null);
  const [planoOcupado, setPlanoOcupado] = useState(false);
  // Dia do plano aberto no leitor (null = leitor aberto por outro caminho).
  const [diaAbertoNoPlano, setDiaAbertoNoPlano] = useState<number | null>(null);
  const [verPlanoCompleto, setVerPlanoCompleto] = useState(false);
  const salmoLivro = livrosAT.find(l => l.slug === 'psalms') ?? null;
  const totalPlano = PLANO_SALMOS.length;

  const carregarPlano = useCallback(async () => {
    if (!user) { setPlano(null); return; }
    const { data, error } = await supabase.rpc('plano_salmos_estado');
    if (!error && data) setPlano(data as PlanoEstado);
  }, [user?.id]);

  useEffect(() => { carregarPlano(); }, [carregarPlano]);
  // A tela fica montada por dias: ao voltar para a aba, o "hoje" e conferido de novo.
  useFocusEffect(useCallback(() => { carregarPlano(); }, [carregarPlano]));

  const abrirLeituraDoPlano = (dia: number) => {
    if (!salmoLivro || dia < 1 || dia > totalPlano) return;
    setDiaAbertoNoPlano(dia);
    setCapAbertura(PLANO_SALMOS[dia - 1]);
    setLivroAberto(salmoLivro);
  };

  const chamarPlano = async (fn: 'plano_salmos_marcar' | 'plano_salmos_desfazer' | 'plano_salmos_reiniciar') => {
    if (planoOcupado) return;
    setPlanoOcupado(true);
    const { data, error } = await supabase.rpc(fn);
    setPlanoOcupado(false);
    if (error || !data) {
      Alert.alert(t('biblia.erroAoSalvar'), t('biblia.planoErro'));
      return;
    }
    setPlano(data as PlanoEstado);
  };

  const marcarLeituraDeHoje = () => {
    if (!isLoggedIn || !user) {
      Alert.alert(t('biblia.facaLogin'), t('biblia.entreParaAcompanharPlano'));
      return;
    }
    if (plano?.lido_hoje || (plano && plano.dia_atual > totalPlano)) return;
    chamarPlano('plano_salmos_marcar');
  };

  const desfazerLeitura = () => chamarPlano('plano_salmos_desfazer');

  const reiniciarPlano = () => {
    if (!user) return;
    Alert.alert(t('biblia.reiniciarConfirmTitulo'), t('biblia.reiniciarConfirmMsg'), [
      { text: t('common.cancelar'), style: 'cancel' },
      { text: t('biblia.reiniciarPlano'), style: 'destructive', onPress: () => chamarPlano('plano_salmos_reiniciar') },
    ]);
  };

  // Botao "Li este Salmo" no leitor: so no Salmo do dia, e so se ainda nao marcou hoje.
  const planoNoLeitor = (() => {
    if (diaAbertoNoPlano === null || !plano) return undefined;
    const capitulo = PLANO_SALMOS[diaAbertoNoPlano - 1];
    if (diaAbertoNoPlano === plano.dia_atual && !plano.lido_hoje) {
      return { capitulo, estado: 'marcar' as const, onMarcar: marcarLeituraDeHoje };
    }
    if (diaAbertoNoPlano === plano.dia_atual - 1 && plano.lido_hoje) {
      return { capitulo, estado: 'feito' as const, onMarcar: () => {} };
    }
    return undefined;
  })();

  const livros = aba === 'AT' ? livrosAT : livrosNT;
  const langKey = getLangKey(versaoSelecionada.apiId);
  const livrosFiltrados = busca
    ? [...livrosAT, ...livrosNT].filter(l => l[langKey].toLowerCase().includes(busca.toLowerCase()))
    : livros;

  const idiomas = [...new Set(versoes.map(v => v.idioma))];

  // Versículo do dia no idioma atual do app (Perfil > Idioma).
  const versiculoTexto = getTextoVersiculo(VERSICULO_DIA_RAW, i18n.language);
  const versiculoRef = getReferenciaVersiculo(VERSICULO_DIA_RAW, i18n.language);
  const versiculoVersaoIdioma = getVersaoVersiculo(i18n.language, VERSICULO_DIA_RAW);

  const partilharVersiculo = async () => {
    await Share.share({
      message: `${versiculoTexto}\n\n— ${versiculoRef} (${versiculoVersaoIdioma})\n\n${linhaCompartilharApp()}`,
    });
  };

  const handleSalvarVersiculo = async () => {
    if (!isLoggedIn || !user) {
      Alert.alert(t('biblia.facaLogin'), t('biblia.entreParaSalvarVersiculos'));
      return;
    }
    setSalvandoVersiculo(true);
    const { error } = await supabase.from('saved_verses').upsert(
      { user_id: user.id, texto: versiculoTexto, referencia: versiculoRef, versao: versiculoVersaoIdioma },
      { onConflict: 'user_id,referencia,versao' }
    );
    setSalvandoVersiculo(false);
    if (error) { Alert.alert(t('biblia.erroAoSalvar'), error.message); return; }
    Alert.alert(t('biblia.salvoTitulo'), t('biblia.salvoMsg'));
  };

  const insets = useSafeAreaInsets();

  return (
    <View style={styles.container}>
      {/* Cabeçalho */}
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <View style={styles.headerTop}>
          <View>
            <Text style={styles.headerSub}>{t('biblia.leituraEEstudo')}</Text>
            <Text style={styles.headerTitulo}>{t('biblia.titulo')}</Text>
          </View>
          <TouchableOpacity style={styles.versaoBadge} onPress={() => setModalVersoes(true)}>
            <Text style={styles.bandeiraBadge}>{versaoSelecionada.idioma.split(' ')[0]}</Text>
            <Text style={styles.versaoTexto}>{versaoSelecionada.sigla}</Text>
            <Ionicons name="chevron-down" size={12} color="#F5C842" />
          </TouchableOpacity>
        </View>
      </View>

      {/* Modal versões */}
      <Modal visible={modalVersoes} transparent animationType="slide" onRequestClose={() => setModalVersoes(false)}>
        <TouchableOpacity style={styles.modalFundo} activeOpacity={1} onPress={() => setModalVersoes(false)}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitulo}>{t('biblia.escolherVersao')}</Text>
              <TouchableOpacity onPress={() => setModalVersoes(false)}>
                <Ionicons name="close" size={22} color={C.textPrimary} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>
              {idiomas.map((idioma) => (
                <View key={idioma}>
                  <Text style={styles.idiomaLabel}>{idioma}</Text>
                  {versoes.filter(v => v.idioma === idioma).map((versao) => (
                    <TouchableOpacity
                      key={versao.sigla}
                      style={[styles.versaoItem, versaoSelecionada.sigla === versao.sigla && styles.versaoItemAtivo]}
                      onPress={() => { setVersaoSelecionada(versao); setModalVersoes(false); }}
                    >
                      <View style={styles.versaoItemEsquerda}>
                        <Text style={styles.bandeira}>{versao.idioma.split(' ')[0]}</Text>
                        <View style={styles.versaoItemInfo}>
                          <Text style={[styles.versaoItemSigla, versaoSelecionada.sigla === versao.sigla && styles.versaoItemSiglaAtiva]}>
                            {versao.sigla}
                          </Text>
                          <Text style={styles.versaoItemNome}>{versao.nome}</Text>
                        </View>
                      </View>
                      {versaoSelecionada.sigla === versao.sigla && (
                        <Ionicons name="checkmark-circle" size={20} color="#534AB7" />
                      )}
                    </TouchableOpacity>
                  ))}
                </View>
              ))}
              <View style={{ height: 30 }} />
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

      <ScrollView showsVerticalScrollIndicator={false}>

        {/* Versículo do dia */}
        <View style={styles.versiculo}>
          <Text style={styles.versiculoLabel}>{t('home.versiculoDoDia')}</Text>
          <Text style={styles.versiculoTexto}>{versiculoTexto}</Text>
          <View style={styles.versiculoRefRow}>
            <Text style={styles.versiculoRef}>{versiculoRef} • {versiculoVersaoIdioma}</Text>
            {!!LIVRO_VERSICULO_DIA && (
              <TouchableOpacity style={styles.versiculoLerCapBtn} onPress={abrirCapituloDoVersiculoDoDia}>
                <Text style={styles.versiculoLerCapTexto}>{t('home.lerCapituloInteiro')}</Text>
                <Ionicons name="chevron-forward" size={12} color="#F5C842" />
              </TouchableOpacity>
            )}
          </View>
          <View style={styles.versiculoBtns}>
            <TouchableOpacity style={styles.versiculoBtn} onPress={partilharVersiculo}>
              <Ionicons name="share-outline" size={13} color="rgba(255,255,255,0.7)" />
              <Text style={styles.versiculoBtnTexto}>{t('common.compartilhar')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.versiculoBtn} onPress={handleSalvarVersiculo} disabled={salvandoVersiculo}>
              <Ionicons name="bookmark-outline" size={13} color="#F5C842" />
              <Text style={[styles.versiculoBtnTexto, { color: '#F5C842' }]}>{salvandoVersiculo ? t('common.salvando') : t('common.salvar')}</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Plano de leitura */}
        <View style={styles.planoCard}>
          {plano !== null && plano.dia_atual > totalPlano ? (
            <>
              <View style={styles.planoTopo}>
                <View>
                  <Text style={styles.planoTitulo}>{t('biblia.planoTitulo')}</Text>
                  <Text style={styles.planoDia}>{t('biblia.planoConcluido')}</Text>
                </View>
                <Ionicons name="trophy-outline" size={20} color="#F5C842" />
              </View>
              {verPlanoCompleto && (
                <View style={styles.planoLeituras}>
                  {PLANO_SALMOS.map((n, i) => (
                    <TouchableOpacity key={i} style={[styles.leituraItem, i === PLANO_SALMOS.length - 1 && { borderBottomWidth: 0 }]}
                      onPress={() => abrirLeituraDoPlano(i + 1)}>
                      <View style={[styles.check, styles.checkFeito]}>
                        <Ionicons name="checkmark" size={12} color="#fff" />
                      </View>
                      <Text style={styles.leituraTexto}>{t('biblia.diaCurto', { dia: i + 1 })} · {t('biblia.salmo')} {n}</Text>
                      <Ionicons name="chevron-forward" size={14} color="rgba(255,255,255,0.3)" />
                    </TouchableOpacity>
                  ))}
                </View>
              )}
              <TouchableOpacity style={styles.planoVerTodos} onPress={() => setVerPlanoCompleto(v => !v)} hitSlop={6}>
                <Text style={styles.planoVerTodosTexto}>{verPlanoCompleto ? t('biblia.ocultarPlano') : t('biblia.releiaOsSalmos')}</Text>
                <Ionicons name={verPlanoCompleto ? 'chevron-up' : 'chevron-down'} size={14} color="rgba(255,255,255,0.7)" />
              </TouchableOpacity>
              {plano.lido_hoje && (
                <TouchableOpacity style={styles.planoDesfazer} onPress={desfazerLeitura} disabled={planoOcupado}>
                  <Text style={styles.planoDesfazerTexto}>{t('biblia.desfazer')}</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity style={styles.planoReiniciarBtn} onPress={reiniciarPlano} disabled={planoOcupado}>
                <Ionicons name="refresh" size={14} color="#1A1740" />
                <Text style={styles.planoReiniciarTexto}>{t('biblia.reiniciarPlano')}</Text>
              </TouchableOpacity>
            </>
          ) : (() => {
            const dia = (plano?.dia_atual ?? 1);
            const lidoHoje = !!plano?.lido_hoje;
            return (
            <>
              <View style={styles.planoTopo}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.planoTitulo}>{t('biblia.planoTitulo')}</Text>
                  <Text style={styles.planoDia}>
                    {!user ? t('biblia.facaLoginParaAcompanhar') : t('biblia.diaXdeY', { dia: lidoHoje ? dia - 1 : dia, total: totalPlano })}
                    {!!plano && plano.sequencia >= 2 ? `  ·  ${t('biblia.sequenciaDias', { count: plano.sequencia })}` : ''}
                  </Text>
                </View>
                <Ionicons name="book-outline" size={20} color="rgba(255,255,255,0.4)" />
              </View>
              <View style={styles.progressoBarra}>
                <View style={[styles.progressoFill, { width: `${(dia - 1) / totalPlano * 100}%` }]} />
              </View>
              {!lidoHoje && !!plano?.dias_sem_ler && plano.dias_sem_ler >= 2 && (
                <Text style={styles.planoVolta}>{t('biblia.continueDeOndeParou', { count: plano.dias_sem_ler })}</Text>
              )}
              <View style={styles.planoLeituras}>
                {(verPlanoCompleto
                  ? PLANO_SALMOS.map((_, i) => i + 1)
                  : [dia > 1 ? dia - 1 : null, dia].filter((d): d is number => d !== null))
                  .map((d, idx, arr) => (
                    <TouchableOpacity
                      key={d}
                      style={[styles.leituraItem, idx === arr.length - 1 && { borderBottomWidth: 0 }]}
                      onPress={() => abrirLeituraDoPlano(d)}
                    >
                      <View style={[styles.check, d < dia && styles.checkFeito]}>
                        {d < dia
                          ? <Ionicons name="checkmark" size={12} color="#fff" />
                          : <Ionicons name="ellipse-outline" size={12} color="#534AB7" />}
                      </View>
                      <Text style={[styles.leituraTexto, d === dia && !lidoHoje && { color: '#534AB7', fontWeight: '500' }]}>
                        {verPlanoCompleto ? `${t('biblia.diaCurto', { dia: d })} · ` : ''}{t('biblia.salmo')} {PLANO_SALMOS[d - 1]}{d === dia ? (lidoHoje ? t('biblia.amanhaSufixo') : t('biblia.hojeSufixo')) : ''}
                      </Text>
                      <Ionicons name="chevron-forward" size={14} color="rgba(255,255,255,0.3)" />
                    </TouchableOpacity>
                  ))}
              </View>
              <TouchableOpacity style={styles.planoVerTodos} onPress={() => setVerPlanoCompleto(v => !v)} hitSlop={6}>
                <Text style={styles.planoVerTodosTexto}>{verPlanoCompleto ? t('biblia.ocultarPlano') : t('biblia.verPlanoCompleto')}</Text>
                <Ionicons name={verPlanoCompleto ? 'chevron-up' : 'chevron-down'} size={14} color="rgba(255,255,255,0.7)" />
              </TouchableOpacity>
              {lidoHoje ? (
                <View style={styles.planoFeitoLinha}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
                    <Ionicons name="checkmark-circle" size={16} color="#F5C842" />
                    <Text style={styles.planoFeitoTexto}>{t('biblia.leituraFeitaHoje')}</Text>
                  </View>
                  <TouchableOpacity onPress={desfazerLeitura} disabled={planoOcupado} hitSlop={10}>
                    <Text style={styles.planoDesfazerTexto}>{t('biblia.desfazer')}</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity style={styles.planoMarcarBtn} onPress={marcarLeituraDeHoje} disabled={planoOcupado}>
                  <Ionicons name="checkmark-circle-outline" size={16} color="#1A1740" />
                  <Text style={styles.planoMarcarTexto}>{t('biblia.marcarLeituraHoje')}</Text>
                </TouchableOpacity>
              )}
            </>
            );
          })()}
        </View>

        {/* Abas AT / NT — a busca de livro fica logo acima delas (antes ficava
            no cabecalho, longe da lista que ela filtra). */}
        <View style={styles.abasContainer}>
          <View style={styles.busca}>
            <Ionicons name="search" size={18} color={C.accent} />
            <TextInput
              style={styles.buscaInput}
              placeholder={t('biblia.buscarLivro')}
              placeholderTextColor={C.placeholder}
              value={busca}
              onChangeText={setBusca}
            />
            {!!busca && (
              <TouchableOpacity onPress={() => setBusca('')}>
                <Ionicons name="close-circle" size={16} color={C.textMuted} />
              </TouchableOpacity>
            )}
          </View>
          {!busca && (
            <View style={styles.abas}>
              <TouchableOpacity style={[styles.aba, aba === 'AT' && styles.abaAtiva]} onPress={() => setAba('AT')}>
                <Text style={[styles.abaTexto, aba === 'AT' && styles.abaTextoAtivo]}>
                  {t('biblia.antigoTestamento')} ({livrosAT.length})
                </Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.aba, aba === 'NT' && styles.abaAtiva]} onPress={() => setAba('NT')}>
                <Text style={[styles.abaTexto, aba === 'NT' && styles.abaTextoAtivo]}>
                  {t('biblia.novoTestamento')} ({livrosNT.length})
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {busca && (
            <Text style={styles.buscaResultado}>
              {livrosFiltrados.length} {livrosFiltrados.length !== 1 ? t('biblia.resultados') : t('biblia.resultado')} {t('biblia.para')} "{busca}"
            </Text>
          )}

          <View style={styles.livrosGrid}>
            {livrosFiltrados.map((livro, index) => (
              <TouchableOpacity
                key={index}
                style={styles.livroBtn}
                onPress={() => { setDiaAbertoNoPlano(null); setCapAbertura(undefined); setLivroAberto(livro); }}
                activeOpacity={0.7}
              >
                <Text style={styles.livroNome}>{nomeLivro(livro, langKey)}</Text>
                <Text style={styles.livroCaps}>{livro.caps} {t('biblia.capAbrev')}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={{ height: 30 }} />
      </ScrollView>

      {/* Leitor interno */}
      <LeitorModal
        livro={livroAberto}
        versao={versaoSelecionada}
        capInicial={capAbertura}
        plano={planoNoLeitor}
        onClose={() => { setLivroAberto(null); setCapAbertura(undefined); setDiaAbertoNoPlano(null); }}
      />
    </View>
  );
}

function buildStyles(C: PaletaBiblia) { return StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  header: { backgroundColor: '#1A1740', paddingBottom: 16, paddingHorizontal: 18 },
  headerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerSub: { fontSize: 12, color: 'rgba(255,255,255,0.5)' },
  headerTitulo: { fontSize: 18, fontWeight: '500', color: '#fff', marginTop: 2 },
  versaoBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(245,200,66,0.2)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 },
  bandeiraBadge: { fontSize: 16 },
  versaoTexto: { fontSize: 12, fontWeight: '500', color: '#F5C842' },
  // Contorno na cor de destaque e texto de exemplo escuro: com borda fina e
  // placeholder lilas claro, o campo quase sumia no fundo.
  busca: { backgroundColor: C.cardBg, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1.5, borderColor: C.accent, marginBottom: 12 },
  buscaInput: { flex: 1, fontSize: 15, fontWeight: '500', color: C.textPrimary },
  modalFundo: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalCard: { flexShrink: 1, backgroundColor: C.cardBg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '80%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  modalTitulo: { fontSize: 16, fontWeight: '500', color: C.textPrimary },
  idiomaLabel: { fontSize: 11, fontWeight: '500', color: C.textMuted, textTransform: 'uppercase', letterSpacing: 0.8, marginTop: 16, marginBottom: 8 },
  versaoItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, borderRadius: 12, marginBottom: 6, backgroundColor: C.bg },
  versaoItemAtivo: { backgroundColor: C.chipBg },
  versaoItemEsquerda: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  bandeira: { fontSize: 26 },
  versaoItemInfo: { flex: 1 },
  versaoItemSigla: { fontSize: 14, fontWeight: '500', color: C.textPrimary },
  versaoItemSiglaAtiva: { color: C.accent },
  versaoItemNome: { fontSize: 12, color: C.textMuted, marginTop: 2 },
  versiculo: { backgroundColor: '#1A1740', margin: 14, borderRadius: 16, padding: 18 },
  versiculoLabel: { fontSize: 10, fontWeight: '500', color: '#F5C842', letterSpacing: 1, textTransform: 'uppercase', marginBottom: 8 },
  versiculoTexto: { fontSize: 14, color: 'rgba(255,255,255,0.9)', lineHeight: 22, fontStyle: 'italic' },
  versiculoRef: { fontSize: 12, color: 'rgba(255,255,255,0.4)', flexShrink: 1 },
  versiculoRefRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  versiculoLerCapBtn: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  versiculoLerCapTexto: { fontSize: 11, fontWeight: '600', color: '#F5C842' },
  versiculoBtns: { flexDirection: 'row', gap: 8, marginTop: 12 },
  versiculoBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(255,255,255,0.1)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20 },
  versiculoBtnTexto: { fontSize: 11, color: 'rgba(255,255,255,0.7)' },
  planoCard: { backgroundColor: '#2D2880', marginHorizontal: 14, borderRadius: 16, marginBottom: 14 },
  planoTopo: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14 },
  planoTitulo: { fontSize: 14, fontWeight: '500', color: '#fff' },
  planoDia: { fontSize: 11, color: 'rgba(255,255,255,0.5)', marginTop: 2 },
  progressoBarra: { height: 3, backgroundColor: 'rgba(255,255,255,0.15)', marginHorizontal: 14 },
  progressoFill: { height: 3, backgroundColor: '#F5C842', width: '27%', borderRadius: 2 },
  planoLeituras: { padding: 14 },
  leituraItem: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 0.5, borderBottomColor: 'rgba(255,255,255,0.08)' },
  check: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: '#534AB7', alignItems: 'center', justifyContent: 'center' },
  checkFeito: { backgroundColor: '#534AB7', borderColor: '#534AB7' },
  leituraTexto: { flex: 1, fontSize: 13, color: 'rgba(255,255,255,0.8)' },
  planoMarcarBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#F5C842', borderRadius: 12, paddingVertical: 12, marginHorizontal: 14, marginBottom: 14 },
  planoMarcarTexto: { fontSize: 13, fontWeight: '700', color: '#1A1740' },
  planoReiniciarBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#F5C842', borderRadius: 12, paddingVertical: 12, marginHorizontal: 14, marginBottom: 14 },
  planoReiniciarTexto: { fontSize: 13, fontWeight: '700', color: '#1A1740' },
  planoVerTodos: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingBottom: 12, marginTop: -4 },
  planoVerTodosTexto: { fontSize: 12, fontWeight: '600', color: 'rgba(255,255,255,0.7)' },
  planoVolta: { fontSize: 12, color: '#F5C842', marginHorizontal: 14, marginTop: 10, lineHeight: 17 },
  planoFeitoLinha: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, backgroundColor: 'rgba(245,200,66,0.12)', borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, marginHorizontal: 14, marginBottom: 14 },
  planoFeitoTexto: { fontSize: 13, fontWeight: '600', color: '#F5C842', flexShrink: 1 },
  planoDesfazer: { alignSelf: 'center', paddingVertical: 4, marginBottom: 8 },
  planoDesfazerTexto: { fontSize: 13, fontWeight: '600', color: 'rgba(255,255,255,0.7)', textDecorationLine: 'underline' },
  abasContainer: { paddingHorizontal: 14 },
  abas: { flexDirection: 'row', backgroundColor: C.chipBg, borderRadius: 10, overflow: 'hidden', marginBottom: 12 },
  aba: { flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: 10 },
  abaAtiva: { backgroundColor: C.abaAtiva },
  abaTexto: { fontSize: 11, fontWeight: '500', color: C.textMuted },
  abaTextoAtivo: { color: C.abaAtivaTexto },
  buscaResultado: { fontSize: 12, color: C.textMuted, marginBottom: 10 },
  livrosGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  livroBtn: { backgroundColor: C.cardBg, borderRadius: 10, padding: 10, borderWidth: 0.5, borderColor: C.cardBorder, width: '31%', alignItems: 'center' },
  livroNome: { fontSize: 12, fontWeight: '500', color: C.textPrimary, textAlign: 'center' },
  livroCaps: { fontSize: 10, color: C.textMuted, marginTop: 3 },
}); }
