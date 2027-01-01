import React, { useState, useEffect, useRef, useCallback, useMemo, createContext, useContext } from 'react';
import {
  View, Text, StyleSheet, FlatList, TextInput, TouchableOpacity, Image, Pressable,
  KeyboardAvoidingView, Platform, Modal, ActivityIndicator, Alert, StatusBar, Keyboard, Linking, ScrollView, AppState,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import * as ImagePicker from 'expo-image-picker';
import { supabase } from '../lib/supabase';
import { apagarLinha } from '../lib/db';
import { useTheme } from '../lib/theme';
import { separarLinks, soLinkDeImagem } from '../lib/links';
import { extractYoutubeId, youtubeThumbnail } from '../lib/youtube';
import { binarioPodeGravarAudio } from '../lib/recursosNativos';
import TextoComLinks from './TextoComLinks';
import AudioMensagem from './AudioMensagem';
import GravadorAudio from './GravadorAudio';
import {
  type MensagemGeral, type Reacao, REACOES,
  enviarArquivo, formatoDaImagem, urlDaMidia, urlGuardada, preCarregarUrls, apagarMidia,
  marcarComoLido, horaCurta, chaveDoDia, rotuloDoDia,
  VIDEO_MAX_SEGUNDOS, ARQUIVO_MAX_MB,
  formatoDoArquivo, anexoEhAudio, formatarTamanho, binarioTemSeletorDeArquivos, escolherArquivo, tamanhoLocal,
  prepararImagem, type ArquivoEscolhido, type Compartilhado,
} from '../lib/chatGeral';
import { formatarTempo, duracaoDoAudio } from '../lib/chatAudio';
import RegrasDoChat from './RegrasDoChat';
import PlayerDeVideo from './PlayerDeVideo';
import CapaDoVideo from './CapaDoVideo';
import { salvarNaGaleria } from '../lib/salvarNaGaleria';
import { useFolgaDoTeclado } from '../lib/folgaDoTeclado';
import { registrarChatAberto } from '../lib/chatAberto';
import BotaoNegrito from './BotaoNegrito';
import EscolherEmoji from './EscolherEmoji';
import MemesModal from './MemesModal';
import { enviarVideoDoChat, textoDoProgresso, ehArquivoDeVideo, type ProgressoVideo } from '../lib/videoDoChat';
import { memeParaEnviar, salvarMemeDeUrl, MEME_VIDEO_MAX_SEGUNDOS, type Meme } from '../lib/memes';
import { gifParaEnviar, type Gif } from '../lib/gifs';
import { colarDisponivel, temImagemParaColar, colarImagem } from '../lib/colarImagem';
import { useEmojisFavoritos } from '../lib/emojisFavoritos';
import { alternarNegrito, semFormatacao } from '../lib/negrito';
import { useModeracaoChat, denunciarMensagem, barrarSeOfensivo } from '../lib/moderacao';
import { BUCKET_CHAT_GERAL } from '../lib/chatGeral';
import { TEXTO_CHAT_MAX } from '../lib/chatAnexos';
import { type FonteChat, fonteIgreja, chaveDaFonte, deLinha, paraLinha, marcarLido, infoDaMensagem, type LinhaInfo } from '../lib/chatFonte';
import { erroDaConversa } from '../lib/conversas';
import { NavigationContext } from '@react-navigation/native';
import {
  aindaPodeEditar, editarMensagem, lerFixada, fixarMensagem, possoModerar, criarEnquete,
  participantesDoChat, buscaDeMencao, inserirMencao, mencoesNoTexto, estaSilenciado, silenciar,
  leituraDosOutros, type Fixada, type Participante,
} from '../lib/chatRecursos';
import { encaminhar } from '../lib/encaminhar';
import { pararAudioDoChat } from '../lib/audioDoChat';
import { useDigitando, useEstaOnline } from '../lib/presenca';
import GifDeVideo, { ehGifDeVideo } from './GifDeVideo';
import { requireOptionalNativeModule as moduloNativo } from 'expo-modules-core';
// Câmera estilo WhatsApp (18/12/2026): só onde o binário tem o expo-camera.
const CameraDoChat: React.ComponentType<any> | null = moduloNativo('ExpoCamera') ? require('./CameraDoChat').default : null;
import { ArrastarParaResponder, EnqueteCartao, CriarEnqueteModal, EncaminharModal, AnexarFolha, type OpcaoAnexo } from './ChatExtras';
import { CartaoNaBolha, CriarOracaoModal, CriarEventoModal, EscolherContatoModal, MidiaDoChatModal, FavoritasModal } from './ChatCartoes';
import { EscolherLocalizacaoModal, MapaDoChatModal, type EscolhaLocalizacao } from './LocalizacaoModais';
import { AgendarMensagemModal, AgendadasModal, TranscreverAudio, agendarMensagem, minhasAgendadas, quandoTexto } from './ChatAgendaETranscricao';
import { localizacaoDisponivel, comecarAoVivo, estouCompartilhando, pararAoVivo, horaCurta as horaAte } from '../lib/localizacao';
import {
  criarCartao, textoDoCartao, idsFavoritos, favoritar, desfavoritar, idsOcultos, ocultarParaMim,
  enviarImagemDoEvento, criarEventoDoGrupoPeloChat,
  type TipoCartao, type DadosEvento,
} from '../lib/chatCartoes';
import type { ExtraEvento } from './ChatCartoes';
import type { MembroParaConversa } from '../lib/conversas';
import { LeitorModal, versaoPadraoDoIdioma, versoes } from '../screens/BibleScreen';
import { livrosAT, livrosNT, type Livro } from '../lib/bibliaLivros';
import type { RefBiblica } from '../lib/referenciasBiblicas';

const TODOS_OS_LIVROS: Livro[] = [...livrosAT, ...livrosNT];

// ─── Chat da Igreja ──────────────────────────────────────────────────────────
// O chat geral dos membros, aberto pelo card da Home. Funciona como o WhatsApp:
// texto e emoji (teclado do celular), fotos/memes/GIFs, vídeos de até 2 min,
// anexos (áudio baixado, PDF, documentos — 13/10/2026), mensagem de voz,
// links com prévia (YouTube com miniatura), reações, responder e apagar.
//
// Quem pode o quê é decidido no BANCO (migração 20261011090000): só membros
// leem e escrevem; o autor apaga a própria mensagem; o Admin apaga qualquer
// uma, vê denúncias e silencia. Esta tela só reflete isso.

const COR = '#008069';

// Cor e bucket do chat aberto, para as peças lá de baixo (foto, vídeo,
// arquivo, "Reações e visualizações") — 18/10/2026, tela única dos chats.
const ChatCtx = createContext<{ cor: string; bucket: string; mb: MinhaBolha }>({ cor: COR, bucket: BUCKET_CHAT_GERAL, mb: minhaBolha(COR, false, false) });

// ─── Cores da MINHA bolha (01/12/2026) ──────────────────────────────────────
// No padrão de sempre, a minha bolha é a cor do chat com letra branca. No
// Chat da Igreja ela fica igual à do WhatsApp (verde-claro com letra escura;
// verde-escuro no modo escuro), para os mais velhos não estranharem a troca.
type MinhaBolha = {
  bg: string; texto: string; suave: string; hora: string;
  trilho: string; progresso: string; link: string; fundoInterno: string;
};
function minhaBolha(cor: string, whatsapp: boolean, isDark: boolean): MinhaBolha {
  if (whatsapp && !isDark) return {
    bg: '#D9FDD3', texto: '#111B21', suave: 'rgba(17,27,33,0.72)', hora: 'rgba(17,27,33,0.5)',
    trilho: 'rgba(17,27,33,0.18)', progresso: '#00A884', link: '#027EB5', fundoInterno: 'rgba(17,27,33,0.06)',
  };
  if (whatsapp && isDark) return {
    bg: '#005C4B', texto: '#E9EDEF', suave: 'rgba(233,237,239,0.85)', hora: 'rgba(233,237,239,0.6)',
    trilho: 'rgba(255,255,255,0.3)', progresso: '#FFFFFF', link: '#53BDEB', fundoInterno: 'rgba(0,0,0,0.18)',
  };
  return {
    bg: cor, texto: '#fff', suave: 'rgba(255,255,255,0.85)', hora: 'rgba(255,255,255,0.7)',
    trilho: 'rgba(255,255,255,0.35)', progresso: '#fff', link: '#fff', fundoInterno: 'rgba(255,255,255,0.16)',
  };
}

function paletaChat(isDark: boolean, whatsapp = false) {
  // Chat da Igreja no visual do WhatsApp (01/12/2026).
  if (whatsapp) return isDark ? {
    bg: '#0B141A', bubbleOtherBg: '#202C33', bubbleOtherBorder: '#202C33',
    text: '#E9EDEF', textMuted: '#8696A0', inputBg: '#2A3942', inputBarBg: '#1F2C34',
    inputBarBorder: '#1F2C34', emptyIcon: '#3B4A54', placeholder: '#8696A0',
    sheetBg: '#1F2C34', chipBg: '#2A3942', diaBg: '#182229',
  } : {
    bg: '#EFEAE2', bubbleOtherBg: '#FFFFFF', bubbleOtherBorder: '#FFFFFF',
    text: '#111B21', textMuted: '#667781', inputBg: '#FFFFFF', inputBarBg: '#F0F2F5',
    inputBarBorder: '#E9EDEF', emptyIcon: '#B9C3BD', placeholder: '#8696A0',
    sheetBg: '#FFFFFF', chipBg: '#F0F2F5', diaBg: '#FFFFFF',
  };
  return isDark ? {
    bg: '#141210', bubbleOtherBg: '#1F1C19', bubbleOtherBorder: '#34302B',
    text: '#F3EEE6', textMuted: '#B5ACA0', inputBg: '#2A2622', inputBarBg: '#1F1C19',
    inputBarBorder: '#34302B', emptyIcon: '#4A4478', placeholder: '#7F776C',
    sheetBg: '#1F1C19', chipBg: '#2A2622', diaBg: 'rgba(255,255,255,0.08)',
  } : {
    bg: '#F7F4EE', bubbleOtherBg: '#FFFFFF', bubbleOtherBorder: '#E5E0D8',
    text: '#1A1A2E', textMuted: '#8C8799', inputBg: '#F0EDE8', inputBarBg: '#FFFFFF',
    inputBarBorder: '#E5E0D8', emptyIcon: '#C9C4E8', placeholder: '#A19B92',
    sheetBg: '#FFFFFF', chipBg: '#F0EDE8', diaBg: 'rgba(26,26,46,0.07)',
  };
}
type PaletaChat = ReturnType<typeof paletaChat>;

// Quantas mensagens vêm ao abrir o chat e a cada rolagem para trás.
const PAGINA_INICIAL = 300;
const PAGINA_ANTIGAS = 200;

type Linha =
  | { tipo: 'dia'; id: string; rotulo: string }
  | { tipo: 'msg'; id: string; msg: MensagemGeral };

// Foto/vídeo/arquivo que vai subir: vem da galeria, do seletor de arquivos ou
// do menu Compartilhar do celular (components/RecebeCompartilhamento.tsx).
type MidiaLocal = {
  uri: string;
  mimeType?: string | null;
  width?: number | null;
  height?: number | null;
  duration?: number | null;
  fileSize?: number | null;
};

// ─── UMA tela para os três chats (18/10/2026) ───────────────────────────────
// Sem `fonte`, é o Chat da Igreja. Com `fonte` (lib/chatFonte.ts), a mesma
// tela abre o chat de um grupo ou o da Banda, com tudo igual: reações,
// responder, quem viu, prévia de links, anexos, áudio, negrito, moderação.
export default function ChatGeralModal({
  visible, userId, ehAdmin, onClose, compartilhado, onCompartilhadoUsado,
  fonte: fonteProp, autorNome = '', onCabecalho, children,
}: {
  visible: boolean;
  userId: string;
  ehAdmin: boolean;
  onClose: () => void;
  /** De qual chat se trata (padrão: Chat da Igreja). */
  fonte?: FonteChat;
  /** Nome gravado na mensagem (grupos e Banda; o da Igreja vem do banco). */
  autorNome?: string;
  /** Veio de outro app pelo menu Compartilhar: fica pronto para enviar. */
  compartilhado?: Compartilhado | null;
  /** Avisado quando o conteúdo compartilhado já foi aplicado à tela. */
  onCompartilhadoUsado?: () => void;
  /** Toque no nome do chat (grupo de conversa: abre "Dados do grupo"). */
  onCabecalho?: () => void;
  /** Telas que abrem POR CIMA deste chat (ex.: Dados do grupo). Ficam dentro
   *  do Modal: dois Modals irmãos trocando juntos travam no iPhone. */
  children?: React.ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const { isDark } = useTheme();
  const fonte = useMemo(() => fonteProp ?? fonteIgreja(t), [fonteProp, t]);
  // A cor do chat (verde WhatsApp na Igreja, a cor do grupo, a da Banda).
  // No modo escuro o verde do WhatsApp fica mais claro, para ser lido.
  const whatsapp = fonte.visual === 'whatsapp';
  const COR = whatsapp && isDark ? '#00A884' : fonte.cor;
  const MB = useMemo(() => minhaBolha(fonte.cor, whatsapp, isDark), [fonte.cor, whatsapp, isDark]);
  const ctx = useMemo(() => ({ cor: COR, bucket: fonte.bucket, mb: MB }), [COR, fonte.bucket, MB]);
  const destinoUpload = fonte.prefixo ? { bucket: fonte.bucket, prefixo: fonte.prefixo } : undefined;
  const obterUrl = useCallback((c: string) => urlDaMidia(c, fonte.bucket), [fonte.bucket]);
  const C = useMemo(() => paletaChat(isDark, whatsapp), [isDark, whatsapp]);
  const cs = useMemo(() => buildStyles(C, COR, whatsapp
    ? { header: isDark ? '#1F2C34' : '#008069', envio: '#00A884' }
    : undefined), [C, COR, whatsapp, isDark]);

  const [mensagens, setMensagens] = useState<MensagemGeral[]>([]);
  const [reacoes, setReacoes] = useState<Reacao[]>([]);
  const [denuncias, setDenuncias] = useState<Record<string, number>>({});
  const [silenciados, setSilenciados] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [progVideo, setProgVideo] = useState<ProgressoVideo | null>(null);
  const [respondendo, setRespondendo] = useState<MensagemGeral | null>(null);
  const [menuDe, setMenuDe] = useState<MensagemGeral | null>(null);
  // Memes salvos (12/11/2026).
  const [memesAberto, setMemesAberto] = useState(false);
  // "Reações e visualizações" de uma mensagem (16/10/2026).
  const [infoDe, setInfoDe] = useState<MensagemGeral | null>(null);
  const abrirInfo = (m: MensagemGeral) => {
    setMenuDe(null);
    // Espera o menu fechar: dois Modals trocando juntos travam no iPhone.
    setTimeout(() => setInfoDe(m), 350);
  };
  const [fotoAberta, setFotoAberta] = useState<string | null>(null);
  const [audioAtivo, setAudioAtivo] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);
  const podeGravar = useMemo(() => binarioPodeGravarAudio(), []);
  const podeAnexarArquivo = useMemo(() => binarioTemSeletorDeArquivos(), []);
  const inputRef = useRef<TextInput>(null);
  const listaRef = useRef<FlatList<Linha>>(null);
  // Histórico completo (31/12/2026): as mensagens não somem mais, então a
  // tela abre com as mais novas e busca as antigas ao rolar para cima.
  const [temMais, setTemMais] = useState(false);
  const [buscandoAntigas, setBuscandoAntigas] = useState(false);
  const antigasRef = useRef(false);
  const mensagensRef = useRef<MensagemGeral[]>([]);
  mensagensRef.current = mensagens;
  // Resultados da busca que estão fora do que já foi carregado.
  const [achadas, setAchadas] = useState<MensagemGeral[]>([]);
  const [procurando, setProcurando] = useState(false);
  // Mensagem para onde a lista deve ir assim que aparecer.
  const [irPara, setIrPara] = useState<string | null>(null);

  // ── Recursos do WhatsApp (01/12/2026) ─────────────────────────────────────
  const chave = chaveDaFonte(fonte);
  const [fixada, setFixada] = useState<Fixada | null>(null);
  const [moderaChat, setModeraChat] = useState(false);
  const [mudo, setMudo] = useState(false);
  const [buscando, setBuscando] = useState(false);
  const [termo, setTermo] = useState('');
  const [editando, setEditando] = useState<MensagemGeral | null>(null);
  const [encaminhando, setEncaminhando] = useState<MensagemGeral | null>(null);
  const [anexarAberto, setAnexarAberto] = useState(false);
  const [silenciarAberto, setSilenciarAberto] = useState(false);
  const [enqueteAberta, setEnqueteAberta] = useState(false);
  // Cartões, favoritas, "só para mim", mídia da conversa (03/12/2026).
  const [oracaoAberta, setOracaoAberta] = useState(false);
  const [eventoAberto, setEventoAberto] = useState(false);
  const [contatoAberto, setContatoAberto] = useState(false);
  const [cameraAberta, setCameraAberta] = useState(false);
  // Mensagem agendada (18/12/2026): segurar o botão de enviar.
  const [agendarAberto, setAgendarAberto] = useState(false);
  const [agendadasAberto, setAgendadasAberto] = useState(false);
  const [nAgendadas, setNAgendadas] = useState(0);
  // Localização (1.8.0): escolher, mapa do chat e "você está compartilhando".
  const temLocalizacao = localizacaoDisponivel();
  const [localAberto, setLocalAberto] = useState(false);
  const [mapaAberto, setMapaAberto] = useState<{ ponto?: { lat: number; lng: number; nome: string } | null } | null>(null);
  const [meuAoVivo, setMeuAoVivo] = useState<string | null>(null); // até quando
  const [midiaAberta, setMidiaAberta] = useState(false);
  const [favoritasAberta, setFavoritasAberta] = useState(false);
  const [maisAberto, setMaisAberto] = useState(false);
  const [estrelas, setEstrelas] = useState<Set<string>>(new Set());
  const [ocultas, setOcultas] = useState<Set<string>>(new Set());
  const [leitura, setLeitura] = useState<{ livro: Livro; cap: number; versos: number[]; versao?: string } | null>(null);
  const [participantes, setParticipantes] = useState<Participante[]>([]);
  const mencionados = useRef(new Map<string, string>());
  const [lidoAte, setLidoAte] = useState<string | null>(null);
  const [nomeDoPerfil, setNomeDoPerfil] = useState('');
  useEffect(() => {
    if (autorNome || !userId) return;
    supabase.from('profiles').select('full_name').eq('id', userId).maybeSingle()
      .then(({ data }) => setNomeDoPerfil(((data as { full_name?: string } | null)?.full_name ?? '').trim()));
  }, [autorNome, userId]);
  const meuNome = autorNome || nomeDoPerfil;
  const { digitando, avisarDigitando, pararDeDigitar } = useDigitando(chave, userId, meuNome, visible);
  const outroOnline = useEstaOnline(fonte.tipo === 'privada' && !fonte.grupoConversa ? fonte.outro : null);
  const comTiques = fonte.tipo === 'privada';

  const euSilenciado = silenciados.has(userId);
  // Moderação (17/10/2026, diretriz 1.2 da Apple): Denunciar e Bloquear
  // voltaram ao menu, Regras da comunidade antes de entrar, filtro de
  // palavras no envio. Silenciar = suspender de TODOS os chats.
  const mod = useModeracaoChat(userId, visible);
  // Reações (18/10/2026): as 6 do menu são as mais usadas pela pessoa, e o
  // "+" abre todos os emojis.
  const { favoritos, registrarUso } = useEmojisFavoritos(userId);
  const [emojiPara, setEmojiPara] = useState<MensagemGeral | null>(null);
  const abrirTodosEmojis = (m: MensagemGeral) => {
    setMenuDe(null);
    // Espera o menu fechar: dois Modals trocando juntos travam no iPhone.
    setTimeout(() => setEmojiPara(m), 350);
  };
  // Arquivo recebido pelo menu Compartilhar, esperando o toque em Enviar.
  const [pendente, setPendente] = useState<Compartilhado['arquivo'] | null>(null);
  const mostrarMic = podeGravar && !pendente && (gravando || !texto.trim());
  // (com edição em andamento o botão é o ✓ — ver `editando` mais abaixo)
  // Negrito (18/10/2026): selecionar um trecho mostra o botão "B Negrito".
  const [selecao, setSelecao] = useState({ start: 0, end: 0 });
  const temSelecao = selecao.end !== selecao.start;
  const aplicarNegrito = () => {
    const r = alternarNegrito(texto, selecao);
    setTexto(r.texto);
    setSelecao({ start: r.cursor, end: r.cursor });
  };

  // Compartilhar › Peniel com este chat JÁ aberto: entra direto aqui, sem a
  // folha "Enviar para" (que não aparece por cima do chat). 18/10/2026.
  useEffect(() => {
    if (!visible) return;
    return registrarChatAberto({
      destino: fonte.destino,
      receber: c => {
        if (c.texto) setTexto(tx => (tx.trim() ? `${tx} ${c.texto}` : c.texto!));
        if (c.arquivo) setPendente(c.arquivo);
      },
    });
  }, [visible, fonte.destino]);

  // Colar imagem copiada (WhatsApp etc.) — 12/11/2026. Confere ao abrir o
  // chat, ao voltar para o app e ao tocar no campo de digitar.
  const [podeColar, setPodeColar] = useState(false);
  const conferirColar = useCallback(() => {
    if (!colarDisponivel) return;
    temImagemParaColar().then(setPodeColar);
  }, []);
  useEffect(() => {
    if (!visible || !colarDisponivel) return;
    conferirColar();
    const sub = AppState.addEventListener('change', e => { if (e === 'active') conferirColar(); });
    return () => sub.remove();
  }, [visible, conferirColar]);
  const colar = async () => {
    const a = await colarImagem();
    setPodeColar(false);
    if (a) setPendente(a);
    else Alert.alert(t('chatGeral.colarErro'));
  };

  useEffect(() => {
    if (!visible || !compartilhado) return;
    if (compartilhado.texto) setTexto(tx => (tx.trim() ? `${tx} ${compartilhado.texto}` : compartilhado.texto!));
    setPendente(compartilhado.arquivo ?? null);
    onCompartilhadoUsado?.();
  }, [visible, compartilhado]);

  // Safe area à mão dentro do <Modal> (ver GrupoChatModal: o SafeAreaView
  // mede a view nativa do modal e volta 0 no iOS).
  const insets = useSafeAreaInsets();
  // Android com edge-to-edge (app.json `edgeToEdgeEnabled`): o <Modal> também
  // desenha por baixo da barra de status e da barra de navegação do sistema.
  // Com respiro fixo, a barra de digitar/gravar ficava escondida atrás dos
  // botões do Android (11/10/2026). Agora os dois sistemas usam o inset real.
  const padTop = Platform.OS === 'ios' ? Math.max(insets.top, 20) : Math.max(insets.top, 12);
  const [tecladoAberto, setTecladoAberto] = useState(false);
  useEffect(() => {
    const mostrar = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const esconder = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const s1 = Keyboard.addListener(mostrar, () => setTecladoAberto(true));
    const s2 = Keyboard.addListener(esconder, () => setTecladoAberto(false));
    return () => { s1.remove(); s2.remove(); };
  }, []);
  const padBottom = tecladoAberto ? 0 : Math.max(insets.bottom, 10);
  // Android edge-to-edge: ver lib/folgaDoTeclado.ts (17/10/2026).
  const areaRef = useRef<View>(null);
  const folgaTeclado = useFolgaDoTeclado(areaRef, visible);

  // ── Carregar ──────────────────────────────────────────────────────────────
  /** Consulta das mensagens DESTE chat (a RLS já esconde o que não é meu). */
  const consultaDoChat = useCallback(() => {
    let q = supabase.from(fonte.tabela).select('*');
    if (fonte.grupo) q = q.eq('grupo', fonte.grupo);
    if (fonte.conversa) q = q.eq('conversa_id', fonte.conversa);
    return q;
  }, [fonte]);

  /** Reações só das mensagens pedidas, em lotes (a lista de ids vai na URL). */
  const reacoesDe = useCallback(async (ids: string[]): Promise<Reacao[]> => {
    const lotes: string[][] = [];
    for (let i = 0; i < ids.length; i += 100) lotes.push(ids.slice(i, i + 100));
    const rs = await Promise.all(lotes.map(l =>
      supabase.from(fonte.tabelaReacoes).select('mensagem_id, user_id, emoji').in('mensagem_id', l)));
    return rs.flatMap(r => (r.data ?? []) as Reacao[]);
  }, [fonte]);

  /** Busca mais `limite` mensagens antes da mais antiga da tela. Devolve
   *  quantas entraram, ou null se não deu (sem rede ou já em andamento). */
  const carregarAntigas = useCallback(async (limite = PAGINA_ANTIGAS): Promise<number | null> => {
    const maisAntiga = mensagensRef.current[0];
    if (!maisAntiga || antigasRef.current) return null;
    antigasRef.current = true;
    setBuscandoAntigas(true);
    try {
      // `lte` + tirar repetidas: duas mensagens na mesma hora não se perdem.
      const { data, error } = await consultaDoChat()
        .lte('created_at', maisAntiga.created_at)
        .order('created_at', { ascending: false }).limit(limite);
      if (error) return null;
      const linhasNovas = (data ?? []) as any[];
      const jaTenho = new Set(mensagensRef.current.map(m => m.id));
      const novas = linhasNovas.map(r => deLinha(fonte, r)).filter(m => !jaTenho.has(m.id)).reverse();
      const reac = await reacoesDe(novas.map(m => m.id));
      setTemMais(linhasNovas.length === limite && novas.length > 0);
      // O chat pode ter recarregado enquanto isto buscava.
      if (mensagensRef.current[0]?.id !== maisAntiga.id) return null;
      mensagensRef.current = [...novas, ...mensagensRef.current];
      setMensagens(mensagensRef.current);
      setReacoes(prev => [...reac, ...prev]);
      return novas.length;
    } finally {
      antigasRef.current = false;
      setBuscandoAntigas(false);
    }
  }, [consultaDoChat, fonte, reacoesDe]);

  const carregar = useCallback(async () => {
    setLoading(true);
    const [msgs, sil] = await Promise.all([
      // DESC + reverse: `limit` corta pelo começo da ordenação.
      consultaDoChat().order('created_at', { ascending: false }).limit(PAGINA_INICIAL),
      supabase.from('chat_geral_silenciados').select('user_id'),
    ]);
    const lista = ((msgs.data ?? []) as any[]).map(r => deLinha(fonte, r)).reverse();
    const reac = await reacoesDe(lista.map(m => m.id));
    setTemMais(lista.length === PAGINA_INICIAL);
    setMensagens(lista);
    setReacoes(reac);
    setSilenciados(new Set(((sil.data ?? []) as { user_id: string }[]).map(r => r.user_id)));
    if (ehAdmin) {
      let qDen = supabase.from('chat_denuncias').select('mensagem_id').eq('chat', fonte.tipo).eq('status', 'aberta');
      if (fonte.grupo) qDen = qDen.eq('grupo', fonte.grupo);
      const { data } = await qDen;
      const cont: Record<string, number> = {};
      for (const d of (data ?? []) as { mensagem_id: string }[]) cont[d.mensagem_id] = (cont[d.mensagem_id] ?? 0) + 1;
      setDenuncias(cont);
    }
    // As fotos da conversa pedem as URLs de uma vez, não uma por bolha.
    const fotos = lista.filter(m => m.tipo === 'imagem' && m.midia_path).map(m => m.midia_path as string);
    await preCarregarUrls(fotos.slice(-60), fonte.bucket).catch(() => {});
    setLoading(false);
    marcarLido(fonte);
    // Fixada, quem modera, silêncio e o "lido" dos tiques (01/12/2026).
    const k = chaveDaFonte(fonte);
    lerFixada(k).then(setFixada);
    possoModerar(k).then(setModeraChat);
    estaSilenciado(k, userId).then(setMudo);
    if (fonte.conversa) leituraDosOutros(fonte.conversa).then(setLidoAte);
    idsFavoritos(k).then(setEstrelas);
    idsOcultos().then(setOcultas);
  }, [ehAdmin, fonte, userId, consultaDoChat, reacoesDe]);

  // Tiques ✓✓: confere de tempos em tempos se o outro (ou todos) já leram.
  useEffect(() => {
    if (!visible || !fonte.conversa) return;
    const id = setInterval(() => { leituraDosOutros(fonte.conversa!).then(setLidoAte); }, 8000);
    return () => clearInterval(id);
  }, [visible, fonte.conversa]);

  // Lista do "@" (quem enxerga este chat).
  useEffect(() => {
    if (!visible) return;
    participantesDoChat(chave).then(setParticipantes);
  }, [visible, chave]);

  useEffect(() => {
    if (!visible) return;
    carregar();

    const filtro = fonte.grupo ? { filter: `grupo=eq.${fonte.grupo}` }
      : fonte.conversa ? { filter: `conversa_id=eq.${fonte.conversa}` } : {};
    const canal = supabase
      .channel(`chat_${chaveDaFonte(fonte)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: fonte.tabela, ...filtro }, (payload) => {
        const nova = deLinha(fonte, payload.new);
        setMensagens(prev => (prev.some(m => m.id === nova.id) ? prev : [...prev, nova]));
        marcarLido(fonte);
      })
      // DELETE não aceita filtro no Supabase Realtime: com filtro, apagar num
      // grupo não chegava às outras telas. O id é único, então basta ele.
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: fonte.tabela }, (payload) => {
        const id = (payload.old as { id: string }).id;
        setMensagens(prev => prev.filter(m => m.id !== id));
        setReacoes(prev => prev.filter(r => r.mensagem_id !== id));
      })
      // Mensagem editada (01/12/2026).
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: fonte.tabela, ...filtro }, (payload) => {
        const nova = deLinha(fonte, payload.new);
        setMensagens(prev => prev.map(m => (m.id === nova.id ? nova : m)));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_fixadas', filter: `chave=eq.${chaveDaFonte(fonte)}` }, (payload) => {
        if (payload.eventType === 'DELETE') setFixada(null);
        else setFixada(payload.new as Fixada);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: fonte.tabelaReacoes }, (payload) => {
        if (payload.eventType === 'DELETE') {
          const old = payload.old as Partial<Reacao>;
          setReacoes(prev => prev.filter(r => !(r.mensagem_id === old.mensagem_id && r.user_id === old.user_id)));
        } else {
          const n = payload.new as Reacao;
          const r = { mensagem_id: n.mensagem_id, user_id: n.user_id, emoji: n.emoji };
          setReacoes(prev => [...prev.filter(x => !(x.mensagem_id === r.mensagem_id && x.user_id === r.user_id)), r]);
        }
      })
      .subscribe();

    return () => { supabase.removeChannel(canal); };
  }, [visible, carregar, fonte]);

  // Chat fechado por qualquer caminho: o áudio que estava tocando para.
  useEffect(() => { if (!visible) pararAudioDoChat(); }, [visible]);
  useEffect(() => () => pararAudioDoChat(), []);

  const fechar = () => {
    setBuscando(false);
    setTermo('');
    setEditando(null);
    setAudioAtivo(null);
    setPendente(null);
    setRespondendo(null);
    setMenuDe(null);
    marcarLido(fonte).finally(onClose);
  };

  // Busca no histórico todo, não só no que está na tela.
  useEffect(() => {
    const q = buscando ? termo.trim() : '';
    if (q.length < 2) { setAchadas([]); setProcurando(false); return; }
    let vivo = true;
    setProcurando(true);
    const id = setTimeout(async () => {
      const padrao = `%${q.replace(/[\\%_]/g, c => '\\' + c)}%`;
      const colunas = ['texto', 'midia_nome', 'autor_nome'];
      const rs = await Promise.all(colunas.map(c =>
        consultaDoChat().ilike(c, padrao).order('created_at', { ascending: false }).limit(100)));
      if (!vivo) return;
      const mapa = new Map<string, MensagemGeral>();
      for (const r of rs) for (const l of (r.data ?? []) as any[]) mapa.set(l.id, deLinha(fonte, l));
      setAchadas([...mapa.values()]);
      setProcurando(false);
    }, 350);
    return () => { vivo = false; clearTimeout(id); };
  }, [buscando, termo, consultaDoChat, fonte]);

  // ── Linhas da lista (invertida: a mais nova fica embaixo) ─────────────────
  const linhas = useMemo<Linha[]>(() => {
    const asc: Linha[] = [];
    let diaAnterior = '';
    const q = buscando ? termo.trim().toLowerCase() : '';
    let base = mensagens;
    if (q && achadas.length) {
      const naTela = new Set(mensagens.map(m => m.id));
      base = [...achadas.filter(m => !naTela.has(m.id)), ...mensagens]
        .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    }
    for (const m of base) {
      if (mod.bloqueados.has(m.autor_id)) continue;
      if (ocultas.has(m.id)) continue;
      if (q && !(`${m.texto ?? ''} ${m.midia_nome ?? ''} ${m.autor_nome}`.toLowerCase().includes(q))) continue;
      const dia = chaveDoDia(m.created_at);
      if (dia !== diaAnterior) {
        asc.push({ tipo: 'dia', id: 'dia-' + dia, rotulo: rotuloDoDia(m.created_at, t('chatGeral.hoje'), t('chatGeral.ontem')) });
        diaAnterior = dia;
      }
      asc.push({ tipo: 'msg', id: m.id, msg: m });
    }
    return asc.reverse();
  }, [mensagens, achadas, t, mod.bloqueados, buscando, termo, ocultas]);

  const porId = useMemo(() => {
    const mapa = new Map<string, MensagemGeral>();
    for (const m of mensagens) mapa.set(m.id, m);
    return mapa;
  }, [mensagens]);

  const reacoesPorMsg = useMemo(() => {
    const mapa = new Map<string, { emoji: string; n: number; minha: boolean }[]>();
    for (const r of reacoes) {
      const lista = mapa.get(r.mensagem_id) ?? [];
      const item = lista.find(x => x.emoji === r.emoji);
      if (item) { item.n++; item.minha = item.minha || r.user_id === userId; }
      else lista.push({ emoji: r.emoji, n: 1, minha: r.user_id === userId });
      mapa.set(r.mensagem_id, lista);
    }
    return mapa;
  }, [reacoes, userId]);

  // ── Enviar ────────────────────────────────────────────────────────────────
  const inserir = async (linha: Partial<MensagemGeral>) => {
    const { data, error } = await supabase
      .from(fonte.tabela)
      .insert(paraLinha(fonte, { ...linha, resposta_a: respondendo?.id ?? null }, userId, autorNome))
      .select('*')
      .single();
    if (error) {
      // Conversa privada: horário (menor), bloqueio, não aceita... (lib/conversas.ts)
      const traduzido = erroDaConversa(t, error.message);
      throw traduzido ? new Error(traduzido) : error;
    }
    const nova = deLinha(fonte, data);
    setMensagens(prev => (prev.some(m => m.id === nova.id) ? prev : [...prev, nova]));
    setRespondendo(null);
  };

  const enviarTexto = async () => {
    const tx = texto.trim();
    if (!tx || enviando) return;
    if (barrarSeOfensivo(tx, t)) return;
    setEnviando(true);
    pararDeDigitar();
    try {
      if (editando) {
        const r = await editarMensagem(chave, editando.id, tx);
        if (r !== 'ok') {
          Alert.alert(t('chatGeral.editar'), r === 'prazo' ? t('chatGeral.editarPrazo') : t('chatGeral.erroEnviarTexto'));
          return;
        }
        setMensagens(prev => prev.map(m => (m.id === editando.id ? { ...m, texto: tx, editada_em: new Date().toISOString() } : m)));
        setEditando(null);
        setTexto('');
        return;
      }
      const mencoes = mencoesNoTexto(tx, mencionados.current);
      await inserir({ tipo: 'texto', texto: tx, mencoes: mencoes.length ? mencoes : null });
      mencionados.current.clear();
      setTexto('');
    } catch (e: any) {
      Alert.alert(t('chatGeral.erroEnviar'), e?.message ?? t('chatGeral.erroEnviarTexto'));
    } finally {
      setEnviando(false);
    }
  };

  const contarAgendadas = useCallback(() => { minhasAgendadas(chave).then(l => setNAgendadas(l.length)).catch(() => {}); }, [chave]);
  useEffect(() => { if (visible) contarAgendadas(); }, [visible, contarAgendadas]);
  const agendarTexto = async (quando: Date): Promise<boolean> => {
    const tx = texto.trim();
    if (!tx || barrarSeOfensivo(tx, t)) return false;
    const mencoes = mencoesNoTexto(tx, mencionados.current);
    const linha = paraLinha(fonte, { tipo: 'texto', texto: tx, mencoes: mencoes.length ? mencoes : null }, userId, autorNome);
    const erro = await agendarMensagem(chave, fonte.tabela, linha, tx, quando);
    if (erro) { Alert.alert(t('agendar.titulo'), t('agendar.erro')); return false; }
    mencionados.current.clear();
    setTexto('');
    contarAgendadas();
    Alert.alert(t('agendar.titulo'), t('agendar.ok', { quando: quandoTexto(quando.toISOString()) }));
    return true;
  };

  const enviarImagem = async (asset: MidiaLocal): Promise<boolean> => {
    setEnviando(true);
    let caminho: string | null = null;
    try {
      // HEIC do iPhone vira JPEG (o Android não mostra HEIC).
      const img = await prepararImagem(asset.uri, asset.mimeType);
      const { ext, contentType } = formatoDaImagem(img.mimeType, img.uri);
      caminho = await enviarArquivo(img.uri, userId, ext, contentType, false, destinoUpload);
      // O que estiver escrito no campo vai junto, como legenda.
      const legenda = texto.trim();
      await inserir({
        tipo: 'imagem', texto: legenda, midia_path: caminho,
        midia_largura: img.width ?? asset.width ?? null, midia_altura: img.height ?? asset.height ?? null,
      });
      if (legenda) setTexto('');
      return true;
    } catch (e: any) {
      if (caminho) apagarMidia(caminho, fonte.bucket);
      Alert.alert(t('chatGeral.erroEnviar'), e?.message ?? t('chatGeral.erroEnviarTexto'));
      return false;
    } finally {
      setEnviando(false);
    }
  };

  // Meme escolhido: vai como uma foto comum (mesma moderação de sempre).
  const enviarMeme = async (m: Meme) => {
    setMemesAberto(false);
    setEnviando(true);
    const a = await memeParaEnviar(m);
    setEnviando(false);
    if (!a) { Alert.alert(t('chatGeral.erroEnviar'), t('chatGeral.erroEnviarTexto')); return; }
    // GIF em vídeo (do WhatsApp): vai como vídeo marcado de GIF, que toca
    // mudo e em repetição na conversa.
    if (a.video) { await enviarVideo({ uri: a.uri, mimeType: a.mimeType, width: a.width, height: a.height }, true); return; }
    await enviarImagem(a);
  };
  const enviarGif = async (g: Gif) => {
    setMemesAberto(false);
    setEnviando(true);
    const a = await gifParaEnviar(g);
    setEnviando(false);
    if (!a) { Alert.alert(t('chatGeral.erroEnviar'), t('chatGeral.erroEnviarTexto')); return; }
    await enviarImagem(a);
  };
  const salvarComoMeme = async (msg: MensagemGeral) => {
    setMenuDe(null);
    if (!msg.midia_path) return;
    try {
      const url = await urlDaMidia(msg.midia_path, fonte.bucket);
      const r = await salvarMemeDeUrl(url, userId);
      Alert.alert(t('memes.titulo'), r === 'ok' ? t('memes.salvo') : r === 'limite' ? t('memes.limite') : r === 'grande' ? t('memes.grande') : r);
    } catch (e: any) {
      Alert.alert(t('memes.titulo'), e?.message ?? t('chatGeral.erroEnviarTexto'));
    }
  };

  const erroDeEnvio = (e: any) =>
    Alert.alert(t('chatGeral.erroEnviar'), e?.message ?? t('chatGeral.erroEnviarTexto'));

  // Vídeo: até 10 minutos e 500 MB no original. O app compacta no celular (720p)
  // antes de subir e mostra o andamento (lib/videoDoChat.ts, 01/01/2027).
  // comoGif (18/12/2026): GIF em vídeo dos Meus — o nome termina em .gif.mp4
  // e a conversa o mostra mudo e em repetição (GifDaMensagem).
  const enviarVideo = async (asset: MidiaLocal, comoGif = false): Promise<boolean> => {
    setEnviando(true);
    let caminho: string | null = null;
    try {
      let duracao = Math.max(1, Math.round(asset.duration ?? 0));
      if (comoGif) {
        const ehMov = /\.mov$/i.test(asset.uri.split('?')[0]) || (asset.mimeType ?? '').includes('quicktime');
        caminho = await enviarArquivo(asset.uri, userId, ehMov ? 'gif.mov' : 'gif.mp4', ehMov ? 'video/quicktime' : 'video/mp4', false, destinoUpload);
      } else {
        const v = await enviarVideoDoChat({
          t, uri: asset.uri, mime: asset.mimeType, tamanho: asset.fileSize, duracaoMs: asset.duration,
          autorId: userId, destino: destinoUpload, onProgresso: setProgVideo,
        });
        caminho = v.caminho;
        duracao = v.duracaoMs;
      }
      const legenda = comoGif ? '' : texto.trim();
      await inserir({
        tipo: 'video', texto: legenda, midia_path: caminho,
        midia_largura: asset.width || null, midia_altura: asset.height || null,
        duracao_ms: duracao,
      });
      if (legenda) setTexto('');
      return true;
    } catch (e: any) {
      if (caminho) apagarMidia(caminho, fonte.bucket);
      erroDeEnvio(e);
      return false;
    } finally {
      setProgVideo(null);
      setEnviando(false);
    }
  };

  // Anexo: áudio baixado (mp3 do Presenter Diário etc.), PDF, Word, Excel...
  const enviarDocumento = async (arq: ArquivoEscolhido, apagarLocal: boolean): Promise<boolean> => {
    const formato = formatoDoArquivo(arq.nome, arq.mime);
    if (!formato) {
      Alert.alert(t('chatGeral.formatoNaoAceitoTitulo'), t('chatGeral.formatoNaoAceito'));
      return false;
    }
    const tamanho = arq.tamanho ?? (await tamanhoLocal(arq.uri));
    if (!tamanho) { erroDeEnvio(null); return false; }
    if (tamanho > ARQUIVO_MAX_MB * 1024 * 1024) {
      Alert.alert(t('chatGeral.arquivoGrandeTitulo'), t('chatGeral.arquivoGrande', { mb: ARQUIVO_MAX_MB }));
      return false;
    }
    setEnviando(true);
    let caminho: string | null = null;
    try {
      // Áudio: mede antes de subir (o arquivo local pode ser apagado no envio).
      const duracao = formato.contentType.startsWith('audio/') ? await duracaoDoAudio(arq.uri) : null;
      caminho = await enviarArquivo(arq.uri, userId, formato.ext, formato.contentType, apagarLocal, destinoUpload);
      const legenda = texto.trim();
      await inserir({
        tipo: 'arquivo', texto: legenda, midia_path: caminho,
        midia_nome: arq.nome.slice(0, 200), midia_tamanho: tamanho, midia_mime: formato.contentType,
        duracao_ms: duracao,
      });
      if (legenda) setTexto('');
      return true;
    } catch (e: any) {
      if (caminho) apagarMidia(caminho, fonte.bucket);
      erroDeEnvio(e);
      return false;
    } finally {
      setEnviando(false);
    }
  };

  const anexarArquivo = async () => {
    let arq;
    try {
      arq = await escolherArquivo();
    } catch (e: any) {
      erroDeEnvio(e);
      return;
    }
    if (!arq) return;
    // Vídeo escolhido em "Arquivo" vai como vídeo (antes era recusado).
    if (ehArquivoDeVideo(arq.nome, arq.mime)) enviarVideo({ uri: arq.uri, mimeType: arq.mime, fileSize: arq.tamanho });
    else enviarDocumento(arq, true);
  };

  // Envia o que chegou pelo menu Compartilhar (o texto do campo vai de legenda).
  const enviarPendente = async () => {
    const a = pendente;
    if (!a || enviando) return;
    if (barrarSeOfensivo(texto, t)) return;
    const mime = (a.mime ?? '').toLowerCase();
    const midia: MidiaLocal = {
      uri: a.uri, mimeType: a.mime, width: a.largura, height: a.altura,
      duration: a.duracaoMs, fileSize: a.tamanho,
    };
    const ok = /^image\/(jpeg|jpg|png|gif|webp|heic|heif)$/.test(mime)
      ? await enviarImagem(midia)
      : mime.startsWith('video/')
        ? await enviarVideo(midia)
        : await enviarDocumento({ uri: a.uri, nome: a.nome, tamanho: a.tamanho, mime: a.mime }, false);
    if (ok) setPendente(null);
  };

  const escolherDaGaleria = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      quality: 0.7,
      // iPhone: 720p pelo próprio sistema, que também acerta as cores do HDR
      // (era MediumQuality, ~480p).
      videoExportPreset: ImagePicker.VideoExportPreset.H264_1280x720,
      videoMaxDuration: VIDEO_MAX_SEGUNDOS,
    });
    const a = !r.canceled ? r.assets?.[0] : undefined;
    if (!a) return;
    if (a.type === 'video') enviarVideo(a); else enviarImagem(a);
  };

  // Câmera do celular: foto ou vídeo (pedido do Marcos, 11/11/2026 — "como
  // o WhatsApp"). O vídeo usa a câmera do sistema, com o mesmo limite de
  // duração da galeria; a câmera dentro do chat (toque = foto, segurar =
  // vídeo) vem depois que o build 1.5.3 estiver nas lojas.
  const usarCamera = async (tipo: 'foto' | 'video') => {
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted) {
      Alert.alert(t('chatGeral.permissaoCamera'), undefined, [
        { text: t('common.cancelar'), style: 'cancel' },
        { text: t('perfil.abrirAjustes'), onPress: () => { Linking.openSettings().catch(() => {}); } },
      ]);
      return;
    }
    const r = tipo === 'foto'
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 })
      : await ImagePicker.launchCameraAsync({
          mediaTypes: ['videos'],
          videoMaxDuration: VIDEO_MAX_SEGUNDOS,
          videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
          videoExportPreset: ImagePicker.VideoExportPreset.MediumQuality,
        });
    const a = !r.canceled ? r.assets?.[0] : undefined;
    if (!a) return;
    if (a.type === 'video') enviarVideo(a); else enviarImagem(a);
  };

  // O Alert do Android mostra no máximo 3 botões; por isso a câmera abre
  // uma segunda pergunta (Foto / Vídeo) em vez de somar opções na primeira.
  const escolherCamera = () => {
    // Estilo WhatsApp: toque = foto, segure = vídeo (18/12/2026).
    if (CameraDoChat) { setCameraAberta(true); return; }
    Alert.alert(t('chatGeral.cameraTitulo'), undefined, [
      { text: t('chatGeral.camera'), onPress: () => usarCamera('foto') },
      { text: t('chatGeral.gravarVideo'), onPress: () => usarCamera('video') },
      { text: t('common.cancelar'), style: 'cancel' },
    ]);
  };

  const anexar = () => {
    Keyboard.dismiss();
    if (barrarSeOfensivo(texto, t)) return;
    setAnexarAberto(true);
  };
  // O "+" virou uma folha com ícones (01/12/2026): o Alert do Android só
  // mostra 3 botões e agora são 4 opções.
  const opcoesAnexo: OpcaoAnexo[] = [
    { id: 'galeria', icone: 'images', cor: '#7B61FF', texto: t('chatGeral.galeria'), onPress: escolherDaGaleria },
    { id: 'camera', icone: 'camera', cor: '#E84B1A', texto: t('chatGeral.cameraTitulo'), onPress: escolherCamera },
    // Só nos binários com o seletor de arquivos (1.5.0+).
    ...(podeAnexarArquivo ? [{ id: 'arquivo', icone: 'document-text', cor: '#2B579A', texto: t('chatGeral.arquivoOpcao'), onPress: anexarArquivo }] : []),
    { id: 'enquete', icone: 'stats-chart', cor: '#1DAA61', texto: t('enquete.titulo'), onPress: () => setEnqueteAberta(true) },
    // Cartões (03/12/2026).
    { id: 'oracao', icone: 'heart', cor: '#E0A800', texto: t('cartoes.pedidoDeOracao'), onPress: () => setOracaoAberta(true) },
    { id: 'evento', icone: 'calendar', cor: '#E8590C', texto: t('cartoes.evento'), onPress: () => setEventoAberto(true) },
    { id: 'contato', icone: 'person', cor: '#0E9CE5', texto: t('cartoes.contato'), onPress: () => setContatoAberto(true) },
    ...(temLocalizacao ? [{ id: 'localizacao', icone: 'location', cor: '#00A884', texto: t('localizacao.titulo'), onPress: () => setLocalAberto(true) }] : []),
  ];

  const enviarGravacao = async (uri: string, duracaoMs: number) => {
    setEnviando(true);
    let caminho: string | null = null;
    try {
      caminho = await enviarArquivo(uri, userId, 'm4a', 'audio/mp4', true, destinoUpload);
      await inserir({ tipo: 'audio', texto: '', midia_path: caminho, duracao_ms: Math.max(1, Math.round(duracaoMs)) });
    } catch (e: any) {
      if (caminho) apagarMidia(caminho, fonte.bucket);
      Alert.alert(t('chatGeral.erroEnviar'), e?.message ?? t('chatGeral.erroEnviarTexto'));
    } finally {
      setEnviando(false);
    }
  };

  // ── Ações do menu (segurar a mensagem) ────────────────────────────────────
  const reagir = async (msg: MensagemGeral, emoji: string) => {
    setMenuDe(null);
    const minha = reacoes.find(r => r.mensagem_id === msg.id && r.user_id === userId);
    if (minha?.emoji === emoji) {
      setReacoes(prev => prev.filter(r => !(r.mensagem_id === msg.id && r.user_id === userId)));
      await supabase.from(fonte.tabelaReacoes).delete().eq('mensagem_id', msg.id).eq('user_id', userId);
    } else {
      registrarUso(emoji);
      setReacoes(prev => [...prev.filter(r => !(r.mensagem_id === msg.id && r.user_id === userId)), { mensagem_id: msg.id, user_id: userId, emoji }]);
      await supabase.from(fonte.tabelaReacoes).upsert({ mensagem_id: msg.id, user_id: userId, emoji }, { onConflict: 'mensagem_id,user_id' });
    }
  };

  const responder = (msg: MensagemGeral) => {
    setMenuDe(null);
    setRespondendo(msg);
    setTimeout(() => inputRef.current?.focus(), 250);
  };

  const apagar = (msg: MensagemGeral) => {
    setMenuDe(null);
    Alert.alert(t('chatGeral.apagarTitulo'), t('chatGeral.apagarTexto'), [
      { text: t('common.cancelar'), style: 'cancel' },
      { text: t('cartoes.apagarSoParaMim'), onPress: () => apagarSoParaMim(msg) },
      {
        text: t('cartoes.apagarParaTodos'), style: 'destructive', onPress: async () => {
          const ok = await apagarLinha(fonte.tabela, msg.id);
          if (!ok) return;
          setMensagens(prev => prev.filter(m => m.id !== msg.id));
          if (msg.midia_path) apagarMidia(msg.midia_path, fonte.bucket);
        },
      },
    ]);
  };

  const denunciar = (msg: MensagemGeral) => {
    setMenuDe(null);
    // Espera o menu fechar: Alert junto com o fechamento do Modal some no iPhone.
    setTimeout(() => denunciarMensagem(fonte.tipo, msg.id, t), 350);
  };

  // Mensagem privada para o autor (11/11/2026): fecha este chat e abre a
  // conversa na tela Conversas, que cuida das regras (data de nascimento,
  // bloqueio, "não aceita").
  // NUNCA useNavigation aqui: este chat também é montado pelo
  // RecebeCompartilhamento, que fica FORA do NavigationContainer (App.tsx), e
  // useNavigation lança erro ali — o app fechava ao abrir (11/11/2026). O
  // contexto devolve undefined fora da navegação; aí a opção não aparece.
  const navigation = useContext(NavigationContext) as any;
  const mensagemPrivada = (msg: MensagemGeral) => {
    setMenuDe(null);
    setTimeout(() => {
      fechar();
      navigation.navigate('Conversas', { abrirCom: msg.autor_id, nome: msg.autor_nome, em: Date.now() });
    }, 350);
  };

  const bloquear = (msg: MensagemGeral) => {
    setMenuDe(null);
    setTimeout(() => mod.bloquear(msg.autor_id, msg.autor_nome, t), 350);
  };

  const alternarSilencio = (msg: MensagemGeral) => {
    setMenuDe(null);
    const nome = msg.autor_nome;
    if (silenciados.has(msg.autor_id)) {
      supabase.from('chat_geral_silenciados').delete().eq('user_id', msg.autor_id).then(({ error }) => {
        if (error) { Alert.alert(t('common.erro'), error.message); return; }
        setSilenciados(prev => { const n = new Set(prev); n.delete(msg.autor_id); return n; });
      });
      return;
    }
    Alert.alert(t('moderacao.suspenderTitulo'), t('moderacao.suspenderTexto', { nome }), [
      { text: t('common.cancelar'), style: 'cancel' },
      {
        text: t('moderacao.suspender'), style: 'destructive', onPress: async () => {
          const { error } = await supabase.from('chat_geral_silenciados').insert({ user_id: msg.autor_id });
          if (error) { Alert.alert(t('common.erro'), error.message); return; }
          setSilenciados(prev => new Set(prev).add(msg.autor_id));
        },
      },
    ]);
  };

  // ── Recursos do WhatsApp: ações (01/12/2026) ──────────────────────────────
  const copiar = async (msg: MensagemGeral) => {
    setMenuDe(null);
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const Clip = require('expo-clipboard') as typeof import('expo-clipboard');
      await Clip.setStringAsync(semFormatacao(msg.texto ?? ''));
    } catch { /* binário sem o módulo */ }
  };

  const comecarEdicao = (msg: MensagemGeral) => {
    setMenuDe(null);
    setRespondendo(null);
    setEditando(msg);
    setTexto(msg.texto ?? '');
    setTimeout(() => inputRef.current?.focus(), 300);
  };

  const alternarFixar = async (msg: MensagemGeral) => {
    setMenuDe(null);
    const desafixar = fixada?.mensagem_id === msg.id;
    const r = await fixarMensagem(chave, desafixar ? null : msg.id);
    if (r !== 'ok') { Alert.alert(t('chatGeral.fixar'), t('chatGeral.erroEnviarTexto')); return; }
    setFixada(desafixar ? null : { chave, mensagem_id: msg.id, autor_nome: msg.autor_nome, resumo: resumo(msg) });
  };

  const irParaMensagem = async (id: string) => {
    if (!mensagensRef.current.some(m => m.id === id)) {
      // Está mais para trás no histórico: carrega até chegar nela.
      const { data } = await consultaDoChat().eq('id', id).maybeSingle();
      let achou = false;
      for (let i = 0; data && i < 20 && !achou; i++) {
        const n = await carregarAntigas(500);
        achou = mensagensRef.current.some(m => m.id === id);
        if (!n) break;
      }
      if (!achou) { Alert.alert(t('chatGeral.fixada'), t('chatGeral.mensagemAntiga')); return; }
    }
    setIrPara(id);
  };
  // Só rola depois que a linha existe na lista (a busca já fechou, a página
  // antiga já entrou).
  useEffect(() => {
    if (!irPara || buscando) return;
    const i = linhas.findIndex(l => l.id === irPara);
    if (i < 0) return;
    setIrPara(null);
    setTimeout(() => listaRef.current?.scrollToIndex({ index: i, animated: true, viewPosition: 0.5 }), 60);
  }, [irPara, buscando, linhas]);

  const abrirEncaminhar = (msg: MensagemGeral) => {
    setMenuDe(null);
    setTimeout(() => setEncaminhando(msg), 350);
  };

  const enviarEnquete = async (pergunta: string, opcoes: string[], multipla: boolean): Promise<boolean> => {
    if (barrarSeOfensivo(`${pergunta} ${opcoes.join(' ')}`, t)) return false;
    try {
      const id = await criarEnquete(chave, pergunta, opcoes, multipla);
      await inserir({ tipo: 'texto', texto: `📊 ${pergunta}`, enquete_id: id });
      return true;
    } catch (e: any) {
      const traduzido = erroDaConversa(t, e?.message);
      Alert.alert(t('enquete.criar'), traduzido ?? e?.message ?? t('chatGeral.erroEnviarTexto'));
      return false;
    }
  };

  // ── Cartões (03/12/2026) ──────────────────────────────────────────────────
  const enviarCartao = async (tipo: TipoCartao, dados: any, textoChecado: string): Promise<boolean> => {
    if (barrarSeOfensivo(textoChecado, t)) return false;
    try {
      const id = await criarCartao(chave, tipo, dados);
      await inserir({ tipo: 'texto', texto: textoDoCartao(tipo, dados).slice(0, TEXTO_CHAT_MAX), cartao_id: id });
      return true;
    } catch (e: any) {
      const traduzido = erroDaConversa(t, e?.message);
      Alert.alert(t('chatGeral.erroEnviar'), traduzido ?? e?.message ?? t('chatGeral.erroEnviarTexto'));
      return false;
    }
  };
  const enviarOracao = (pedido: string) => enviarCartao('oracao', { pedido }, pedido);
  // Localização: ponto fixo vira cartão; ao vivo cria o cartão e liga o GPS.
  const enviarLocalizacao = async (e: EscolhaLocalizacao): Promise<boolean> => {
    if (e.tipo === 'fixa') return enviarCartao('localizacao', { lat: e.lat, lng: e.lng, endereco: e.endereco }, '');
    try {
      const ate = new Date(Date.now() + e.minutos * 60 * 1000).toISOString();
      const id = await criarCartao(chave, 'localizacao', { lat: e.lat, lng: e.lng, ao_vivo: true, ate });
      await inserir({ tipo: 'texto', texto: textoDoCartao('localizacao', { ao_vivo: true }), cartao_id: id });
      await comecarAoVivo(chave, e.minutos, id, { lat: e.lat, lng: e.lng, precisao: e.precisao },
        { titulo: t('localizacao.notifTitulo'), corpo: t('localizacao.notifCorpo', { chat: fonte.titulo }) });
      setMeuAoVivo(ate);
      return true;
    } catch (err: any) {
      Alert.alert(t('chatGeral.erroEnviar'), erroDaConversa(t, err?.message) ?? err?.message ?? t('chatGeral.erroEnviarTexto'));
      return false;
    }
  };
  useEffect(() => {
    if (!visible || !temLocalizacao) return;
    estouCompartilhando(chave).then(a => setMeuAoVivo(a?.ate ?? null));
  }, [visible, chave, temLocalizacao]);
  const pararMeuAoVivo = () => Alert.alert(t('localizacao.pararTitulo'), undefined, [
    { text: t('common.cancelar'), style: 'cancel' },
    { text: t('localizacao.parar'), style: 'destructive', onPress: async () => { await pararAoVivo(chave); setMeuAoVivo(null); } },
  ]);
  // Evento com imagem (10/12/2026). No chat de um grupo, o líder pode criar
  // o evento já na aba do grupo + Agenda da igreja; o cartão vem junto.
  const enviarEvento = async (d: DadosEvento, extra?: ExtraEvento): Promise<boolean> => {
    if (barrarSeOfensivo(`${d.titulo} ${d.local ?? ''}`, t)) return false;
    let dados: DadosEvento = d;
    if (extra?.imagemLocal) {
      try {
        dados = { ...d, imagem: await enviarImagemDoEvento(extra.imagemLocal, userId) };
      } catch (e: any) {
        Alert.alert(t('chatGeral.erroEnviar'), t('cartoes.erroImagem'));
        return false;
      }
    }
    if (extra?.naAgenda && fonte.tipo === 'grupo' && fonte.grupo) {
      try {
        await criarEventoDoGrupoPeloChat(fonte.grupo, dados, fonte.cor);
        return true;
      } catch (e: any) {
        const traduzido = erroDaConversa(t, e?.message);
        Alert.alert(t('chatGeral.erroEnviar'), traduzido ?? e?.message ?? t('chatGeral.erroEnviarTexto'));
        return false;
      }
    }
    return enviarCartao('evento', dados, '');
  };
  const enviarContato = (m: MembroParaConversa) => enviarCartao('contato', { user_id: m.user_id, nome: m.nome }, '');

  const abrirVersiculoDoCartao = (d: any) => {
    const livro = TODOS_OS_LIVROS.find(l => l.slug === d.livro);
    if (!livro) return;
    setLeitura({ livro, cap: Number(d.capitulo) || 1, versos: d.versiculos ?? (d.versiculo ? [Number(d.versiculo)] : []), versao: d.versao });
  };
  const abrirReferencia = (r: RefBiblica) => {
    const livro = TODOS_OS_LIVROS[r.livro];
    if (livro) setLeitura({ livro, cap: r.capitulo, versos: r.versos });
  };
  const irParaFora = (rota: string, params: any) => {
    if (!navigation) return;
    fechar();
    setTimeout(() => navigation.navigate(rota, params), 350);
  };

  // ── Favoritas e "só para mim" ─────────────────────────────────────────────
  const alternarEstrela = async (msg: MensagemGeral) => {
    setMenuDe(null);
    if (estrelas.has(msg.id)) {
      if (await desfavoritar(msg.id, userId)) setEstrelas(prev => { const n = new Set(prev); n.delete(msg.id); return n; });
    } else if (await favoritar(chave, msg, resumo(msg), userId)) {
      setEstrelas(prev => new Set(prev).add(msg.id));
    } else {
      Alert.alert(t('common.erro'), t('chatGeral.erroEnviarTexto'));
    }
  };
  const apagarSoParaMim = async (msg: MensagemGeral) => {
    if (await ocultarParaMim(msg.id, userId)) setOcultas(prev => new Set(prev).add(msg.id));
    else Alert.alert(t('common.erro'), t('chatGeral.erroEnviarTexto'));
  };

  const escolherSilencio = async (horas: number | null | false) => {
    const ok = await silenciar(chave, userId, horas);
    if (ok) setMudo(horas !== false);
    else Alert.alert(t('common.erro'), t('chatGeral.erroEnviarTexto'));
  };

  // "@": a palavra que está sendo digitada depois do arroba.
  const mencaoAtual = useMemo(() => buscaDeMencao(texto, selecao.end), [texto, selecao.end]);
  const sugestoes = useMemo(() => {
    if (!mencaoAtual) return [];
    const q = mencaoAtual.termo.toLowerCase();
    return participantes.filter(p => !q || p.nome.toLowerCase().includes(q)).slice(0, 6);
  }, [mencaoAtual, participantes]);
  const escolherMencao = (p: Participante) => {
    if (!mencaoAtual) return;
    const r = inserirMencao(texto, mencaoAtual.inicio, selecao.end, p.nome);
    mencionados.current.set(p.user_id, p.nome);
    setTexto(r.texto);
    setSelecao({ start: r.cursor, end: r.cursor });
  };

  // ── Resumo de uma mensagem (citação da resposta) ──────────────────────────
  const resumo = (m: MensagemGeral) => {
    if (m.tipo === 'imagem') return m.texto ? `${t('chatGeral.foto')} · ${m.texto}` : t('chatGeral.foto');
    if (m.tipo === 'audio') return t('chatGeral.audio');
    if (m.tipo === 'video') return m.texto ? `${t('chatGeral.video')} · ${m.texto}` : t('chatGeral.video');
    if (m.tipo === 'arquivo') return `${anexoEhAudio(m) ? '🎵' : '📎'} ${m.midia_nome ?? t('chatGeral.arquivo')}`;
    return semFormatacao(m.texto);
  };

  // ── Bolha ─────────────────────────────────────────────────────────────────
  // Rolagem leve (01/01/2027): digitar, abrir um menu ou o "online" redesenhava
  // todas as bolhas, e a lista engasgava. Agora a linha só é redesenhada quando
  // muda algo que ela mostra (as dependências de `desenharLinha`). Por isso as
  // funções vão pela ref: a bolha guardada chama sempre a versão atual.
  // Ao usar um estado NOVO dentro de renderMensagem, acrescentar nas dependências.
  const acoes = useRef({ responder, reagir, abrirVersiculoDoCartao, abrirReferencia, irParaFora });
  acoes.current = { responder, reagir, abrirVersiculoDoCartao, abrirReferencia, irParaFora };
  const renderMensagem = (m: MensagemGeral) => {
    const minha = m.autor_id === userId;
    const corTexto = minha ? MB.texto : C.text;
    const original = m.resposta_a ? porId.get(m.resposta_a) : null;
    const chips = reacoesPorMsg.get(m.id) ?? [];
    const nDen = denuncias[m.id] ?? 0;
    // Foto e vídeo ocupam a bolha toda (sem o respiro do texto).
    const ehFoto = m.tipo === 'imagem' || (m.tipo === 'video' && !!m.midia_path);
    // Figurinha (01/12/2026): .webp sem legenda aparece solta, sem balão,
    // como no WhatsApp.
    const ehFigurinha = m.tipo === 'imagem' && !!m.midia_path && /\.webp$/i.test(m.midia_path) && !m.texto && !m.resposta_a;

    const lida = comTiques && minha && !!lidoAte && new Date(lidoAte).getTime() >= new Date(m.created_at).getTime();
    const ehEnquete = !!m.enquete_id;
    const ehCartao = !!m.cartao_id;
    // Áudio (01/01/2027): caixa quase da largura da tela, para a trilha ser
    // comprida e dar controle fino, mesmo num áudio de poucos segundos.
    const ehAudio = !!m.midia_path && (m.tipo === 'audio' || (m.tipo === 'arquivo' && anexoEhAudio(m)));

    return (
      <ArrastarParaResponder ativo={!euSilenciado && !buscando} cor={COR} onResponder={() => acoes.current.responder(m)}>
      <View style={[cs.bubbleRow, minha && cs.bubbleRowMine]}>
        <View style={[{ maxWidth: ehEnquete || ehCartao ? '88%' : '80%', alignItems: minha ? 'flex-end' : 'flex-start' }, ehAudio && st.colunaAudio]}>
          <Pressable
            onLongPress={() => { Keyboard.dismiss(); setMenuDe(m); }}
            delayLongPress={300}
            style={[cs.bubble, minha ? { backgroundColor: MB.bg } : cs.bubbleOther, ehFoto && cs.bubbleFoto, ehAudio && { alignSelf: 'stretch' },
              ehFigurinha && { backgroundColor: 'transparent', borderWidth: 0, padding: 0 }]}
          >
            {!minha && (
              <Text style={[cs.autorNome, ehFoto && { paddingHorizontal: 8, paddingTop: 4 }]}>
                {m.autor_nome}
              </Text>
            )}

            {m.resposta_a && (
              <View style={[cs.citacao, { backgroundColor: minha ? MB.fundoInterno : C.chipBg }, ehFoto && { margin: 4 }]}>
                <Text style={[cs.citacaoNome, { color: minha ? (whatsapp ? COR : MB.texto) : COR }]} numberOfLines={1}>
                  {original ? (original.autor_id === userId ? t('chatGeral.voce') : original.autor_nome) : t('chatGeral.mensagemAnterior')}
                </Text>
                {original && (
                  <Text style={[cs.citacaoTexto, { color: minha ? MB.suave : C.textMuted }]} numberOfLines={2}>
                    {resumo(original)}
                  </Text>
                )}
              </View>
            )}

            {m.tipo === 'imagem' && m.midia_path ? (
              <FotoDaMensagem
                caminho={m.midia_path}
                largura={m.midia_largura}
                altura={m.midia_altura}
                figurinha={ehFigurinha}
                onAbrir={url => setFotoAberta(url)}
                onLongPress={() => setMenuDe(m)}
              />
            ) : m.tipo === 'audio' && m.midia_path ? (
              <View>
              <AudioMensagem
                caminho={m.midia_path}
                duracaoMs={m.duracao_ms}
                ativo={audioAtivo === m.id}
                onAtivar={() => setAudioAtivo(m.id)}
                onTerminar={() => setAudioAtivo(a => (a === m.id ? null : a))}
                corTexto={corTexto}
                corTrilho={minha ? MB.trilho : C.bubbleOtherBorder}
                corProgresso={minha ? MB.progresso : COR}
                onLongPress={() => setMenuDe(m)}
                obterUrl={obterUrl}
              />
              <TranscreverAudio tabela={fonte.tabela} mensagemId={m.id} cor={minha ? MB.progresso : COR} corTexto={corTexto} corSuave={minha ? MB.suave : C.textMuted} />
              </View>
            ) : m.tipo === 'video' && m.midia_path && ehGifDeVideo(m.midia_path) ? (
              <GifDaMensagem caminho={m.midia_path} largura={m.midia_largura} altura={m.midia_altura} onLongPress={() => setMenuDe(m)} />
            ) : m.tipo === 'video' && m.midia_path ? (
              <VideoDaMensagem
                caminho={m.midia_path}
                largura={m.midia_largura}
                altura={m.midia_altura}
                duracaoMs={m.duracao_ms}
                autorNome={m.autor_nome}
                onLongPress={() => setMenuDe(m)}
                erroTexto={t('chatGeral.abrirErro')}
              />
            ) : m.tipo === 'arquivo' && m.midia_path && anexoEhAudio(m) ? (
              <View style={{ gap: 4 }}>
                <View style={st.anexoAudioNome}>
                  <Ionicons name="musical-notes" size={13} color={minha ? MB.suave : COR} />
                  <Text style={[st.anexoAudioTexto, { color: corTexto }]} numberOfLines={2}>{m.midia_nome}</Text>
                </View>
                <AudioMensagem
                  caminho={m.midia_path}
                  duracaoMs={m.duracao_ms}
                  ativo={audioAtivo === m.id}
                  onAtivar={() => setAudioAtivo(m.id)}
                  onTerminar={() => setAudioAtivo(a => (a === m.id ? null : a))}
                  corTexto={corTexto}
                  corTrilho={minha ? MB.trilho : C.bubbleOtherBorder}
                  corProgresso={minha ? MB.progresso : COR}
                  onLongPress={() => setMenuDe(m)}
                  obterUrl={obterUrl}
                />
                <TranscreverAudio tabela={fonte.tabela} mensagemId={m.id} cor={minha ? MB.progresso : COR} corTexto={corTexto} corSuave={minha ? MB.suave : C.textMuted} />
              </View>
            ) : m.tipo === 'arquivo' && m.midia_path ? (
              <ArquivoDaMensagem
                caminho={m.midia_path}
                nome={m.midia_nome ?? t('chatGeral.arquivo')}
                tamanho={m.midia_tamanho ?? null}
                minha={minha}
                C={C}
                onLongPress={() => setMenuDe(m)}
                erroTexto={t('chatGeral.abrirErro')}
              />
            ) : m.tipo === 'video' ? (
              <Text style={[cs.bubbleText, { color: corTexto }]}>{t('chatGeral.video')}</Text>
            ) : null}

            {ehEnquete ? (
              <EnqueteCartao
                id={m.enquete_id!}
                cor={minha && whatsapp && !isDark ? '#00A884' : (minha ? MB.progresso : COR)}
                corTexto={corTexto}
                corSuave={minha ? MB.suave : C.textMuted}
                corTrilho={minha ? MB.trilho : C.bubbleOtherBorder}
                onLongPress={() => setMenuDe(m)}
              />
            ) : ehCartao ? (
              <CartaoNaBolha
                id={m.cartao_id!}
                cor={minha && whatsapp && !isDark ? '#00A884' : (minha ? MB.progresso : COR)}
                corTexto={corTexto}
                corSuave={minha ? MB.suave : C.textMuted}
                corTrilho={minha ? MB.trilho : C.bubbleOtherBorder}
                onLongPress={() => setMenuDe(m)}
                onAbrirVersiculo={d => acoes.current.abrirVersiculoDoCartao(d)}
                onAbrirContato={navigation ? (id, nome) => {
                  if (id === userId) return;
                  acoes.current.irParaFora('Conversas', { abrirCom: id, nome, em: Date.now() });
                } : undefined}
                onVerAgenda={navigation ? id => acoes.current.irParaFora('Evento', { id }) : undefined}
                onAbrirMapa={temLocalizacao ? (d: any) => setMapaAberto({
                  ponto: d.ao_vivo ? null : { lat: d.lat, lng: d.lng, nome: m.autor_nome || t('localizacao.tituloCurto') },
                }) : undefined}
              />
            ) : !!m.texto && (
              <View style={ehFoto ? { paddingHorizontal: 8, paddingTop: 6 } : undefined}>
                <TextoComLinks
                  texto={m.texto}
                  style={[cs.bubbleText, { color: corTexto }]}
                  corLink={minha ? MB.link : COR}
                  onLongPress={() => setMenuDe(m)}
                  onReferencia={r => acoes.current.abrirReferencia(r)}
                  rotuloLerMais={t('chatGeral.lerMais')}
                />
              </View>
            )}
            {m.tipo === 'texto' && !ehCartao && !soLinkDeImagem(m.texto) && <PreviaLink texto={m.texto} minha={minha} C={C} />}

            <View style={[cs.horaLinha, ehFoto && { paddingHorizontal: 8, paddingBottom: 4 }]}>
              {estrelas.has(m.id) && (
                <Ionicons name="star" size={11} color={minha && !ehFigurinha ? MB.hora : C.textMuted} style={{ marginRight: 3 }} />
              )}
              {!!m.editada_em && (
                <Text style={[cs.hora, { marginTop: 0, color: minha && !ehFigurinha ? MB.hora : C.textMuted }]}>{t('chatGeral.editada')} · </Text>
              )}
              <Text style={[cs.hora, { marginTop: 0, color: minha && !ehFigurinha ? MB.hora : C.textMuted }]}>
                {horaCurta(m.created_at)}
              </Text>
              {comTiques && minha && (
                <Ionicons name="checkmark-done" size={15} style={{ marginLeft: 3 }}
                  color={lida ? '#34B7F1' : (minha && !ehFigurinha ? MB.hora : C.textMuted)} />
              )}
            </View>
          </Pressable>

          {(chips.length > 0 || (ehAdmin && nDen > 0)) && (
            <View style={[cs.chips, minha && { justifyContent: 'flex-end' }]}>
              {chips.map(c => (
                <TouchableOpacity
                  key={c.emoji}
                  onPress={() => acoes.current.reagir(m, c.emoji)}
                  onLongPress={() => setInfoDe(m)}
                  delayLongPress={300}
                  style={[cs.chip, { backgroundColor: C.chipBg }, c.minha && { borderColor: COR }]}
                >
                  <Text style={cs.chipEmoji}>{c.emoji}</Text>
                  {c.n > 1 && <Text style={[cs.chipN, { color: C.textMuted }]}>{c.n}</Text>}
                </TouchableOpacity>
              ))}
              {ehAdmin && nDen > 0 && (
                <View style={[cs.chip, { backgroundColor: 'rgba(232,75,26,0.14)', borderColor: '#E84B1A' }]}>
                  <Ionicons name="flag" size={11} color="#E84B1A" />
                  <Text style={[cs.chipN, { color: '#E84B1A' }]}>{t('chatGeral.denuncias', { n: nDen })}</Text>
                </View>
              )}
            </View>
          )}
        </View>
      </View>
      </ArrastarParaResponder>
    );
  };

  const desenharLinha = useCallback((item: Linha) => item.tipo === 'dia' ? (
    <View style={cs.diaWrap}>
      <Text style={[cs.dia, { backgroundColor: C.diaBg }]}>{item.rotulo}</Text>
    </View>
  ) : renderMensagem(item.msg), [
    userId, ehAdmin, fonte, MB, C, cs, COR, whatsapp, isDark, t, obterUrl, navigation, temLocalizacao, comTiques,
    porId, reacoesPorMsg, denuncias, lidoAte, euSilenciado, buscando, audioAtivo, estrelas,
  ]);

  const podeApagar = (m: MensagemGeral) => m.autor_id === userId || ehAdmin;

  return (
    <ChatCtx.Provider value={ctx}>
    <Modal visible={visible} animationType="slide" onRequestClose={fechar}>
      {/* ref e folga na RAIZ, não num View em volta do KeyboardAvoidingView:
          o KAV do iPhone calcula a posição relativa ao pai. Com um View novo
          em volta, ele perdia a altura do cabeçalho e o teclado cobria a
          caixa de digitar no iPhone (18/10/2026). */}
      <View ref={areaRef} collapsable={false} style={[cs.safe, { paddingBottom: folgaTeclado }]}>
        <StatusBar barStyle="light-content" />
        <View style={[cs.header, { paddingTop: padTop + 10 }]}>
          <TouchableOpacity onPress={fechar} style={cs.headerBtn} hitSlop={10}>
            <Ionicons name="chevron-back" size={24} color="#fff" />
          </TouchableOpacity>
          {buscando ? (
            <TextInput
              style={cs.buscaInput}
              placeholder={t('chatGeral.buscarNaConversa')}
              placeholderTextColor="rgba(255,255,255,0.7)"
              value={termo}
              onChangeText={setTermo}
              autoFocus
              autoCorrect={false}
              returnKeyType="search"
            />
          ) : (
          <TouchableOpacity style={{ flex: 1 }} disabled={!onCabecalho} onPress={onCabecalho} activeOpacity={0.7}>
            <Text style={cs.headerTitle} numberOfLines={1}>{mudo ? '🔕 ' : ''}{fonte.titulo}</Text>
            <Text style={cs.headerSub} numberOfLines={1}>
              {digitando.length > 0
                ? (fonte.tipo === 'privada' && !fonte.grupoConversa
                  ? t('chatGeral.digitando')
                  : t('chatGeral.digitandoNomes', { nomes: digitando.slice(0, 3).join(', ') }))
                : outroOnline ? t('chatGeral.online') : fonte.subtitulo}
            </Text>
          </TouchableOpacity>
          )}
          <TouchableOpacity onPress={() => { if (buscando) { setBuscando(false); setTermo(''); } else setBuscando(true); }} hitSlop={10} style={cs.headerBtn}>
            <Ionicons name={buscando ? 'close' : 'search'} size={21} color="rgba(255,255,255,0.9)" />
          </TouchableOpacity>
          {!buscando && (
            <TouchableOpacity onPress={() => { if (mudo) escolherSilencio(false); else setSilenciarAberto(true); }} hitSlop={10} style={cs.headerBtn}
              accessibilityLabel={mudo ? t('chatGeral.voltarAvisar') : t('chatGeral.silenciarConversa')}>
              {/* Silenciado (18/12/2026): sininho em círculo laranja, para a pessoa
                  lembrar que está sem notificações. Igual em todos os chats. */}
              {mudo ? (
                <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: '#FF8A00', alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="notifications-off" size={18} color="#fff" />
                </View>
              ) : (
                <Ionicons name="notifications-outline" size={21} color="rgba(255,255,255,0.9)" />
              )}
            </TouchableOpacity>
          )}
          {/* ⋮ (03/12/2026): mídia, links e docs; favoritas; dados do grupo; sobre. */}
          {!buscando && (
            <TouchableOpacity onPress={() => { Keyboard.dismiss(); setMaisAberto(true); }} hitSlop={10} style={cs.headerBtn}
              accessibilityLabel={t('cartoes.maisOpcoes')}>
              <Ionicons name="ellipsis-vertical" size={20} color="rgba(255,255,255,0.9)" />
            </TouchableOpacity>
          )}
        </View>

        {!!meuAoVivo && new Date(meuAoVivo).getTime() > Date.now() && (
          <View style={[cs.fixadaBar, { backgroundColor: '#00A88422', borderBottomColor: C.inputBarBorder, flexDirection: 'row', alignItems: 'center', gap: 8 }]}>
            <Ionicons name="radio" size={16} color="#00A884" />
            <Text style={{ flex: 1, color: C.text, fontSize: 13 }} numberOfLines={1} onPress={() => setMapaAberto({})}>
              {t('localizacao.voceCompartilha', { h: horaAte(meuAoVivo) })}
            </Text>
            <TouchableOpacity onPress={pararMeuAoVivo} hitSlop={8}>
              <Text style={{ color: '#E53935', fontWeight: '800', fontSize: 13 }}>{t('localizacao.parar')}</Text>
            </TouchableOpacity>
          </View>
        )}

        {nAgendadas > 0 && !buscando && (
          <TouchableOpacity onPress={() => setAgendadasAberto(true)}
            style={[cs.fixadaBar, { backgroundColor: C.inputBarBg, borderBottomColor: C.inputBarBorder, flexDirection: 'row', alignItems: 'center', gap: 8 }]}>
            <Ionicons name="time-outline" size={16} color={COR} />
            <Text style={{ flex: 1, color: C.text, fontSize: 13 }}>{t('agendar.faixa', { count: nAgendadas })}</Text>
            <Ionicons name="chevron-forward" size={16} color={C.textMuted} />
          </TouchableOpacity>
        )}

        {fixada && !buscando && (
          <TouchableOpacity style={[cs.fixadaBar, { backgroundColor: C.inputBarBg, borderBottomColor: C.inputBarBorder }]}
            onPress={() => irParaMensagem(fixada.mensagem_id)} activeOpacity={0.8}>
            <Ionicons name="pin" size={16} color={COR} />
            <View style={{ flex: 1 }}>
              <Text style={[cs.fixadaNome, { color: COR }]} numberOfLines={1}>{fixada.autor_nome ?? t('chatGeral.fixada')}</Text>
              <Text style={[cs.fixadaTexto, { color: C.text }]} numberOfLines={1}>{semFormatacao(fixada.resumo ?? '')}</Text>
            </View>
            {moderaChat && (
              <TouchableOpacity onPress={() => fixarMensagem(chave, null).then(r => { if (r === 'ok') setFixada(null); })} hitSlop={10}>
                <Ionicons name="close" size={18} color={C.textMuted} />
              </TouchableOpacity>
            )}
          </TouchableOpacity>
        )}

        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {loading ? (
            <View style={{ flex: 1 }}><ActivityIndicator color={COR} style={{ marginTop: 30 }} /></View>
          ) : linhas.length === 0 && buscando ? (
            <View style={cs.emptyWrap}>
              {procurando ? <ActivityIndicator color={COR} /> : <Ionicons name="search" size={40} color={C.emptyIcon} />}
              <Text style={cs.emptyText}>{procurando ? t('chatGeral.buscaDica') : termo.trim() ? t('chatGeral.buscaVazia') : t('chatGeral.buscaDica')}</Text>
            </View>
          ) : linhas.length === 0 ? (
            <View style={cs.emptyWrap}>
              <Ionicons name="chatbubbles-outline" size={44} color={C.emptyIcon} />
              <Text style={cs.emptyText}>{t('chatGeral.vazio')}</Text>
              <Text style={[cs.emptyText, { fontSize: 12, marginTop: 6 }]}>{t('chatGeral.avisoGuardado')}</Text>
            </View>
          ) : (
            <FlatList
              ref={listaRef}
              inverted
              data={linhas}
              onScrollToIndexFailed={info => {
                listaRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: true });
                setTimeout(() => listaRef.current?.scrollToIndex({ index: info.index, animated: true, viewPosition: 0.5 }), 350);
              }}
              keyExtractor={l => l.id}
              contentContainerStyle={cs.list}
              keyboardShouldPersistTaps="handled"
              onEndReached={() => { if (temMais && !buscando) carregarAntigas(); }}
              onEndReachedThreshold={0.6}
              ListFooterComponent={temMais || buscandoAntigas || procurando ? (
                <ActivityIndicator color={COR} style={{ marginVertical: 14 }} />
              ) : (
                <View style={cs.aviso}>
                  <Ionicons name="archive-outline" size={13} color={C.textMuted} />
                  <Text style={cs.avisoTexto}>{t('chatGeral.avisoGuardado')}</Text>
                </View>
              )}
              initialNumToRender={16}
              maxToRenderPerBatch={12}
              updateCellsBatchingPeriod={30}
              renderItem={({ item }) => item.tipo === 'msg' && buscando ? (
                <TouchableOpacity activeOpacity={0.8} onPress={() => { const id = item.msg.id; setBuscando(false); setTermo(''); setTimeout(() => irParaMensagem(id), 400); }}>
                  <View pointerEvents="none"><LinhaDaLista item={item} desenhar={desenharLinha} /></View>
                </TouchableOpacity>
              ) : <LinhaDaLista item={item} desenhar={desenharLinha} />}
            />
          )}

          {progVideo && (
            <View style={cs.respondendoBar}>
              <Ionicons name={progVideo.fase === 'compactando' ? 'contract' : 'cloud-upload'} size={22} color={COR} />
              <View style={{ flex: 1, gap: 5 }}>
                <Text style={cs.respondendoNome} numberOfLines={1}>{textoDoProgresso(t, progVideo)}</Text>
                <View style={{ height: 5, borderRadius: 3, backgroundColor: C.chipBg, overflow: 'hidden' }}>
                  <View style={{ height: 5, borderRadius: 3, width: `${progVideo.pct}%`, backgroundColor: COR }} />
                </View>
                <Text style={cs.respondendoTexto} numberOfLines={1}>{t('chatGeral.videoNaoFeche')}</Text>
              </View>
            </View>
          )}

          {pendente && (
            <View style={cs.respondendoBar}>
              <View style={[cs.respondendoFaixa, { backgroundColor: '#2BB673' }]} />
              {(pendente.mime ?? '').startsWith('image/') ? (
                <Image source={{ uri: pendente.uri }} style={cs.pendenteMini} />
              ) : (
              <Ionicons
                name={(pendente.mime ?? '').startsWith('image/') ? 'image' : (pendente.mime ?? '').startsWith('video/') ? 'videocam' : (pendente.mime ?? '').startsWith('audio/') ? 'musical-notes' : 'document-text'}
                size={22}
                color={COR}
              />
              )}
              <View style={{ flex: 1 }}>
                <Text style={cs.respondendoNome} numberOfLines={1}>{t('chatGeral.prontoParaEnviar')}</Text>
                <Text style={cs.respondendoTexto} numberOfLines={1}>
                  {[pendente.nome, formatarTamanho(pendente.tamanho)].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setPendente(null)} hitSlop={10} disabled={enviando}>
                <Ionicons name="close" size={20} color={C.textMuted} />
              </TouchableOpacity>
            </View>
          )}

          {editando && (
            <View style={cs.respondendoBar}>
              <View style={cs.respondendoFaixa} />
              <Ionicons name="pencil" size={18} color={COR} />
              <View style={{ flex: 1 }}>
                <Text style={cs.respondendoNome} numberOfLines={1}>{t('chatGeral.editando')}</Text>
                <Text style={cs.respondendoTexto} numberOfLines={1}>{semFormatacao(editando.texto ?? '')}</Text>
              </View>
              <TouchableOpacity onPress={() => { setEditando(null); setTexto(''); }} hitSlop={10}>
                <Ionicons name="close" size={20} color={C.textMuted} />
              </TouchableOpacity>
            </View>
          )}

          {sugestoes.length > 0 && !gravando && (
            <View style={[cs.sugestoes, { backgroundColor: C.inputBarBg, borderTopColor: C.inputBarBorder }]}>
              {sugestoes.map(p => (
                <TouchableOpacity key={p.user_id} style={cs.sugestao} onPress={() => escolherMencao(p)}>
                  <View style={[cs.sugestaoBola, { backgroundColor: COR }]}>
                    <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>{(p.nome.trim()[0] ?? '?').toUpperCase()}</Text>
                  </View>
                  <Text style={{ color: C.text, fontSize: 15 }} numberOfLines={1}>{p.nome}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {respondendo && (
            <View style={cs.respondendoBar}>
              <View style={cs.respondendoFaixa} />
              <View style={{ flex: 1 }}>
                <Text style={cs.respondendoNome} numberOfLines={1}>
                  {t('chatGeral.respondendoA', { nome: respondendo.autor_id === userId ? t('chatGeral.voce') : respondendo.autor_nome })}
                </Text>
                <Text style={cs.respondendoTexto} numberOfLines={1}>{resumo(respondendo)}</Text>
              </View>
              <TouchableOpacity onPress={() => setRespondendo(null)} hitSlop={10}>
                <Ionicons name="close" size={20} color={C.textMuted} />
              </TouchableOpacity>
            </View>
          )}

          {fonte.somenteLeitura && !euSilenciado ? (
            <View style={[cs.inputRow, { paddingBottom: 10 + padBottom, justifyContent: 'center', alignItems: 'center' }]}>
              <Ionicons name="megaphone-outline" size={16} color={C.textMuted} />
              <Text style={cs.silenciadoTexto}>{fonte.somenteLeitura}</Text>
            </View>
          ) : euSilenciado ? (
            <View style={[cs.inputRow, { paddingBottom: 10 + padBottom, justifyContent: 'center', alignItems: 'center' }]}>
              <Ionicons name="volume-mute-outline" size={16} color={C.textMuted} />
              <Text style={cs.silenciadoTexto}>{t('moderacao.suspensoAviso')}</Text>
            </View>
          ) : (
            <>
            {podeColar && !pendente && !gravando && !temSelecao && (
              <View style={cs.colarLinha}>
                <TouchableOpacity onPress={colar} style={[cs.colarBtn, { borderColor: COR }]} disabled={enviando}>
                  <Ionicons name="clipboard-outline" size={16} color={COR} />
                  <Text style={[cs.colarTexto, { color: COR }]}>{t('chatGeral.colarImagem')}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setPodeColar(false)} hitSlop={10}>
                  <Ionicons name="close" size={16} color={C.textMuted} />
                </TouchableOpacity>
              </View>
            )}
            {temSelecao && (
              <BotaoNegrito cor={COR} corTexto={C.text} corSuave={C.textMuted} corFundo={C.inputBarBg} corBorda={C.inputBarBorder} onPress={aplicarNegrito} />
            )}
            <View style={[cs.inputRow, { paddingBottom: 10 + padBottom }]}>
              {!gravando && (
                <TouchableOpacity onPress={anexar} style={cs.anexarBtn} disabled={enviando} hitSlop={6}>
                  <Ionicons name="add-circle-outline" size={28} color={COR} />
                </TouchableOpacity>
              )}
              {!gravando && (
                // Antes era só um 😊 e ninguém achava (01/12/2026): agora é a
                // etiqueta "GIF", como no WhatsApp, e abre GIFs, memes e figurinhas.
                <TouchableOpacity onPress={() => { Keyboard.dismiss(); setMemesAberto(true); }} style={cs.anexarBtn} disabled={enviando} hitSlop={6}
                  accessibilityLabel={t('memes.tituloNovo')}>
                  <View style={[cs.gifBtn, { borderColor: COR }]}>
                    <Text style={[cs.gifBtnTexto, { color: COR }]}>GIF</Text>
                  </View>
                </TouchableOpacity>
              )}
              {!gravando && (
                <TextInput
                  ref={inputRef}
                  style={cs.input}
                  placeholder={t('chatGeral.placeholder')}
                  placeholderTextColor={C.placeholder}
                  value={texto}
                  onChangeText={v => { setTexto(v); if (v.trim()) avisarDigitando(); }}
                  onSelectionChange={e => setSelecao(e.nativeEvent.selection)}
                  onFocus={conferirColar}
                  multiline
                  maxLength={TEXTO_CHAT_MAX}
                />
              )}
              {/* Campo vazio: o botão vira microfone, como no WhatsApp. O
                  gravador fica SEMPRE montado (só escondido) — montar e
                  desmontar a cada letra criava e liberava o gravador nativo
                  a cada toque, e foi no desmonte que o app fechava. */}
              {podeGravar && (
                <View style={(mostrarMic && !enviando) ? (gravando ? cs.gravadorAberto : undefined) : { display: 'none' }}>
                  <GravadorAudio
                    cor={COR}
                    corTexto={C.text}
                    corFundo={C.inputBg}
                    onComecar={() => { setAudioAtivo(null); Keyboard.dismiss(); }}
                    onGravado={enviarGravacao}
                    onGravandoMudou={setGravando}
                  />
                </View>
              )}
              {enviando ? (
                <View style={[cs.sendBtn, { opacity: 0.6 }]}>
                  <ActivityIndicator size="small" color="#fff" />
                </View>
              ) : mostrarMic ? null : (
                <TouchableOpacity
                  style={[cs.sendBtn, { opacity: pendente || texto.trim() ? 1 : 0.5 }]}
                  onPress={pendente && !editando ? enviarPendente : enviarTexto}
                  onLongPress={() => { if (texto.trim() && !editando && !pendente) setAgendarAberto(true); }}
                  delayLongPress={400}
                  disabled={!pendente && !texto.trim()}
                >
                  <Ionicons name={editando ? 'checkmark' : 'send'} size={editando ? 20 : 17} color="#fff" />
                </TouchableOpacity>
              )}
            </View>
            </>
          )}
        </KeyboardAvoidingView>

        <AnexarFolha visivel={anexarAberto} opcoes={opcoesAnexo} C={C} onFechar={() => setAnexarAberto(false)} />
        <AnexarFolha
          visivel={silenciarAberto}
          titulo={t('chatGeral.silenciarPor')}
          C={C}
          onFechar={() => setSilenciarAberto(false)}
          opcoes={[
            { id: '8h', icone: 'time-outline', cor: '#8696A0', texto: t('chatGeral.silenciar8h'), onPress: () => escolherSilencio(8) },
            { id: '1s', icone: 'calendar-outline', cor: '#8696A0', texto: t('chatGeral.silenciar1sem'), onPress: () => escolherSilencio(168) },
            { id: 'sempre', icone: 'notifications-off', cor: '#E84B1A', texto: t('chatGeral.silenciarSempre'), onPress: () => escolherSilencio(null) },
          ]}
        />
        <CriarEnqueteModal visivel={enqueteAberta} cor={COR} C={C} onFechar={() => setEnqueteAberta(false)} onCriar={enviarEnquete} />
        <CriarOracaoModal visivel={oracaoAberta} cor={COR} C={C} onFechar={() => setOracaoAberta(false)} onCriar={enviarOracao} />
        <CriarEventoModal visivel={eventoAberto} cor={COR} C={C} onFechar={() => setEventoAberto(false)} onCriar={enviarEvento}
          podeAgenda={fonte.tipo === 'grupo' && moderaChat} />
        {CameraDoChat && (
          <CameraDoChat
            visivel={cameraAberta}
            maxSegundos={VIDEO_MAX_SEGUNDOS}
            onFechar={() => setCameraAberta(false)}
            onEnviar={(c: any) => {
              setCameraAberta(false);
              if (c.tipo === 'foto') enviarImagem({ uri: c.uri, width: c.width, height: c.height, mimeType: 'image/jpeg' });
              else enviarVideo({ uri: c.uri, duration: c.duracaoMs, mimeType: c.uri.toLowerCase().endsWith('.mov') ? 'video/quicktime' : 'video/mp4' });
            }}
          />
        )}
        <EscolherContatoModal visivel={contatoAberto} cor={COR} C={C} onFechar={() => setContatoAberto(false)} onEscolher={enviarContato} />
        <AgendarMensagemModal visivel={agendarAberto} cor={COR} C={C} previa={texto.trim()} onFechar={() => setAgendarAberto(false)} onAgendar={agendarTexto} />
        <AgendadasModal visivel={agendadasAberto} chave={chave} cor={COR} C={C} onFechar={() => setAgendadasAberto(false)} onMudou={contarAgendadas} />
        {temLocalizacao && (
          <>
            <EscolherLocalizacaoModal visivel={localAberto} cor={COR} C={C} onFechar={() => setLocalAberto(false)} onEscolher={enviarLocalizacao} />
            <MapaDoChatModal visivel={!!mapaAberto} chave={chave} cor={(cs.header.backgroundColor as string) || COR} C={C}
              ponto={mapaAberto?.ponto ?? null}
              onFechar={() => { setMapaAberto(null); estouCompartilhando(chave).then(a => setMeuAoVivo(a?.ate ?? null)); }} />
          </>
        )}
        <MidiaDoChatModal visivel={midiaAberta} fonte={fonte} cor={(cs.header.backgroundColor as string) || COR} C={C}
          onFechar={() => setMidiaAberta(false)} onIrPara={irParaMensagem} />
        <FavoritasModal visivel={favoritasAberta} chave={chave} cor={(cs.header.backgroundColor as string) || COR} C={C}
          onFechar={() => setFavoritasAberta(false)} onIrPara={irParaMensagem}
          onRemover={async id => { if (await desfavoritar(id, userId)) setEstrelas(prev => { const n = new Set(prev); n.delete(id); return n; }); }} />
        <AnexarFolha
          visivel={maisAberto}
          C={C}
          onFechar={() => setMaisAberto(false)}
          opcoes={[
            { id: 'midia', icone: 'images', cor: '#7B61FF', texto: t('cartoes.midiaLinksDocs'), onPress: () => setMidiaAberta(true) },
            { id: 'favoritas', icone: 'star', cor: '#F5B800', texto: t('cartoes.favoritas'), onPress: () => setFavoritasAberta(true) },
            ...(onCabecalho ? [{ id: 'grupo', icone: 'people', cor: '#1F8A70', texto: t('cartoes.dadosDoGrupo'), onPress: onCabecalho }] : []),
            { id: 'sobre', icone: 'information-circle', cor: '#8696A0', texto: t('cartoes.sobreEsteChat'),
              onPress: () => Alert.alert(fonte.titulo, fonte.aviso ?? t('chatGeral.avisoGuardado')) },
          ]}
        />
        <LeitorModal
          livro={leitura?.livro ?? null}
          versao={(leitura?.versao && versoes.find(v => v.sigla === leitura.versao)) || versaoPadraoDoIdioma(i18n.language)}
          capInicial={leitura?.cap}
          destaque={leitura?.versos}
          onClose={() => setLeitura(null)}
        />
        <EncaminharModal
          visivel={!!encaminhando}
          userId={userId}
          cor={COR}
          C={C}
          onFechar={() => setEncaminhando(null)}
          onEscolher={async d => {
            if (!encaminhando) return;
            await encaminhar({ t, msg: encaminhando, origem: fonte, destino: d.fonte, userId, autorNome: meuNome });
          }}
        />
        <MemesModal visivel={memesAberto} onFechar={() => setMemesAberto(false)} onEscolher={enviarMeme} onEscolherGif={enviarGif} userId={userId} ehAdmin={ehAdmin} cor={COR} />

        {/* ── Menu ao segurar a mensagem ─────────────────────────────────── */}
        <Modal visible={!!menuDe} transparent animationType="fade" onRequestClose={() => setMenuDe(null)}>
          <View style={cs.menuFundo}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setMenuDe(null)} />
            {menuDe && (
              <View style={[cs.menu, { maxHeight: '85%' }]}>
                <View style={cs.menuReacoes}>
                  {favoritos.map(e => (
                    <TouchableOpacity key={e} onPress={() => reagir(menuDe, e)} style={cs.menuReacao}>
                      <Text style={{ fontSize: 28 }}>{e}</Text>
                    </TouchableOpacity>
                  ))}
                  <TouchableOpacity onPress={() => abrirTodosEmojis(menuDe)} style={[cs.menuReacao, cs.menuMaisEmoji]}
                    accessibilityLabel={t('chatGeral.escolherEmoji')}>
                    <Ionicons name="add" size={24} color={C.textMuted} />
                  </TouchableOpacity>
                </View>
                <ScrollView style={{ flexShrink: 1 }} alwaysBounceVertical={false}>
                {!euSilenciado && (
                  <ItemMenu icone="arrow-undo-outline" texto={t('chatGeral.responder')} cor={C.text} onPress={() => responder(menuDe)} />
                )}
                <ItemMenu icone={estrelas.has(menuDe.id) ? 'star' : 'star-outline'}
                  texto={estrelas.has(menuDe.id) ? t('cartoes.desfavoritar') : t('cartoes.favoritar')}
                  cor={C.text} onPress={() => alternarEstrela(menuDe)} />
                {menuDe.tipo === 'texto' && !menuDe.enquete_id && (
                  <ItemMenu icone="copy-outline" texto={t('chatGeral.copiar')} cor={C.text} onPress={() => copiar(menuDe)} />
                )}
                {menuDe.autor_id === userId && menuDe.tipo === 'texto' && !menuDe.enquete_id && !menuDe.cartao_id && aindaPodeEditar(menuDe.created_at) && !euSilenciado && (
                  <ItemMenu icone="pencil-outline" texto={t('chatGeral.editar')} cor={C.text} onPress={() => comecarEdicao(menuDe)} />
                )}
                {!menuDe.enquete_id && (
                  <ItemMenu icone="arrow-redo-outline" texto={t('encaminhar.titulo')} cor={C.text} onPress={() => abrirEncaminhar(menuDe)} />
                )}
                {moderaChat && (
                  <ItemMenu icone={fixada?.mensagem_id === menuDe.id ? 'pin' : 'pin-outline'}
                    texto={fixada?.mensagem_id === menuDe.id ? t('chatGeral.desafixar') : t('chatGeral.fixar')}
                    cor={C.text} onPress={() => alternarFixar(menuDe)} />
                )}
                {(menuDe.tipo === 'imagem' || (menuDe.tipo === 'video' && (ehGifDeVideo(menuDe.midia_path) || (menuDe.duracao_ms ?? 0) <= MEME_VIDEO_MAX_SEGUNDOS * 1000 + 500))) && !!menuDe.midia_path && (
                  <ItemMenu icone="happy-outline" texto={t('memes.salvarComoMeme')} cor={C.text} onPress={() => salvarComoMeme(menuDe)} />
                )}
                <ItemMenu
                  icone="information-circle-outline"
                  texto={menuDe.autor_id === userId || ehAdmin ? t('chatGeral.info') : t('chatGeral.infoReacoes')}
                  cor={C.text}
                  onPress={() => abrirInfo(menuDe)}
                />
                {podeApagar(menuDe) ? (
                  <ItemMenu icone="trash-outline" texto={t('chatGeral.apagar')} cor="#E84B1A" onPress={() => apagar(menuDe)} />
                ) : (
                  <ItemMenu icone="eye-off-outline" texto={t('cartoes.apagarSoParaMim')} cor="#E84B1A"
                    onPress={() => { const m = menuDe; setMenuDe(null); apagarSoParaMim(m); }} />
                )}
                {/* Denunciar e Bloquear voltaram (17/10/2026): exigência da
                    diretriz 1.2 da Apple. Apagar continua só autor e admin. */}
                {menuDe.autor_id !== userId && (fonte.tipo !== 'privada' || fonte.grupoConversa) && !!navigation && (
                  <ItemMenu icone="chatbubble-ellipses-outline" texto={t('conversas.mensagemPrivadaPara', { nome: menuDe.autor_nome })} cor={C.text} onPress={() => mensagemPrivada(menuDe)} />
                )}
                {menuDe.autor_id !== userId && (
                  <ItemMenu icone="flag-outline" texto={t('moderacao.denunciar')} cor={C.text} onPress={() => denunciar(menuDe)} />
                )}
                {menuDe.autor_id !== userId && (
                  <ItemMenu icone="ban-outline" texto={t('moderacao.bloquearNome', { nome: menuDe.autor_nome })} cor={C.text} onPress={() => bloquear(menuDe)} />
                )}
                {ehAdmin && menuDe.autor_id !== userId && (
                  <ItemMenu
                    icone={silenciados.has(menuDe.autor_id) ? 'volume-high-outline' : 'volume-mute-outline'}
                    texto={silenciados.has(menuDe.autor_id)
                      ? t('moderacao.liberarNome', { nome: menuDe.autor_nome })
                      : t('moderacao.suspenderNome', { nome: menuDe.autor_nome })}
                    cor={C.text}
                    onPress={() => alternarSilencio(menuDe)}
                  />
                )}
                </ScrollView>
              </View>
            )}
          </View>
        </Modal>

        <EscolherEmoji
          visivel={!!emojiPara}
          isDark={isDark}
          cor={COR}
          onEscolher={e => { const m = emojiPara; setEmojiPara(null); if (m) reagir(m, e); }}
          onFechar={() => setEmojiPara(null)}
        />

        {/* ── Reações e visualizações ────────────────────────────────────── */}
        <InfoDaMensagem
          fonte={fonte}
          mensagem={infoDe}
          verVistos={!!infoDe && (infoDe.autor_id === userId || ehAdmin)}
          C={C}
          cs={cs}
          onFechar={() => setInfoDe(null)}
        />

        <RegrasDoChat
          visivel={visible && mod.regrasAceitas === false}
          cor={COR}
          isDark={isDark}
          onAceitar={mod.aceitarRegras}
          onRecusar={fechar}
        />

        {/* ── Foto em tela cheia ─────────────────────────────────────────── */}
        <Modal visible={!!fotoAberta} transparent animationType="fade" onRequestClose={() => setFotoAberta(null)}>
          <Pressable style={cs.fotoFundo} onPress={() => setFotoAberta(null)}>
            {fotoAberta && <Image source={{ uri: fotoAberta }} style={cs.fotoCheia} resizeMode="contain" />}
            <View style={[cs.fotoFechar, { top: padTop + 6 }]}>
              <Ionicons name="close" size={28} color="#fff" />
            </View>
            {!!fotoAberta && (
              <Pressable style={[cs.fotoFechar, { top: padTop + 6, right: undefined, left: 18 }]} hitSlop={12}
                accessibilityLabel={t('galeria.titulo')}
                onPress={() => { if (fotoAberta) salvarNaGaleria(fotoAberta, 'foto'); }}>
                <Ionicons name="download-outline" size={26} color="#fff" />
              </Pressable>
            )}
          </Pressable>
        </Modal>
        {children}
      </View>
    </Modal>
    </ChatCtx.Provider>
  );
}

// ─── Peças ───────────────────────────────────────────────────────────────────

// Quem reagiu (todo membro vê) e quem viu (só o autor e o Admin; o banco
// confere de novo em chat_geral_info_mensagem). "Viu" = abriu o Chat da
// Igreja depois que a mensagem foi enviada.
function InfoDaMensagem({ fonte, mensagem, verVistos, C, cs, onFechar }: {
  fonte: FonteChat; mensagem: MensagemGeral | null; verVistos: boolean;
  C: ReturnType<typeof paletaChat>; cs: ReturnType<typeof buildStyles>; onFechar: () => void;
}) {
  const { t } = useTranslation();
  const [linhas, setLinhas] = useState<LinhaInfo[] | null>(null);

  useEffect(() => {
    if (!mensagem) return;
    let vivo = true;
    setLinhas(null);
    infoDaMensagem(fonte, mensagem.id).then(l => { if (vivo) setLinhas(l); });
    return () => { vivo = false; };
  }, [mensagem?.id]);
  const { cor: COR } = useContext(ChatCtx);

  const reacoes = (linhas ?? []).filter(l => l.tipo === 'reacao');
  const vistos = (linhas ?? []).filter(l => l.tipo === 'visto');

  return (
    <Modal visible={!!mensagem} transparent animationType="slide" onRequestClose={onFechar}>
      {/* A área de fechar fica ATRÁS da folha, não em volta (01/01/2027): com a
          lista dentro de um Pressable, ele disputava o dedo e a rolagem prendia. */}
      <View style={cs.menuFundo}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onFechar} />
        <View style={[cs.menu, { maxHeight: '80%', paddingBottom: 0 }]}>
          {linhas === null ? (
            <ActivityIndicator color={COR} style={{ marginVertical: 30 }} />
          ) : (
            <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 34 }}>
              <Text style={[st.infoTitulo, { color: C.text }]}>
                {t('chatGeral.reacoesTitulo')}{reacoes.length ? ` · ${reacoes.length}` : ''}
              </Text>
              {reacoes.length
                ? reacoes.map(l => <PessoaDaInfo key={`r${l.user_id}`} l={l} C={C} cor={COR} />)
                : <Text style={[st.infoVazio, { color: C.textMuted }]}>{t('chatGeral.ninguemReagiu')}</Text>}

              {verVistos && (
                <>
                  <Text style={[st.infoTitulo, { color: C.text, marginTop: 18 }]}>
                    {t('chatGeral.vistoPor')}{vistos.length ? ` · ${vistos.length}` : ''}
                  </Text>
                  <Text style={[st.infoExplica, { color: C.textMuted }]}>{t('chatGeral.vistoExplica')}</Text>
                  {vistos.length
                    ? vistos.map(l => <PessoaDaInfo key={`v${l.user_id}`} l={l} C={C} cor={COR} />)
                    : <Text style={[st.infoVazio, { color: C.textMuted }]}>{t('chatGeral.ninguemViu')}</Text>}
                </>
              )}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

// Fora do InfoDaMensagem de propósito: declarado lá dentro, a lista inteira era
// desmontada e montada a cada redesenho do chat.
function PessoaDaInfo({ l, C, cor }: { l: LinhaInfo; C: ReturnType<typeof paletaChat>; cor: string }) {
  return (
    <View style={st.infoLinha}>
      <View style={[st.infoAvatar, { backgroundColor: C.chipBg }]}>
        <Text style={[st.infoInicial, { color: cor }]}>{(l.nome.trim()[0] ?? '?').toUpperCase()}</Text>
      </View>
      <Text style={[st.infoNome, { color: C.text }]} numberOfLines={1}>{l.nome}</Text>
      {l.emoji ? <Text style={{ fontSize: 22 }}>{l.emoji}</Text> : <Ionicons name="checkmark-done" size={18} color={cor} />}
    </View>
  );
}

// Uma linha da conversa: só redesenha se a mensagem ou `desenhar` mudou.
const LinhaDaLista = React.memo(
  function LinhaDaLista({ item, desenhar }: { item: Linha; desenhar: (l: Linha) => React.ReactElement }) { return desenhar(item); },
  (a, b) => a.desenhar === b.desenhar && a.item.id === b.item.id
    && (a.item.tipo === 'dia' ? b.item.tipo === 'dia' && a.item.rotulo === b.item.rotulo : b.item.tipo === 'msg' && a.item.msg === b.item.msg),
);

function ItemMenu({ icone, texto, cor, onPress }: { icone: keyof typeof Ionicons.glyphMap; texto: string; cor: string; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} style={st.menuItem}>
      <Ionicons name={icone} size={20} color={cor} />
      <Text style={[st.menuItemTexto, { color: cor }]}>{texto}</Text>
    </TouchableOpacity>
  );
}

function FotoDaMensagem({
  caminho, largura, altura, onAbrir, onLongPress, figurinha = false,
}: {
  caminho: string; largura: number | null; altura: number | null;
  onAbrir: (url: string) => void; onLongPress: () => void; figurinha?: boolean;
}) {
  const { bucket } = useContext(ChatCtx);
  const [url, setUrl] = useState<string | null>(() => urlGuardada(caminho, bucket));
  const [erro, setErro] = useState(false);
  useEffect(() => {
    if (url) return;
    let vivo = true;
    urlDaMidia(caminho, bucket).then(u => { if (vivo) setUrl(u); }, () => { if (vivo) setErro(true); });
    return () => { vivo = false; };
  }, [caminho, url]);

  const W = figurinha ? 150 : 230;
  const proporcao = largura && altura ? altura / largura : 0.75;
  const H = figurinha ? 150 : Math.max(110, Math.min(320, Math.round(W * proporcao)));

  return (
    <Pressable onPress={() => { if (url) onAbrir(url); }} onLongPress={onLongPress} delayLongPress={300}>
      <View style={[st.foto, { width: W, height: H }, figurinha && { backgroundColor: 'transparent' }]}>
        {url ? (
          <Image source={{ uri: url }} style={{ width: W, height: H }} resizeMode={figurinha ? 'contain' : 'cover'} />
        ) : erro ? (
          <Ionicons name="image-outline" size={30} color="rgba(255,255,255,0.6)" />
        ) : (
          <ActivityIndicator color="#fff" />
        )}
      </View>
    </Pressable>
  );
}

// Vídeo: um quadro escuro com play e a duração. O toque abre o vídeo no
// player do próprio celular (link assinado de 1 hora) — não precisa de módulo
// nativo novo, então funciona também nos binários antigos via OTA.
async function abrirMidia(caminho: string, erroTexto: string, bucket: string) {
  try {
    const url = await urlDaMidia(caminho, bucket);
    await Linking.openURL(url);
  } catch {
    Alert.alert(erroTexto);
  }
}

// Capa do vídeo (11/11/2026): ainda não há como tirar um quadro do vídeo no
// app (precisa de módulo nativo — próximo build). Até lá, em vez do preto, a
// capa mostra quem enviou, na cor do chat.
function iniciaisDe(nome: string) {
  const p = (nome ?? '').trim().split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] ?? '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() || '🎬';
}

// GIF em vídeo na conversa (18/12/2026): toca sozinho, mudo, em repetição.
function GifDaMensagem({ caminho, largura, altura, onLongPress }: {
  caminho: string; largura: number | null; altura: number | null; onLongPress: () => void;
}) {
  const { bucket, cor } = useContext(ChatCtx);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    urlDaMidia(caminho, bucket).then(u => { if (vivo) setUrl(u); }).catch(() => {});
    return () => { vivo = false; };
  }, [caminho, bucket]);
  const W = 200;
  const proporcao = largura && altura ? altura / largura : 1;
  const H = Math.max(110, Math.min(260, Math.round(W * proporcao)));
  return (
    <Pressable onLongPress={onLongPress} delayLongPress={300}>
      {url ? (
        <GifDeVideo url={url} largura={W} altura={H} selo />
      ) : (
        <View style={{ width: W, height: H, borderRadius: 12, backgroundColor: cor, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color="#fff" />
        </View>
      )}
    </Pressable>
  );
}

function VideoDaMensagem({
  caminho, largura, altura, duracaoMs, autorNome, onLongPress, erroTexto,
}: {
  caminho: string; largura: number | null; altura: number | null; duracaoMs: number | null;
  autorNome?: string; onLongPress: () => void; erroTexto: string;
}) {
  const { bucket, cor } = useContext(ChatCtx);
  const primeiroNome = (autorNome ?? '').trim().split(/\s+/)[0] ?? '';
  const [abrindo, setAbrindo] = useState(false);
  const W = 230;
  const proporcao = largura && altura ? altura / largura : 0.5625;
  const H = Math.max(130, Math.min(300, Math.round(W * proporcao)));
  // Toca dentro do app (PlayerDeVideo); só abre fora se não der a URL.
  const [urlTocando, setUrlTocando] = useState<string | null>(null);
  // Capa com um quadro do próprio vídeo (12/11/2026, CapaDoVideo).
  const [urlCapa, setUrlCapa] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    urlDaMidia(caminho, bucket).then(u => { if (vivo) setUrlCapa(u); }).catch(() => {});
    return () => { vivo = false; };
  }, [caminho, bucket]);
  const abrir = async () => {
    if (abrindo) return;
    setAbrindo(true);
    try {
      setUrlTocando(await urlDaMidia(caminho, bucket));
    } catch {
      await abrirMidia(caminho, erroTexto, bucket);
    }
    setAbrindo(false);
  };
  return (
    <>
    <PlayerDeVideo url={urlTocando} onFechar={() => setUrlTocando(null)} />
    <Pressable onPress={abrir} onLongPress={onLongPress} delayLongPress={300}>
      <View style={[st.foto, st.video, { width: W, height: H, backgroundColor: cor }]}>
        <Ionicons name="videocam" size={120} color="rgba(255,255,255,0.08)" style={st.videoMarca} />
        <CapaDoVideo chave={`${bucket}:${caminho}`} url={urlCapa} />
        {!!autorNome && (
          <View style={st.videoAutor}>
            <View style={st.videoIniciais}><Text style={st.videoIniciaisTexto}>{iniciaisDe(autorNome)}</Text></View>
            <Text style={st.videoAutorNome} numberOfLines={1}>{primeiroNome}</Text>
          </View>
        )}
        <View style={st.videoPlay}>
          {abrindo ? <ActivityIndicator color="#fff" /> : <Ionicons name="play" size={26} color="#fff" style={{ marginLeft: 3 }} />}
        </View>
        {!!duracaoMs && (
          <View style={st.videoTempo}>
            <Ionicons name="videocam" size={11} color="#fff" />
            <Text style={st.videoTempoTexto}>{formatarTempo(duracaoMs / 1000)}</Text>
          </View>
        )}
      </View>
    </Pressable>
    </>
  );
}

// Anexo que não é áudio (PDF, Word, Excel...): cartão com ícone, nome e
// tamanho. O toque abre no visualizador do celular.
function ArquivoDaMensagem({
  caminho, nome, tamanho, minha, C, onLongPress, erroTexto,
}: {
  caminho: string; nome: string; tamanho: number | null; minha: boolean; C: PaletaChat;
  onLongPress: () => void; erroTexto: string;
}) {
  const { bucket, mb } = useContext(ChatCtx);
  const [abrindo, setAbrindo] = useState(false);
  const ext = (caminho.split('.').pop() ?? '').toLowerCase();
  const icone: { nome: keyof typeof Ionicons.glyphMap; cor: string } =
    ext === 'pdf' ? { nome: 'document-text', cor: '#E5322D' } :
    ext === 'doc' || ext === 'docx' ? { nome: 'document-text', cor: '#2B579A' } :
    ext === 'xls' || ext === 'xlsx' ? { nome: 'grid', cor: '#217346' } :
    ext === 'ppt' || ext === 'pptx' ? { nome: 'easel', cor: '#D24726' } :
    ext === 'zip' ? { nome: 'archive', cor: '#8C8799' } :
    { nome: 'document', cor: '#8C8799' };
  const fundo = minha ? mb.fundoInterno : C.chipBg;
  const corTexto = minha ? mb.texto : C.text;
  const corSub = minha ? mb.suave : C.textMuted;
  const abrir = async () => {
    if (abrindo) return;
    setAbrindo(true);
    await abrirMidia(caminho, erroTexto, bucket);
    setAbrindo(false);
  };
  return (
    <TouchableOpacity onPress={abrir} onLongPress={onLongPress} delayLongPress={300} activeOpacity={0.85}
      style={[st.anexo, { backgroundColor: fundo }]}>
      <View style={[st.anexoIcone, { backgroundColor: minha ? '#fff' : 'transparent' }]}>
        <Ionicons name={icone.nome} size={26} color={icone.cor} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[st.anexoNome, { color: corTexto }]} numberOfLines={2}>{nome}</Text>
        <Text style={[st.anexoSub, { color: corSub }]}>
          {[ext.toUpperCase(), formatarTamanho(tamanho)].filter(Boolean).join(' · ')}
        </Text>
      </View>
      {abrindo
        ? <ActivityIndicator size="small" color={corTexto} />
        : <Ionicons name="open-outline" size={17} color={corSub} />}
    </TouchableOpacity>
  );
}

// Prévia do PRIMEIRO link da mensagem. YouTube mostra a miniatura (endereço
// montado, sem API nem cota). Instagram, TikTok e o resto bloqueiam a leitura
// da página pelo app, então mostram um cartão com o ícone e o nome do site — o
// toque abre no app da pessoa quando ele está instalado.
function PreviaLink({ texto, minha, C }: { texto: string; minha: boolean; C: PaletaChat }) {
  const { mb } = useContext(ChatCtx);
  const url = useMemo(() => {
    const link = separarLinks(texto).find(tr => tr.tipo === 'link');
    return link && link.tipo === 'link' ? link.url : null;
  }, [texto]);
  if (!url) return null;
  const abrir = () => { Linking.openURL(url).catch(() => {}); };
  const yt = extractYoutubeId(url);
  const fundo = minha ? mb.fundoInterno : C.chipBg;
  const corTexto = minha ? mb.texto : C.text;

  if (yt) {
    return (
      <TouchableOpacity onPress={abrir} activeOpacity={0.85} style={[st.previa, { backgroundColor: fundo }]}>
        <View>
          <Image source={{ uri: youtubeThumbnail(yt) }} style={st.previaThumb} resizeMode="cover" />
          <View style={st.previaPlay}><Ionicons name="play" size={22} color="#fff" /></View>
        </View>
        <View style={st.previaRodape}>
          <Ionicons name="logo-youtube" size={15} color="#FF0000" />
          <Text style={[st.previaSite, { color: corTexto }]}>YouTube</Text>
        </View>
      </TouchableOpacity>
    );
  }

  const host = url.replace(/^https?:\/\//i, '').split(/[/?#]/)[0].replace(/^www\./i, '').toLowerCase();
  const icone: { nome: keyof typeof Ionicons.glyphMap; cor: string; site: string } =
    /instagram|instagr\.am/.test(host) ? { nome: 'logo-instagram', cor: '#E1306C', site: 'Instagram' } :
    /tiktok/.test(host) ? { nome: 'logo-tiktok', cor: corTexto, site: 'TikTok' } :
    /facebook|fb\.watch/.test(host) ? { nome: 'logo-facebook', cor: '#1877F2', site: 'Facebook' } :
    /spotify/.test(host) ? { nome: 'musical-notes', cor: '#1DB954', site: 'Spotify' } :
    /whatsapp|wa\.me/.test(host) ? { nome: 'logo-whatsapp', cor: '#25D366', site: 'WhatsApp' } :
    /(^|\.)x\.com$|twitter/.test(host) ? { nome: 'logo-twitter', cor: corTexto, site: 'X' } :
    { nome: 'link-outline', cor: corTexto, site: host };

  return (
    <TouchableOpacity onPress={abrir} activeOpacity={0.85} style={[st.previa, st.previaLinha, { backgroundColor: fundo }]}>
      <Ionicons name={icone.nome} size={20} color={icone.cor} />
      <Text style={[st.previaSite, { color: corTexto, flex: 1 }]} numberOfLines={1}>{icone.site}</Text>
      <Ionicons name="open-outline" size={15} color={minha ? mb.suave : C.textMuted} />
    </TouchableOpacity>
  );
}

const st = StyleSheet.create({
  infoTitulo: { fontSize: 15, fontWeight: '800', marginBottom: 6 },
  infoExplica: { fontSize: 12.5, marginBottom: 6 },
  infoVazio: { fontSize: 14, paddingVertical: 8 },
  infoLinha: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  infoAvatar: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  infoInicial: { fontSize: 15, fontWeight: '800' },
  infoNome: { flex: 1, fontSize: 15, fontWeight: '600' },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 20 },
  menuItemTexto: { fontSize: 16, fontWeight: '600' },
  foto: { borderRadius: 12, overflow: 'hidden', backgroundColor: 'rgba(0,0,0,0.25)', alignItems: 'center', justifyContent: 'center' },
  previa: { marginTop: 8, borderRadius: 10, overflow: 'hidden', width: 230 },
  previaLinha: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 12 },
  previaThumb: { width: 230, height: 129 },
  previaPlay: { position: 'absolute', top: 44, left: 94, width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  previaRodape: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 7, paddingHorizontal: 10 },
  previaSite: { fontSize: 13, fontWeight: '600' },
  video: { backgroundColor: '#14112E' },
  videoMarca: { position: 'absolute', right: -18, bottom: -22 },
  videoAutor: { position: 'absolute', top: 8, left: 8, right: 8, flexDirection: 'row', alignItems: 'center', gap: 6 },
  videoIniciais: { width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.25)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)', alignItems: 'center', justifyContent: 'center' },
  videoIniciaisTexto: { color: '#fff', fontSize: 11, fontWeight: '800' },
  videoAutorNome: { color: '#fff', fontSize: 12.5, fontWeight: '700', flexShrink: 1, textShadowColor: 'rgba(0,0,0,0.35)', textShadowRadius: 3 },
  videoPlay: { width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(0,0,0,0.55)', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.8)', alignItems: 'center', justifyContent: 'center' },
  videoTempo: { position: 'absolute', left: 8, bottom: 8, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2 },
  videoTempoTexto: { color: '#fff', fontSize: 11, fontWeight: '600', fontVariant: ['tabular-nums'] },
  anexo: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 10, width: 240, marginTop: 2 },
  anexoIcone: { width: 40, height: 40, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  anexoNome: { fontSize: 13.5, fontWeight: '600', lineHeight: 18 },
  anexoSub: { fontSize: 11.5, marginTop: 2 },
  anexoAudioNome: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  colunaAudio: { width: '94%', maxWidth: 480 },
  anexoAudioTexto: { fontSize: 12.5, fontWeight: '600', flexShrink: 1 },
});

function buildStyles(C: PaletaChat, COR: string, extra?: { header: string; envio: string }) { return StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingBottom: 14, backgroundColor: extra?.header ?? COR },
  headerBtn: { padding: 8, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -8 },
  headerTitle: { fontSize: 16, fontWeight: '800', color: '#fff' },
  headerSub: { fontSize: 11, color: 'rgba(255,255,255,0.75)', marginTop: 1 },
  list: { padding: 12, paddingTop: 6, flexGrow: 1 },
  emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30, gap: 8 },
  emptyText: { fontSize: 13.5, color: C.textMuted, textAlign: 'center', lineHeight: 19 },
  aviso: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, paddingHorizontal: 20 },
  avisoTexto: { fontSize: 11.5, color: C.textMuted, textAlign: 'center', flexShrink: 1 },
  diaWrap: { alignItems: 'center', marginVertical: 8 },
  dia: { fontSize: 11.5, fontWeight: '700', color: C.textMuted, paddingVertical: 4, paddingHorizontal: 12, borderRadius: 10, overflow: 'hidden' },
  bubbleRow: { flexDirection: 'row', marginBottom: 6 },
  bubbleRowMine: { justifyContent: 'flex-end' },
  bubble: { borderRadius: 16, paddingVertical: 7, paddingHorizontal: 11 },
  bubbleFoto: { padding: 3 },
  bubbleOther: { backgroundColor: C.bubbleOtherBg, borderWidth: 1, borderColor: C.bubbleOtherBorder },
  autorNome: { fontSize: 11.5, fontWeight: '700', marginBottom: 2, color: COR },
  bubbleText: { fontSize: 15, lineHeight: 20 },
  hora: { fontSize: 10, alignSelf: 'flex-end', marginTop: 3 },
  citacao: { borderLeftWidth: 3, borderLeftColor: COR, borderRadius: 8, paddingVertical: 5, paddingHorizontal: 8, marginBottom: 5 },
  citacaoNome: { fontSize: 11.5, fontWeight: '700' },
  citacaoTexto: { fontSize: 12.5, marginTop: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: -4, marginBottom: 2, paddingHorizontal: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 12, borderWidth: 1, borderColor: 'transparent', paddingHorizontal: 7, paddingVertical: 2 },
  chipEmoji: { fontSize: 14 },
  chipN: { fontSize: 11.5, fontWeight: '700' },
  respondendoBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 12, backgroundColor: C.inputBarBg, borderTopWidth: 1, borderTopColor: C.inputBarBorder },
  respondendoFaixa: { width: 3, alignSelf: 'stretch', borderRadius: 2, backgroundColor: COR },
  respondendoNome: { fontSize: 12.5, fontWeight: '700', color: COR },
  pendenteMini: { width: 40, height: 40, borderRadius: 6 },
  colarLinha: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingTop: 8, backgroundColor: C.inputBarBg, borderTopWidth: 1, borderTopColor: C.inputBarBorder },
  colarBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  colarTexto: { fontSize: 13, fontWeight: '700' },
  respondendoTexto: { fontSize: 12.5, color: C.textMuted, marginTop: 1 },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 10, paddingTop: 12, borderTopWidth: 1, borderTopColor: C.inputBarBorder, backgroundColor: C.inputBarBg },
  anexarBtn: { height: 38, justifyContent: 'center' },
  // Linha, e não coluna: a barra do gravador tem `flex: 1` e, dentro de uma
  // coluna sem altura, ficava com altura ZERO — o play, o tempo e o regravar
  // sumiam (11/10/2026). Como linha, o flex vale para a largura.
  gravadorAberto: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  input: { flex: 1, maxHeight: 110, backgroundColor: C.inputBg, borderRadius: 19, paddingHorizontal: 14, paddingTop: 9, paddingBottom: 9, fontSize: 15, color: C.text },
  horaLinha: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-end', marginTop: 3 },
  buscaInput: { flex: 1, color: '#fff', fontSize: 16, paddingVertical: 6 },
  fixadaBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  fixadaNome: { fontSize: 12, fontWeight: '800' },
  fixadaTexto: { fontSize: 13.5 },
  sugestoes: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 4 },
  sugestao: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8 },
  sugestaoBola: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  gifBtn: { borderWidth: 1.8, borderRadius: 7, paddingHorizontal: 4, paddingVertical: 1, minWidth: 32, alignItems: 'center' },
  gifBtnTexto: { fontSize: 11.5, fontWeight: '900', letterSpacing: 0.5 },
  sendBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: extra?.envio ?? COR },
  silenciadoTexto: { fontSize: 13, color: C.textMuted, marginLeft: 6, flexShrink: 1 },
  menuFundo: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  menu: { backgroundColor: C.sheetBg, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 14, paddingBottom: 34 },
  menuReacoes: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', paddingHorizontal: 8, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: C.inputBarBorder, marginBottom: 4 },
  menuReacao: { padding: 6 },
  menuMaisEmoji: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: C.inputBg, alignSelf: 'center', padding: 0 },
  fotoFundo: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  fotoCheia: { width: '100%', height: '100%' },
  fotoFechar: { position: 'absolute', right: 18 },
}); }
