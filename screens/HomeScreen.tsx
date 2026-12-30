import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, Animated, Linking, Alert, Modal, TextInput, ActivityIndicator } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Swipeable from 'react-native-gesture-handler/Swipeable';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { supabase } from '../lib/supabase';
import { intervaloDeDatas } from '../lib/datas';
import { useAuth } from '../lib/useAuth';
import { useNotifications } from '../lib/useNotifications';
import { useAniversarioHoje } from '../lib/useAniversarioHoje';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getUltimaVisita, marcarComoVistoAgora, getIdsDispensados, dispensarAviso } from '../lib/notificacoesLidas';
import { linhaCompartilharApp } from '../lib/appLinks';
import { compartilharEvento, compartilharAviso } from '../lib/compartilharEvento';
import { liveSemCota, liveComApi, urlDoVideo, YOUTUBE_CANAL_URL, YOUTUBE_LIVES_URL, type LiveAtual } from '../lib/youtubeCanal';
import BotaoCompartilharDevocional from '../components/BotaoCompartilharDevocional';
import DevocionalCorpo from '../components/DevocionalCorpo';
import OuvirDevocional from '../components/OuvirDevocional';
import { SeloSerieSobreFoto, SeloSerieLinha, ProgressoSerie } from '../components/SeloSerie';
import { useSerie } from '../lib/devocionalSeries';
import BirthdayBanner from '../components/BirthdayBanner';
import ChatGeralCard from '../components/ChatGeralCard';
import CartaoNotificacoes from '../components/CartaoNotificacoes';
import LembreteCriarPerfil from '../components/LembreteCriarPerfil';
import MensagemDetalheModal, { Mensagem } from '../components/MensagemDetalheModal';
import { livrosAT, livrosNT, Livro } from '../lib/bibliaLivros';
import { useVersiculoDoDia, parseReferencia, getTextoVersiculo, getReferenciaVersiculo, getVersaoVersiculo } from '../lib/versiculoDoDia';
import { useCampoTraduzido } from '../lib/useTraducao';
import { useTheme } from '../lib/theme';
import { useAcesso } from '../lib/acesso';
import { destinoDoAviso, Destino } from '../lib/destinoNotificacao';
import { conversasNaoLidas } from '../lib/conversas';
import { WebView } from 'react-native-webview';
import { extractYoutubeId, youtubeThumbnail } from '../lib/youtube';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// Paleta local — só os elementos "claros" da Home (cards brancos: live,
// acesso rápido, eventos, especial) precisam trocar no escuro. Os blocos já
// escuros (header, versículo, mensagem, devocional) funcionam nos dois
// temas sem mudar, então ficam com cor fixa.
function paletaHome(isDark: boolean) {
  return isDark ? {
    header: '#1C1916',
    bg: '#141210',
    cardBg: '#1F1C19',
    cardBorder: '#34302B',
    textPrimary: '#F3EEE6',
    textMuted: '#B5ACA0',
    accentText: '#B5ACA0',
    eventoDataBg: '#332E29',
  } : {
    header: '#1A1740',
    bg: '#F9F8FF',
    cardBg: '#FFFFFF',
    cardBorder: 'rgba(83,74,183,0.13)',
    textPrimary: '#1A1740',
    textMuted: '#8B83D4',
    accentText: '#534AB7',
    eventoDataBg: '#EEEDFE',
  };
}
type PaletaHome = ReturnType<typeof paletaHome>;

// ─── Config ───────────────────────────────────────────────────────────────────
const WHATSAPP_NUMBER  = '447540880456';


// Resolve o livro (com slug) e capítulo do versículo do dia, para permitir
// abrir o capítulo inteiro na Bíblia a partir da Home.
function resolverLivroDoVersiculo(ref: string): { slug: string; capitulo: number } | null {
  const parsed = parseReferencia(ref);
  if (!parsed) return null;
  const livro = [...livrosAT, ...livrosNT].find(l => l.pt === parsed.livroNome);
  if (!livro) return null;
  return { slug: livro.slug, capitulo: parsed.capitulo };
}

// ─── Busca ────────────────────────────────────────────────────────────────────
type AvisoResult = { id: string; titulo: string; texto: string; data: string; tipo: string;
  cta_texto?: string | null; cta_url?: string | null; grupo?: string | null; origem?: string | null; publico?: string | null; fixo?: boolean | null; destaque_home?: boolean | null };

// Aviso fixo (26/12/2026): em destaque, ninguém fecha. Some ao sair do destaque.
const avisoEstaFixo = (a: { fixo?: boolean | null; destaque_home?: boolean | null }) => !!a.fixo && !!a.destaque_home;

// Linha de resultado de aviso na busca — título traduzido pro idioma do app.
function AvisoResultRow({ aviso, onPress }: { aviso: AvisoResult; onPress: () => void }) {
  const titulo = useCampoTraduzido(aviso.titulo, 'avisos', aviso.id, 'titulo');
  return (
    <TouchableOpacity style={sm.resultRow} onPress={onPress}>
      <Ionicons name="megaphone-outline" size={16} color="#F5C842" />
      <Text style={sm.resultText} numberOfLines={1}>{titulo}</Text>
      <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.3)" />
    </TouchableOpacity>
  );
}

const LOCALE_POR_IDIOMA: Record<string, string> = { pt: 'pt-BR', en: 'en-GB', es: 'es-ES', fr: 'fr-FR' };

// Arrastar para a esquerda e soltar para apagar (notificações).
// Desde a 1.6.0 usa o react-native-gesture-handler (gesto nativo, mais fluido
// e sem brigar com a rolagem). Antes era PanResponder, para poder ir por OTA.
// O GestureHandlerRootView local é porque o item fica dentro de um <Modal>,
// que no Android não herda a raiz de gestos do App.
function SwipeParaRemover({ onRemover, children }: { onRemover: () => void; children: React.ReactNode }) {
  return (
    <GestureHandlerRootView style={sm.swipeWrap}>
      <Swipeable
        friction={1.5}
        rightThreshold={70}
        overshootRight={false}
        renderRightActions={() => (
          <View style={sm.swipeAcao}>
            <Ionicons name="trash-outline" size={18} color="#fff" />
          </View>
        )}
        onSwipeableOpen={direcao => { if (direcao === 'right') onRemover(); }}
      >
        {children}
      </Swipeable>
    </GestureHandlerRootView>
  );
}

// Card de aviso no modal de notificações — título e texto traduzidos pro idioma do app.
// Botão do aviso. Só existe quando o admin preencheu o link — sem `cta_url`
// não aparece nada, e um aviso antigo continua exatamente como era.
// O rótulo é traduzido como qualquer texto escrito pelo admin (o mesmo
// `useCampoTraduzido` do título), então "Entrar no Zoom" vira "Join on Zoom"
// para quem está com o app em inglês.
function BotaoAviso({ avisoId, texto, url, cor }: {
  avisoId: string; texto?: string | null; url?: string | null; cor: string;
}) {
  const { t } = useTranslation();
  const rotulo = useCampoTraduzido(texto ?? '', 'avisos', avisoId, 'cta_texto');
  if (!url) return null;
  return (
    <TouchableOpacity
      style={[ba.botao, { backgroundColor: cor }]}
      activeOpacity={0.85}
      onPress={() => Linking.openURL(url).catch(() => Alert.alert(t('common.erro'), t('home.erroAbrirLink')))}
    >
      <Ionicons name="open-outline" size={15} color="#fff" />
      <Text style={ba.botaoTexto}>{rotulo || t('home.abrirLink')}</Text>
    </TouchableOpacity>
  );
}

const ba = StyleSheet.create({
  botao: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14, marginTop: 10, alignSelf: 'flex-start' },
  botaoTexto: { fontSize: 13, fontWeight: '700', color: '#fff' },
});

// `onAbrir` (26/10/2026): o card leva ao lugar do aviso — o link (Zoom,
// YouTube), o grupo ou o chat do grupo. Sem destino, fica como era.
function NotifAvisoCard({ aviso, onRemover, onAbrir }: { aviso: AvisoResult; onRemover: () => void; onAbrir?: () => void }) {
  const { i18n } = useTranslation();
  const titulo = useCampoTraduzido(aviso.titulo, 'avisos', aviso.id, 'titulo');
  const texto = useCampoTraduzido(aviso.texto, 'avisos', aviso.id, 'texto');
  const locale = LOCALE_POR_IDIOMA[i18n.language] ?? 'pt-BR';
  const { isDark } = useTheme();
  return (
    <SwipeParaRemover onRemover={onRemover}>
      <TouchableOpacity style={[sm.notifCard, isDark && { backgroundColor: SININHO_ESCURO.card }]} activeOpacity={onAbrir ? 0.8 : 1} onPress={onAbrir} disabled={!onAbrir}>
        <View style={sm.notifIcone}>
          <Ionicons name="megaphone-outline" size={16} color="#F5C842" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={sm.notifTitulo}>{titulo}</Text>
          {/* Texto inteiro: cortar em 3 linhas escondia justamente o horario do aviso. */}
          <Text style={sm.notifTexto}>{texto}</Text>
          <Text style={sm.notifData}>{new Date(aviso.data).toLocaleDateString(locale, { day: '2-digit', month: 'short' })}</Text>
          <BotaoAviso avisoId={aviso.id} texto={aviso.cta_texto} url={aviso.cta_url} cor="#4A1AA8" />
        </View>
        <TouchableOpacity
          style={sm.notifExcluirBtn}
          onPress={onRemover}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="trash-outline" size={16} color="rgba(255,255,255,0.45)" />
        </TouchableOpacity>
        {onAbrir && (
          <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.35)" style={{ alignSelf: 'center', marginLeft: 2 }} />
        )}
      </TouchableOpacity>
    </SwipeParaRemover>
  );
}

function SearchModal({ visible, onClose, navigation }: {
  visible: boolean; onClose: () => void; navigation?: any;
}) {
  const { t } = useTranslation();
  const { isDark } = useTheme();
  const [query, setQuery] = useState('');
  const [avisos, setAvisos] = useState<AvisoResult[]>([]);
  const [loadingAvisos, setLoadingAvisos] = useState(false);
  const [avisoAberto, setAvisoAberto] = useState<AvisoResult | null>(null);

  useEffect(() => { if (!visible) { setQuery(''); setAvisos([]); setAvisoAberto(null); } }, [visible]);

  useEffect(() => {
    if (query.trim().length < 2) { setAvisos([]); return; }
    setLoadingAvisos(true);
    const t = setTimeout(() => {
      supabase.from('avisos').select('*')
        .or(`titulo.ilike.%${query.trim()}%,texto.ilike.%${query.trim()}%`)
        .limit(10)
        .then(({ data }) => { setAvisos((data as AvisoResult[]) ?? []); setLoadingAvisos(false); });
    }, 350);
    return () => clearTimeout(t);
  }, [query]);

  const langKey = 'pt' as const;
  const livrosEncontrados = query.trim().length >= 2
    ? [...livrosAT, ...livrosNT].filter(l => l[langKey].toLowerCase().includes(query.trim().toLowerCase()))
    : [];

  const abrirLivro = (livro: Livro) => {
    onClose();
    navigation?.navigate('Biblia');
  };

  const avisoAbertoTitulo = useCampoTraduzido(avisoAberto?.titulo, 'avisos', avisoAberto?.id, 'titulo');
  const avisoAbertoTexto = useCampoTraduzido(avisoAberto?.texto, 'avisos', avisoAberto?.id, 'texto');

  const insets = useSafeAreaInsets();

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={[sm.overlay, isDark && { backgroundColor: SININHO_ESCURO.fundo }, { paddingTop: insets.top + 12 }]}>
        <View style={sm.sheet}>
          <View style={sm.searchRow}>
            <Ionicons name="search-outline" size={18} color="rgba(255,255,255,0.5)" />
            <TextInput
              style={sm.input}
              placeholder={t('home.buscarPlaceholder')}
              placeholderTextColor="rgba(255,255,255,0.4)"
              value={query}
              onChangeText={setQuery}
              autoFocus
            />
            <TouchableOpacity onPress={onClose}>
              <Text style={sm.cancelar}>{t('common.cancelar')}</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={{ marginTop: 14, flexShrink: 1 }} keyboardShouldPersistTaps="handled">
            {query.trim().length < 2 ? (
              <Text style={sm.hint}>{t('home.digiteDuasLetras')}</Text>
            ) : (
              <>
                {livrosEncontrados.length > 0 && (
                  <>
                    <Text style={sm.sectionTitle}>{t('tabs.biblia')}</Text>
                    {livrosEncontrados.map(l => (
                      <TouchableOpacity key={l.slug} style={sm.resultRow} onPress={() => abrirLivro(l)}>
                        <Ionicons name="book-outline" size={16} color="#F5C842" />
                        <Text style={sm.resultText}>{l.pt}</Text>
                        <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.3)" />
                      </TouchableOpacity>
                    ))}
                  </>
                )}

                <Text style={sm.sectionTitle}>{t('home.avisosSectionTitle')}</Text>
                {loadingAvisos ? (
                  <ActivityIndicator color="#F5C842" style={{ marginVertical: 16 }} />
                ) : avisos.length === 0 ? (
                  <Text style={sm.hint}>{t('home.nenhumAvisoEncontrado')}</Text>
                ) : (
                  avisos.map(a => (
                    <AvisoResultRow key={a.id} aviso={a} onPress={() => setAvisoAberto(a)} />
                  ))
                )}

                {livrosEncontrados.length === 0 && avisos.length === 0 && !loadingAvisos && (
                  <Text style={[sm.hint, { marginTop: 20 }]}>{t('home.nadaEncontradoPara', { query })}</Text>
                )}
              </>
            )}
            <View style={{ height: 30 }} />
          </ScrollView>

          {avisoAberto && (
            <View style={sm.avisoOverlay}>
              <View style={[sm.avisoCard, isDark && { backgroundColor: SININHO_ESCURO.aviso }]}>
                <View style={sm.avisoHeader}>
                  <Text style={sm.avisoTitulo}>{avisoAbertoTitulo}</Text>
                  <TouchableOpacity onPress={() => setAvisoAberto(null)}>
                    <Ionicons name="close" size={20} color="rgba(255,255,255,0.6)" />
                  </TouchableOpacity>
                </View>
                <ScrollView style={{ flexShrink: 1 }}>
                  <Text style={sm.avisoTexto}>{avisoAbertoTexto}</Text>
                </ScrollView>
              </View>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

// Modo noturno (07/12/2026): sininho e busca em grafite, nao azul-marinho.
const SININHO_ESCURO = { fundo: '#141210', card: '#1F1C19', aviso: '#2A2622' };

const sm = StyleSheet.create({
  swipeHint: { fontSize: 11, color: 'rgba(255,255,255,0.35)', textAlign: 'center', marginBottom: 10 },
  swipeWrap: { marginBottom: 10, borderRadius: 12, overflow: 'hidden' },
  swipeAcao: { width: 80, backgroundColor: '#C0392B', alignItems: 'center', justifyContent: 'center' },
  // Opaco de propósito (não translúcido como antes): esse card fica em cima
  // do fundo vermelho de "remover" que aparece ao arrastar — se fosse
  // translúcido, o vermelho vazaria por trás mesmo sem arrastar nada.
  notifCard: { flexDirection: 'row', gap: 12, backgroundColor: '#242052', borderRadius: 12, padding: 14 },
  notifIcone: { width: 32, height: 32, borderRadius: 10, backgroundColor: 'rgba(245,200,66,0.15)', alignItems: 'center', justifyContent: 'center' },
  notifTitulo: { fontSize: 14, fontWeight: '700', color: '#fff' },
  notifTexto: { fontSize: 12, color: 'rgba(255,255,255,0.6)', marginTop: 4, lineHeight: 18 },
  notifData: { fontSize: 10, color: 'rgba(255,255,255,0.4)', marginTop: 6 },
  notifExcluirBtn: { alignSelf: 'flex-start', padding: 4 },
  // O `paddingTop` real vem da área segura, em cada uso.
  overlay: { flex: 1, backgroundColor: '#1A1740' },
  sheet: { flex: 1, paddingHorizontal: 18 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 12, paddingHorizontal: 14, height: 46 },
  input: { flex: 1, fontSize: 15, color: '#fff' },
  cancelar: { fontSize: 13, color: '#F5C842', fontWeight: '600', marginLeft: 4 },
  hint: { fontSize: 13, color: 'rgba(255,255,255,0.4)', marginTop: 12 },
  convitePush: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    marginBottom: 16,
    padding: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(245,200,66,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(245,200,66,0.25)',
  },
  convitePushTexto: { flex: 1, fontSize: 12, lineHeight: 16, color: 'rgba(255,255,255,0.75)' },
  convitePushBotao: { fontSize: 12, fontWeight: '700', color: '#F5C842' },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: 1, marginTop: 16, marginBottom: 8 },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12, marginBottom: 8 },
  resultText: { flex: 1, fontSize: 14, color: '#fff' },
  avisoOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  avisoCard: { backgroundColor: '#241D5C', borderRadius: 16, padding: 18, maxHeight: '70%', width: '100%' },
  avisoHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  avisoTitulo: { fontSize: 16, fontWeight: '700', color: '#fff', flex: 1, marginRight: 10 },
  avisoTexto: { fontSize: 14, color: 'rgba(255,255,255,0.8)', lineHeight: 21 },
});

// ─── Helpers ──────────────────────────────────────────────────────────────────
// Meses abreviados por idioma do app, para a data dos eventos recorrentes.
const MESES_ABREV: Record<string, string[]> = {
  pt: ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'],
  en: ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],
  es: ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'],
  fr: ['janv','févr','mars','avr','mai','juin','juil','août','sept','oct','nov','déc'],
};
// voltaEm (AAAA-MM-DD): recorrente em recesso — conta a partir do retorno.
function proximaData(diaSemana: number, lang: string = 'pt', voltaEm?: string | null): { dia: number; mes: string; emRecesso: boolean } {
  const MESES = MESES_ABREV[lang] ?? MESES_ABREV.pt;
  const hoje = new Date();
  const emRecesso = !!voltaEm && voltaEm > hoje.toLocaleDateString('en-CA');
  const base = emRecesso ? new Date(`${voltaEm}T12:00:00`) : hoje;
  const diff = (diaSemana - base.getDay() + 7) % 7;
  const proxima = new Date(base);
  proxima.setDate(base.getDate() + diff);
  return { dia: proxima.getDate(), mes: MESES[proxima.getMonth()], emRecesso };
}

// Data real (AAAA-MM-DD) no mesmo formato que `proximaData` devolve — usada
// quando o encontro vem da agenda de verdade em vez do cálculo do dia da semana.
function diaMesDeISO(iso: string, lang: string = 'pt'): { dia: number; mes: string } {
  const MESES = MESES_ABREV[lang] ?? MESES_ABREV.pt;
  const d = new Date(`${iso}T12:00:00`);
  return { dia: d.getDate(), mes: MESES[d.getMonth()] };
}

// ─── Eventos recorrentes (0=Dom,1=Seg,...,6=Sáb) ─────────────────────────────
// "nome"/"local" com sufixo Key são traduzidos via i18n (chaves em home.*);
// endereços e nomes próprios (Zoom, Abbey Square, Peniel Alive) ficam iguais
// em qualquer idioma.
const eventosRecorrentes = [
  { id: 1, nomeKey: 'eventoCultoDominical', diaSemana: 0, horario: '18h', local: 'Abbey Square, Reading', tipo: 'presencial' },
  // Oração e Estudo Bíblico são abertos à igreja inteira, então os links moram
  // aqui mesmo, visíveis para qualquer um — inclusive visitante sem conta.
  // 08/10: a oração passou para TERÇA 21h e o estudo para QUARTA 20h, e o
  // Marcos decidiu que o link do estudo também fica clicável para todos (antes
  // só quem era do grupo via). O mesmo link está em `agenda_eventos` e na
  // `grupo_recorrencias` — se mudar, são três lugares.
  { id: 2, nomeKey: 'eventoSalaDeOracao',    diaSemana: 2, horario: '21h', local: 'Zoom',                  tipo: 'online',
    link: 'https://us02web.zoom.us/j/89123221983?pwd=m6qRFHxC1Qaq6mETTzTrrYdwLXnG41.1' },
  { id: 3, nomeKey: 'eventoEstudoBiblico',   diaSemana: 3, horario: '20h', local: 'Zoom',                  tipo: 'online',
    link: 'https://us02web.zoom.us/j/88370473540?pwd=rWbKlHoav2d5Oxc8pOFaGby5pbdmwR.1' },
  { id: 4, nome: 'Peniel Alive',             diaSemana: 6, horario: '19h', localKey: 'localNasCasas',      tipo: 'jovens'     },
];

// ─── Aviso em destaque na Home ────────────────────────────────────────────────
// Avisos sempre existiram, mas só no sininho e na busca — quem não abrisse o
// sininho nunca via. Marcado como destaque no Admin, o aviso sobe pro topo da
// Home, antes do versículo, que é o primeiro lugar onde o olho cai ao abrir.
// Cada pessoa pode fechar no X: usa o MESMO mecanismo do sininho
// (`dispensarAviso`), então fechar aqui também some de lá, e vice-versa —
// é o mesmo aviso, não faria sentido ter dois estados de "já vi isso".
type AvisoDestaque = { publico?: string | null; apenas_membros?: boolean | null; fixo?: boolean | null; destaque_home?: boolean | null; imagem_url?: string | null; id: string; titulo: string; texto: string; tipo: string;
  cta_texto?: string | null; cta_url?: string | null };

function AvisoDestaqueCard({ aviso, onDispensar, onAbrir }: { aviso: AvisoDestaque; onDispensar: () => void; onAbrir?: () => void }) {
  const { t } = useTranslation();
  const { isDark } = useTheme();
  const C = useMemo(() => paletaHome(isDark), [isDark]);
  const styles = useMemo(() => buildStyles(C), [C]);
  const titulo = useCampoTraduzido(aviso.titulo, 'avisos', aviso.id, 'titulo');
  const texto = useCampoTraduzido(aviso.texto, 'avisos', aviso.id, 'texto');

  // Aviso dos voluntários (30/12/2026): além do card, um alerta na tela, uma
  // vez por aparelho. A espera deixa a tradução chegar.
  const paraEscala = aviso.publico === 'escala' && !!onAbrir;
  const alerta = useRef({ titulo, texto, onAbrir });
  alerta.current = { titulo, texto, onAbrir };
  useEffect(() => {
    if (!paraEscala) return;
    const chave = `@peniel_alerta_aviso_${aviso.id}`;
    const espera = setTimeout(async () => {
      if (await AsyncStorage.getItem(chave)) return;
      await AsyncStorage.setItem(chave, '1');
      Alert.alert(alerta.current.titulo, alerta.current.texto, [
        { text: t('home.alertaDepois'), style: 'cancel' },
        { text: t('home.marcarMeusDias'), onPress: () => alerta.current.onAbrir?.() },
      ]);
    }, 2000);
    return () => clearTimeout(espera);
  }, [aviso.id, paraEscala]);

  return (
    <View style={styles.avisoDestaqueCard}>
      <View style={styles.avisoDestaqueTopo}>
        <Ionicons name="megaphone" size={15} color="#E84B1A" />
        <Text style={styles.avisoDestaqueLabel}>{t('home.avisoImportante')}</Text>
        {!avisoEstaFixo(aviso) && (
          <TouchableOpacity onPress={onDispensar} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="close" size={18} color={C.textMuted} />
          </TouchableOpacity>
        )}
      </View>
      {!!aviso.imagem_url && (
        <Image source={{ uri: aviso.imagem_url }} style={styles.avisoDestaqueImagem} resizeMode="cover" />
      )}
      <Text style={styles.avisoDestaqueTitulo}>{titulo}</Text>
      {!!texto && <Text style={styles.avisoDestaqueTexto}>{texto}</Text>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 8 }}>
        <BotaoAviso avisoId={aviso.id} texto={aviso.cta_texto} url={aviso.cta_url} cor="#E84B1A" />
        {paraEscala && (
          <TouchableOpacity style={[ba.botao, { backgroundColor: '#E84B1A' }]} activeOpacity={0.85} accessibilityRole="button" onPress={onAbrir}>
            <Ionicons name="calendar" size={15} color="#fff" />
            <Text style={ba.botaoTexto}>{t('home.marcarMeusDias')}</Text>
          </TouchableOpacity>
        )}
        {/* Compartilhar (26/12/2026): para quem não está no app. Aviso só
            para membros não sai daqui. */}
        {!aviso.apenas_membros && (
          <TouchableOpacity
            style={[ba.botao, { backgroundColor: '#E84B1A' }]}
            activeOpacity={0.85}
            accessibilityRole="button"
            onPress={() => compartilharAviso({ titulo, texto, link: aviso.cta_url, imagemUrl: aviso.imagem_url })}
          >
            <Ionicons name="share-social" size={15} color="#fff" />
            <Text style={ba.botaoTexto}>{t('common.compartilhar')}</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

// ─── Short em destaque na Home ────────────────────────────────────────────────
// Card largo com a miniatura do vídeo. A miniatura do YouTube é montada só a
// partir do id (sem API, sem chave, sem cota — ver lib/youtube.ts). Instagram
// não permite isso, então cai num card sem imagem, com o ícone da plataforma.
type ShortDestaque = { id: string; titulo: string; url: string; plataforma: string };

function ShortDestaqueCard({ short }: { short: ShortDestaque }) {
  const { t } = useTranslation();
  const { isDark } = useTheme();
  const C = useMemo(() => paletaHome(isDark), [isDark]);
  const styles = useMemo(() => buildStyles(C), [C]);
  const titulo = useCampoTraduzido(short.titulo, 'shorts_videos', short.id, 'titulo');
  const ytId = short.plataforma === 'youtube' ? extractYoutubeId(short.url) : null;

  // A WebView só é montada depois do toque. Deixar o iframe do YouTube
  // carregando toda vez que alguém abre a Home custa rede e bateria de graça
  // — a esmagadora maioria das aberturas não vai tocar o vídeo.
  const [tocando, setTocando] = useState(false);

  // playsinline=1 (+ allowsInlineMediaPlayback na WebView) é o que impede o
  // iOS de sequestrar o vídeo pro player nativo em tela cheia. rel=0 limita
  // os vídeos sugeridos no fim aos do próprio canal.
  const embedUrl = ytId
    ? `https://www.youtube.com/embed/${ytId}?playsinline=1&autoplay=1&rel=0&modestbranding=1`
    : null;

  return (
    <>
      <Text style={styles.secaoTitulo}>{t('home.videoEmDestaque')}</Text>

      {tocando && embedUrl ? (
        <View style={styles.shortPlayerCard}>
          <View style={styles.shortPlayer}>
            <WebView
              source={{ uri: embedUrl }}
              style={{ flex: 1, backgroundColor: '#000' }}
              javaScriptEnabled
              domStorageEnabled
              allowsInlineMediaPlayback
              mediaPlaybackRequiresUserAction={false}
              allowsFullscreenVideo
            />
          </View>
          <View style={styles.shortPlayerRodape}>
            <Text style={[styles.shortTitulo, { flex: 1 }]} numberOfLines={1}>{titulo}</Text>
            <TouchableOpacity onPress={() => setTocando(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="close" size={20} color={C.textMuted} />
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <TouchableOpacity
          style={styles.shortCard}
          activeOpacity={0.85}
          // Sem id do YouTube (short de Instagram, ou link digitado errado) não
          // há player pra embutir — aí o comportamento antigo, abrir fora.
          onPress={() => (embedUrl ? setTocando(true) : Linking.openURL(short.url))}
        >
          {ytId ? (
            <View style={styles.shortThumbWrap}>
              <Image source={{ uri: youtubeThumbnail(ytId) }} style={styles.shortThumb} resizeMode="cover" />
              <View style={styles.shortPlay}>
                <Ionicons name="play" size={22} color="#fff" />
              </View>
            </View>
          ) : (
            <View style={[styles.shortThumbWrap, styles.shortThumbVazia]}>
              <Ionicons
                name={short.plataforma === 'instagram' ? 'logo-instagram' : 'logo-youtube'}
                size={34}
                color={short.plataforma === 'instagram' ? '#E1306C' : '#FF0000'}
              />
            </View>
          )}
          <View style={styles.shortInfo}>
            <Text style={styles.shortTitulo} numberOfLines={2}>{titulo}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Ionicons
                name={short.plataforma === 'instagram' ? 'logo-instagram' : 'logo-youtube'}
                size={13}
                color={C.textMuted}
              />
              <Text style={styles.eventoMetaTexto}>{t('home.tocarParaAssistir')}</Text>
            </View>
          </View>
          <Ionicons name="chevron-forward" size={18} color={C.textMuted} style={{ marginRight: 12 }} />
        </TouchableOpacity>
      )}
    </>
  );
}

// ─── Destaque na Home ─────────────────────────────────────────────────────────
// O card grande de chamada de ação da Home. Antes era um bloco fixo escrito à
// mão no JSX (Camping Peniel 2026, com data e link no código), o que fazia a
// Home ignorar completamente a Agenda — apagar o evento no Admin não tirava
// nada daqui. Agora ele vem da própria tabela `agenda_eventos`: o evento
// marcado como "Destaque na Home" no Painel Admin aparece neste card, e
// desmarcar tira da Home sem apagar nada da Agenda.
type DestaqueHome = {
  id: string; nome: string; descricao: string | null; cor: string | null;
  data: string | null; recorrente: boolean; dia_semana: number | null;
  horario: string; cta_texto: string | null; cta_url: string | null;
  imagem_url: string | null; local?: string | null; map_url?: string | null;
};

function DestaqueHomeCard({ evento, onAbrirAgenda, onInscrever }: { evento: DestaqueHome; onAbrirAgenda: () => void; onInscrever?: () => void }) {
  const { t, i18n } = useTranslation();
  const { isDark } = useTheme();
  const C = useMemo(() => paletaHome(isDark), [isDark]);
  const styles = useMemo(() => buildStyles(C), [C]);
  // Nome e descrição são digitados em português pelo admin — traduzidos aqui
  // pelo mesmo mecanismo já usado na Agenda e no card de Devocional.
  const nome = useCampoTraduzido(evento.nome, 'agenda_eventos', evento.id, 'nome');
  const descricao = useCampoTraduzido(evento.descricao ?? '', 'agenda_eventos', evento.id, 'descricao');
  const ctaTexto = useCampoTraduzido(evento.cta_texto ?? '', 'agenda_eventos', evento.id, 'cta_texto');
  const cor = evento.cor ?? '#E84B1A';

  // Evento com data marcada mostra a data cheia; recorrente mostra a próxima
  // ocorrência (mesma conta da lista de "Próximos eventos" logo acima).
  const MESES_LONGOS = t('agenda.mesesLongos', { returnObjects: true }) as string[];
  const DE = t('agenda.dataDe');
  let dataLabel = evento.horario;
  if (!evento.recorrente && evento.data) {
    const d = new Date(`${evento.data}T12:00:00`);
    const dataStr = (evento as any).data_fim
      ? intervaloDeDatas(evento.data, (evento as any).data_fim, MESES_LONGOS, DE)
      : `${d.getDate()} ${DE} ${MESES_LONGOS[d.getMonth()]} ${DE} ${d.getFullYear()}`;
    dataLabel = evento.horario ? `${dataStr} · ${evento.horario}` : dataStr;
  } else if (evento.recorrente && evento.dia_semana !== null) {
    const prox = proximaData(evento.dia_semana, i18n.language);
    dataLabel = `${prox.dia} ${prox.mes} · ${evento.horario}`;
  }

  // Tocar no card (23/10): abre as opcoes — compartilhar como convite e,
  // depois, o link do evento (ou a Agenda, se nao tiver link).
  const convidar = () => compartilharEvento({
    nome, quando: dataLabel, local: evento.local, descricao,
    link: evento.cta_url, mapaUrl: evento.map_url, imagemUrl: evento.imagem_url,
  });
  const abrirLink = () => { if (evento.cta_url) Linking.openURL(evento.cta_url); else onAbrirAgenda(); };
  // Evento com inscrição ligada (11/11/2026): o toque abre a página do evento.
  const abrir = () => onInscrever ? onInscrever() : Alert.alert(nome, undefined, [
    { text: t('convite.compartilhar'), onPress: convidar },
    { text: evento.cta_url ? (ctaTexto || t('convite.saibaMais')) : t('convite.verNaAgenda'), onPress: abrirLink },
    { text: t('common.cancelar'), style: 'cancel' },
  ]);

  return (
    <TouchableOpacity style={evento.imagem_url ? styles.especialCardComImagem : styles.especialCard} activeOpacity={0.85} onPress={abrir}>
      {!!evento.imagem_url && (
        <Image source={{ uri: evento.imagem_url }} style={styles.especialImagem} resizeMode="cover" />
      )}
      <View style={evento.imagem_url ? styles.especialLinha : { flex: 1, flexDirection: 'row', alignItems: 'center' }}>
      <View style={[styles.especialCorFaixa, { backgroundColor: cor }]} />
      <View style={styles.especialCorpo}>
        {/* Nome a esquerda e "Compartilhar convite" na mesma linha, encostado
            na borda direita, logo abaixo da imagem (pedido do Marcos, 23/10). */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={[styles.especialNome, { flex: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>{nome}</Text>
          <TouchableOpacity
            onPress={convidar}
            hitSlop={8}
            accessibilityRole="button"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 16, backgroundColor: cor, borderWidth: isDark ? 1 : 0, borderColor: 'rgba(255,255,255,0.35)' }}
          >
            {/* Botao cheio (21/12): com a cor do evento so no texto, um evento
                azul-marinho deixava o botao invisivel no modo noite. */}
            <Ionicons name="share-social" size={14} color="#fff" />
            <Text style={{ fontSize: 12, fontWeight: '700', color: '#fff' }}>{t('common.compartilhar')}</Text>
          </TouchableOpacity>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <Ionicons name="calendar-outline" size={13} color={C.textMuted} />
          <Text style={styles.eventoMetaTexto}>{dataLabel}</Text>
        </View>
        {!!descricao && <Text style={styles.especialDesc}>{descricao}</Text>}
        {!!onInscrever && (
          <View style={[styles.especialCta, { backgroundColor: cor, flexDirection: 'row', alignItems: 'center', gap: 6 }]}>
            <Ionicons name="ticket-outline" size={14} color="#fff" />
            <Text style={styles.especialCtaTexto}>{t('eventos.inscreverSe')}</Text>
          </View>
        )}
        {!!ctaTexto && !onInscrever && (
          <View style={[styles.especialCta, { backgroundColor: cor }]}>
            <Text style={styles.especialCtaTexto}>{ctaTexto}</Text>
          </View>
        )}
      </View>
      </View>
    </TouchableOpacity>
  );
}


// Rótulo do dia nos "Próximos eventos" (0 = domingo … 6 = sábado). Antes era
// uma cadeia de ifs que só conhecia domingo, terça, quarta e sexta — qualquer
// outro dia (segunda, quinta) caía em "Sábado".
const DIAS_DA_SEMANA = ['diaDomingo', 'diaSegunda', 'diaTerca', 'diaQuarta', 'diaQuinta', 'diaSexta', 'diaSabado'];

export default function HomeScreen({ navigation, route }: { navigation?: any; route?: any }) {
  const { t, i18n } = useTranslation();
  const { user, isLoggedIn } = useAuth();
  const { ehMembro, ehAdmin, carregando: carregandoPapel } = useAcesso();
  const { isDark } = useTheme();
  const C = useMemo(() => paletaHome(isDark), [isDark]);
  const styles = useMemo(() => buildStyles(C), [C]);

  // A aba "Membros" só existe pra quem é membro (ver App.tsx). Os atalhos da
  // Home que apontavam direto pra ela ficariam mortos para todo mundo — agora
  // levam ao caminho certo: login pra quem não tem conta, ativação de membro
  // pra quem tem conta mas ainda não é membro.
  const abrirAreaMembro = (params?: any) => {
    // Enquanto o papel não chega do servidor, `ehMembro` é false — e sem esta
    // guarda um membro que tocasse em "Grupos" nos primeiros segundos depois
    // de abrir o app era mandado para a tela de "digite seu código de convite".
    if (carregandoPapel) return;
    if (ehMembro) { navigation?.navigate('Membros', params); return; }
    navigation?.navigate(isLoggedIn ? 'AtivarMembro' : 'Auth');
  };
  const { aniversariantes: todayBirthdays, mensagemIgreja, meuParabens } = useAniversarioHoje();
  useNotifications(user?.id);

  // Animação pisca do botão LIVE
  const blink = useRef(new Animated.Value(1)).current;

  // ── Detecção automática de LIVE ───────────────────────────────────────────
  const [isLive, setIsLive] = useState(false);
  const [liveTitle, setLiveTitle] = useState('Peniel Church — YouTube');
  const [liveVideoId, setLiveVideoId] = useState<string | null>(null);

  useEffect(() => {
    // Detecção em `lib/youtubeCanal.ts` — lá está o porquê de cada passo
    // (o /live parou de redirecionar e a busca da API estourava a cota).
    //
    // `estaAoVivo` espelha o state fora do React, pra decidir a cadência da
    // rede de segurança sem cair em closure desatualizada (o efeito roda uma vez).
    let estaAoVivo = false;
    let cancelado = false;

    const aplicar = (r: LiveAtual | null) => {
      if (cancelado) return;
      estaAoVivo = !!r;
      setIsLive(!!r);
      setLiveVideoId(r?.videoId ?? null);
      if (r?.titulo) setLiveTitle(r.titulo);
    };

    let ciclo = 0;
    const checkLive = async () => {
      ciclo++;
      const semCota = await liveSemCota();
      if (semCota !== undefined) {
        aplicar(semCota);
        // Ainda "não está ao vivo"? Confirma pela API a cada ~4,5 min — é
        // quando um falso-negativo importa. Custa 1–2 unidades, não 100.
        if (!semCota && ciclo % 3 === 0) {
          const api = await liveComApi();
          if (api) aplicar(api);
        }
        return;
      }
      // Não deu para saber pela página: a API decide. Se ela também não
      // souber, mantém o último estado.
      const api = await liveComApi();
      if (api !== undefined) aplicar(api);
    };

    checkLive();
    // A cada 90 s — a checagem principal não gasta cota.
    const interval = setInterval(checkLive, 90 * 1000);
    return () => { cancelado = true; clearInterval(interval); };
  }, []);
  useEffect(() => {
    if (!isLive) return;
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(blink, { toValue: 0.2, duration: 600, useNativeDriver: true }),
        Animated.timing(blink, { toValue: 1,   duration: 600, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [isLive]);


  // ── Tradução ao vivo do culto (Azure Speech, ver traducao_ao_vivo) ────────
  // Só mostra o botão de entrada quando há uma sessão ativa — o serviço no
  // Mac mini marca `ativa = true`/`false` no início/fim do culto com tradução.
  const [traducaoAtiva, setTraducaoAtiva] = useState(false);
  useEffect(() => {
    let ativo = true;
    supabase.from('traducao_ao_vivo').select('ativa').eq('id', 1).maybeSingle().then(({ data }) => {
      if (ativo) setTraducaoAtiva(!!data?.ativa);
    });
    const canal = supabase
      .channel(`traducao-status-home-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'traducao_ao_vivo' }, (payload) => {
        setTraducaoAtiva(!!(payload.new as { ativa?: boolean } | null)?.ativa);
      })
      .subscribe();
    return () => { ativo = false; supabase.removeChannel(canal); };
  }, []);

  // ── Devocional em destaque (publicado pelo Admin) ─────────────────────────
  const [devocional, setDevocional] = useState<{ id: string; titulo: string; versiculo: string; referencia: string; texto: string; data: string; imagem_url: string | null; serie_id?: string | null; ordem_na_serie?: number | null } | null>(null);
  const [devocionalAberto, setDevocionalAberto] = useState(false);
  const devocionalTituloTraduzido = useCampoTraduzido(devocional?.titulo, 'devocionais', devocional?.id, 'titulo');
  const devocionalVersiculoTraduzido = useCampoTraduzido(devocional?.versiculo, 'devocionais', devocional?.id, 'versiculo');
  const devocionalReferenciaTraduzida = useCampoTraduzido(devocional?.referencia, 'devocionais', devocional?.id, 'referencia');
  const devocionalTextoTraduzido = useCampoTraduzido(devocional?.texto, 'devocionais', devocional?.id, 'texto');
  // "Novo" nas primeiras 36 horas — os devocionais saem às 6h, seg/qua/sex.
  const devocionalSerie = useSerie(devocional?.serie_id);
  const devocionalNovo = !!devocional?.data && Date.now() - new Date(devocional.data).getTime() < 36 * 3600 * 1000;

  // useFocusEffect (não useEffect simples) — assim o card sempre mostra o
  // devocional mais recente ao voltar pra Home, mesmo se o admin publicou um
  // novo enquanto a aba já estava montada (a Home não desmonta ao trocar de
  // aba, então um useEffect com [] só rodaria de novo se o app reabrisse).
  useFocusEffect(
    useCallback(() => {
      supabase
        .from('devocionais')
        .select('id, titulo, versiculo, referencia, texto, data, imagem_url, serie_id, ordem_na_serie')
        .is('grupo', null)
        .order('data', { ascending: false })
        .limit(1)
        .maybeSingle()
        .then(({ data }) => { setDevocional((data as any) ?? null); });
    }, [])
  );

  // ── Mensagem de domingo em destaque (blog) ────────────────────────────────
  const [mensagem, setMensagem] = useState<Mensagem | null>(null);
  const [mensagemAberta, setMensagemAberta] = useState(false);
  const mensagemTituloTraduzido = useCampoTraduzido(mensagem?.titulo, 'mensagens', mensagem?.id, 'titulo');
  const mensagemResumoTraduzido = useCampoTraduzido(mensagem?.resumo, 'mensagens', mensagem?.id, 'resumo');

  useFocusEffect(
    useCallback(() => {
      supabase
        .from('mensagens')
        .select('id, titulo, resumo, conteudo, imagem_url, autor, data')
        .order('data', { ascending: false })
        .limit(1)
        .maybeSingle()
        .then(({ data }) => { setMensagem((data as Mensagem) ?? null); });
    }, [])
  );

  // ── Aviso em destaque na Home ─────────────────────────────────────────────
  // Depois de achar o aviso, ainda filtra pelos dispensados: se a pessoa já
  // fechou esse aviso (aqui ou no sininho), ele não volta.
  const [avisoDestaque, setAvisoDestaque] = useState<AvisoDestaque | null>(null);

  // O Estudo Bíblico deixou de ser data fixa no código: a agenda dele se gera
  // sozinha em `grupo_eventos` (migração 20260915190000), e o card da Home
  // passa a mostrar a data e o horário de verdade.
  //
  // POR QUE UMA RPC E NÃO UM SELECT: `grupo_eventos` é fechado por
  // `tem_acesso_grupo`. Lendo direto, o card SUMIRIA para visitante e para
  // quem ainda não é do grupo — exatamente quem o card existe para alcançar.
  // A função devolve só data e horário, nada de título nem de link.
  //
  // Falhando (sem rede, função ainda não aplicada), `proximoEstudo` fica nulo
  // e o card cai no valor fixo de sempre. Nunca some da tela.
  const [proximoEstudo, setProximoEstudo] = useState<{ data: string; horario: string } | null>(null);

  // Recesso (19/12/2026): `agenda_eventos.volta_em` diz quando um recorrente
  // volta. Guardado por dia da semana (culto, oração, estudo, Alive).
  const [voltaEmPorDia, setVoltaEmPorDia] = useState<Record<number, string>>({});
  useFocusEffect(
    useCallback(() => {
      let cancelado = false;
      supabase.from('agenda_eventos').select('dia_semana, volta_em')
        .eq('recorrente', true).not('volta_em', 'is', null)
        .then(({ data }) => {
          if (cancelado) return;
          const mapa: Record<number, string> = {};
          ((data ?? []) as any[]).forEach(r => { if (r.dia_semana !== null) mapa[r.dia_semana] = r.volta_em; });
          setVoltaEmPorDia(mapa);
        });
      return () => { cancelado = true; };
    }, [])
  );

  useFocusEffect(
    useCallback(() => {
      let cancelado = false;
      supabase.rpc('proximo_encontro_publico', { p_grupo: 'estudo_biblico' })
        .then(({ data }) => {
          if (cancelado) return;
          const linha = (data ?? [])[0] as any;
          setProximoEstudo(linha ? { data: linha.data, horario: linha.horario } : null);
        });
      return () => { cancelado = true; };
    }, [])
  );

  useFocusEffect(
    useCallback(() => {
      let cancelado = false;
      (async () => {
        const { data } = await supabase
          .from('avisos')
          .select('id, titulo, texto, tipo, cta_texto, cta_url, imagem_url, fixo, destaque_home, apenas_membros, publico')
          .eq('destaque_home', true)
          .limit(1)
          .maybeSingle();
        if (cancelado) return;
        if (!data) { setAvisoDestaque(null); return; }
        const dispensados = await getIdsDispensados(user?.id);
        if (cancelado) return;
        setAvisoDestaque(!avisoEstaFixo(data as AvisoDestaque) && dispensados.includes((data as any).id) ? null : (data as AvisoDestaque));
      })();
      return () => { cancelado = true; };
    }, [user?.id])
  );

  const dispensarAvisoDestaque = async () => {
    if (!avisoDestaque) return;
    const id = avisoDestaque.id;
    setAvisoDestaque(null); // some na hora; a gravação vai atrás
    await dispensarAviso(id, user?.id);
  };

  // ── Short em destaque na Home ─────────────────────────────────────────────
  const [shortDestaque, setShortDestaque] = useState<ShortDestaque | null>(null);

  useFocusEffect(
    useCallback(() => {
      supabase
        .from('shorts_videos')
        .select('id, titulo, url, plataforma')
        .eq('destaque_home', true)
        .limit(1)
        .maybeSingle()
        .then(({ data }) => { setShortDestaque((data as ShortDestaque) ?? null); });
    }, [])
  );

  // ── Evento em destaque na Home (vindo da Agenda) ──────────────────────────
  // useFocusEffect (não useEffect) pelo mesmo motivo do Devocional: a Home não
  // desmonta ao trocar de aba, então sem isso trocar o destaque no Admin só
  // apareceria depois de fechar e reabrir o app.
  const [destaque, setDestaque] = useState<DestaqueHome | null>(null);

  useFocusEffect(
    useCallback(() => {
      supabase
        .from('agenda_eventos')
        .select('id, nome, descricao, cor, data, data_fim, recorrente, dia_semana, horario, cta_texto, cta_url, imagem_url, local, map_url')
        .eq('destaque_home', true)
        .limit(1)
        .maybeSingle()
        .then(({ data }) => { setDestaque((data as DestaqueHome) ?? null); });
    }, [])
  );

  // ── Evento em destaque com inscrição ligada (11/11/2026) ──────────────────
  const [destaqueComInscricao, setDestaqueComInscricao] = useState(false);
  useEffect(() => {
    const id = (destaque as any)?.id as string | undefined;
    if (!id || !isLoggedIn) { setDestaqueComInscricao(false); return; }
    supabase.from('evento_inscricao_config').select('ativa').eq('evento_id', id).maybeSingle()
      .then(({ data }) => setDestaqueComInscricao(!!(data as any)?.ativa));
  }, [(destaque as any)?.id, isLoggedIn]);

  // ── Conversas privadas: contador do ícone 💬 ──────────────────────────────
  const [conversasNaoLidasN, setConversasNaoLidasN] = useState(0);
  useFocusEffect(useCallback(() => {
    if (!isLoggedIn || !ehMembro) { setConversasNaoLidasN(0); return; }
    let vivo = true;
    conversasNaoLidas().then(n => { if (vivo) setConversasNaoLidasN(n); });
    return () => { vivo = false; };
  }, [isLoggedIn, ehMembro]));
  useEffect(() => {
    if (!isLoggedIn || !ehMembro) return;
    const canal = supabase
      .channel(`home_conversas-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'conversa_mensagens' }, () => {
        conversasNaoLidas().then(setConversasNaoLidasN);
      })
      .subscribe();
    return () => { supabase.removeChannel(canal); };
  }, [isLoggedIn, ehMembro]);

  // ── Notificações (sininho) ────────────────────────────────────────────────
  const [notifModalVisible, setNotifModalVisible] = useState(false);
  const [notifAvisos, setNotifAvisos] = useState<AvisoResult[]>([]);
  const [notifLoading, setNotifLoading] = useState(false);
  const [notifDismissedIds, setNotifDismissedIds] = useState<string[]>([]);
  const [notifNaoLidas, setNotifNaoLidas] = useState(0);

  // Sem filtro de grupo aqui de propósito: a RLS de `avisos` já mistura os
  // avisos gerais com os do(s) grupo(s) de que o usuário é membro/líder —
  // aparecem juntos no sininho, mas só quem tem acesso ao grupo vê os dele.
  // "Não lida" é contado localmente (AsyncStorage) comparando com a última
  // vez que o sininho foi aberto — não existe coluna "lida" no banco porque
  // avisos são um mural compartilhado, não uma caixa de entrada por usuário.
  //
  // O sininho começa NA DATA DO CADASTRO: quem cria conta hoje não recebe o
  // histórico de avisos dos meses anteriores caindo de uma vez na primeira
  // vez que abre o app. `user.created_at` é o instante em que a conta nasceu
  // (o mesmo que cria a linha em `profiles`). Sem conta não há data de
  // cadastro — aí a lista é a de sempre.
  const desdeCadastro = (user as any)?.created_at as string | undefined;

  const buscarAvisosDoSininho = useCallback(() => {
    let q = supabase.from('avisos').select('*').order('created_at', { ascending: false }).limit(10);
    if (desdeCadastro) q = q.gte('created_at', desdeCadastro);
    return q;
  }, [desdeCadastro]);

  useEffect(() => {
    (async () => {
      const [dismissed, ultimaVisita, { data }] = await Promise.all([
        getIdsDispensados(user?.id),
        getUltimaVisita(),
        buscarAvisosDoSininho(),
      ]);
      setNotifDismissedIds(dismissed);
      const lista = ((data as AvisoResult[]) ?? []).filter(a => avisoEstaFixo(a) || !dismissed.includes(a.id));
      setNotifAvisos(lista);
      const naoLidas = ultimaVisita
        ? lista.filter(a => new Date(a.data).getTime() > new Date(ultimaVisita).getTime()).length
        : lista.length;
      setNotifNaoLidas(naoLidas);
    })();
  }, [user?.id, buscarAvisosDoSininho]);

  const abrirNotificacoes = () => {
    setNotifModalVisible(true);
    setNotifLoading(true);
    buscarAvisosDoSininho()
      .then(({ data }) => {
        const lista = ((data as AvisoResult[]) ?? []).filter(a => avisoEstaFixo(a) || !notifDismissedIds.includes(a.id));
        setNotifAvisos(lista);
        setNotifLoading(false);
        setNotifNaoLidas(0);
        marcarComoVistoAgora();
      });
  };

  // Toque numa notificação cujo destino é o mural (aviso geral, ou conteúdo
  // de grupo para quem já não tem acesso) — ver lib/destinoNotificacao.ts.
  // O parâmetro é CONSUMIDO na hora: sem isso, qualquer volta para a Home
  // dentro da mesma sessão reabriria o sininho sozinho, porque o parâmetro
  // continuaria na rota.
  useEffect(() => {
    if (!route?.params?.abrirSininho) return;
    navigation?.setParams?.({ abrirSininho: undefined });
    abrirNotificacoes();
  }, [route?.params?.abrirSininho]);

    // Toque no push do Chat da Igreja: abre a janela do chat no cartão.
  const [abrirChatIgreja, setAbrirChatIgreja] = useState(0);
  useEffect(() => {
    const pedido = route?.params?.abrirChatIgreja;
    if (!pedido) return;
    navigation?.setParams?.({ abrirChatIgreja: undefined });
    setAbrirChatIgreja(pedido);
  }, [route?.params?.abrirChatIgreja]);

  // Felicitar do banner de aniversário: abre o Chat da Igreja com a
  // mensagem de parabéns já no campo de digitar (antes ia para o WhatsApp).
  const [textoChatIgreja, setTextoChatIgreja] = useState<{ texto: string; chave: number } | null>(null);
  const felicitarNoChat = (member: { nome: string }) => {
    setTextoChatIgreja({
      texto: `🎂 Feliz aniversário, ${member.nome}! Que Deus abençoe mais um ano da sua vida! 🙏✨`,
      chave: Date.now(),
    });
  };

  // dispensarAviso salva no Supabase (por conta, permanente entre
  // reinstalações) quando a pessoa está logada, além de local — ver
  // lib/notificacoesLidas.ts.
  const abrirDestinoDoAviso = (destino: Destino) => {
    if (destino.url) {
      Linking.openURL(destino.url).catch(() => Alert.alert(t('common.erro'), t('home.erroAbrirLink')));
      return;
    }
    setNotifModalVisible(false);
    // Daqui de dentro das abas, a rota é a aba de destino (ex.: Membros).
    const p = destino.params;
    if (destino.nome === 'MainTabs' && p?.screen) navigation?.navigate(p.screen, p.params);
    else navigation?.navigate(destino.nome, p);
  };

  const removerNotificacao = async (id: string) => {
    setNotifAvisos(prev => prev.filter(a => a.id !== id));
    const novos = await dispensarAviso(id, user?.id);
    setNotifDismissedIds(novos);
  };

  // Ao vivo: abre a transmissão direto (no app do YouTube, se instalado), não
  // a lista de lives do canal.
  const openYouTube = () => Linking.openURL(
    isLive ? (liveVideoId ? urlDoVideo(liveVideoId) : YOUTUBE_LIVES_URL) : YOUTUBE_CANAL_URL,
  );
  const openWhatsApp = (msg = '') => {
    const url = `https://wa.me/${WHATSAPP_NUMBER}${msg ? `?text=${encodeURIComponent(msg)}` : ''}`;
    Linking.openURL(url).catch(() => Alert.alert(t('common.erro'), t('grupos.erroWhatsapp')));
  };

  // Versículo do dia no idioma atual do app (Perfil > Idioma).
  // Hook, não constante de módulo: a tela monta uma vez só e o app fica
  // dias aberto em segundo plano — como constante, quem não fecha o app
  // continuaria vendo o versículo de ontem.
  const VERSICULO_DIA_RAW = useVersiculoDoDia();
  const LIVRO_VERSICULO_DIA = useMemo(() => resolverLivroDoVersiculo(VERSICULO_DIA_RAW.ref), [VERSICULO_DIA_RAW.ref]);
  const versiculoTexto = getTextoVersiculo(VERSICULO_DIA_RAW, i18n.language);
  const versiculoRef = getReferenciaVersiculo(VERSICULO_DIA_RAW, i18n.language);
  const versiculoVersaoIdioma = getVersaoVersiculo(i18n.language, VERSICULO_DIA_RAW);

  const [salvandoVersiculo, setSalvandoVersiculo] = useState(false);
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

  // Calcula datas dos próximos eventos
  const eventos = eventosRecorrentes.map(e => {
    // Só o Estudo Bíblico (id 3) tem agenda de verdade por enquanto. Os outros
    // três continuam calculados pelo dia da semana — culto, oração e Alive não
    // têm onde morar no banco ainda.
    const real = e.id === 3 && proximoEstudo ? proximoEstudo : null;
    const voltaEm = voltaEmPorDia[e.diaSemana];
    const calculada = proximaData(e.diaSemana, i18n.language, voltaEm);
    const quando = real
      ? diaMesDeISO(real.data, i18n.language)
      : { dia: calculada.dia, mes: calculada.mes };
    // Data local, não `toISOString` (UTC): entre 0h e 1h no horário de verão
    // britânico o UTC ainda é ontem, e o selo "Hoje" sumia do estudo.
    const agora = new Date();
    const hojeISO = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-${String(agora.getDate()).padStart(2, '0')}`;
    return {
      ...e,
      ...quando,
      horario: real ? real.horario : e.horario,
      hoje: real ? real.data === hojeISO : !calculada.emRecesso && e.diaSemana === new Date().getDay(),
    };
  });

  const tagStyle = (tipo: string) => ({
    bg: tipo === 'presencial' ? '#EEEDFE' : tipo === 'online' ? '#E1F5EE' : tipo === 'jovens' ? '#F3E8FF' : tipo === 'externo' ? '#FFEDE3' : '#FEF6DC',
    text: tipo === 'presencial' ? '#534AB7' : tipo === 'online' ? '#085041' : tipo === 'jovens' ? '#6C3DE8' : tipo === 'externo' ? '#B4380B' : '#633806',
    label: tipo === 'presencial' ? t('grupos.tagPresencial') : tipo === 'online' ? t('grupos.tagOnline') : tipo === 'jovens' ? t('home.tagJovens') : tipo === 'externo' ? t('grupos.tagExterno') : t('grupos.tagCasa'),
  });

  // Antes de qualquer `return` condicional: hook que roda às vezes quebra a
  // ordem dos hooks. `paddingTop` fixo em 55 sobrava em aparelho sem entalhe
  // e faltava nos iPhone mais novos.
  const insets = useSafeAreaInsets();

  // Bloco Ao vivo + Traducao: vai para o topo da Home so durante o ao vivo.
  const blocoAoVivo = (
    <>
        {/* ── Tradução ao vivo (só aparece com sessão ativa) ─────────────────── */}
        {/* Texto fixo em inglês de propósito (não usa t()): quem procura esse botão é
            justamente quem não fala português, então precisa ler em inglês mesmo
            que o app esteja em pt-BR. */}
        {traducaoAtiva && (
          <TouchableOpacity
            style={styles.verTraducaoAoVivo}
            activeOpacity={0.85}
            onPress={() => navigation?.navigate('TraducaoAoVivo')}
          >
            <Ionicons name="headset" size={16} color="#fff" />
            <Text style={styles.verTraducaoAoVivoTexto}>Live translation available</Text>
            <Ionicons name="arrow-forward" size={14} color="#fff" />
          </TouchableOpacity>
        )}

        {/* ── Ao vivo ──────────────────────────────────────────────────────── */}
        <View style={styles.secaoHeader}>
          <Text style={styles.secaoTitulo}>{t('home.aoVivoAgora')}</Text>
          {isLive ? (
            <Animated.View style={[styles.liveBadge, { opacity: blink }]}>
              <View style={styles.livePonto} />
              <Text style={styles.liveTexto}>{t('home.live')}</Text>
            </Animated.View>
          ) : (
            <View style={[styles.liveBadge, { backgroundColor: '#555' }]}>
              <Text style={[styles.liveTexto, { color: '#ccc' }]}>OFF</Text>
            </View>
          )}
        </View>

        <TouchableOpacity style={[styles.liveCard, isLive && styles.liveCardAtivo]} onPress={openYouTube} activeOpacity={0.8}>
          <View style={[styles.liveThumb, isLive && { backgroundColor: '#C0392B' }]}>
            <Ionicons name="logo-youtube" size={28} color={isLive ? '#fff' : '#E84B1A'} />
          </View>
          <View style={styles.liveInfo}>
            <Text style={styles.liveNome}>
              {isLive ? `🔴 ${liveTitle}` : 'Peniel Church — YouTube'}
            </Text>
            <Text style={styles.liveMeta}>
              {isLive ? t('home.tocarParaAssistir') : t('home.tocarParaVerCanal')}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={C.textMuted} />
        </TouchableOpacity>
    </>
  );

  return (
    <View style={styles.container}>

      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <View style={styles.headerEsquerda}>
          <Image source={require('../assets/peniel-logo.png')} style={styles.logo} />
          <View>
            <Text style={styles.headerSub}>{t('home.bemVindo')}</Text>
            <Text style={styles.headerTitulo}>{t('home.nomeIgreja')}</Text>
          </View>
        </View>
        <View style={styles.headerIcones}>
          {isLoggedIn && ehMembro && (
            // Conversas privadas + Chat da Igreja (11/11/2026).
            <TouchableOpacity style={styles.iconeBtn} onPress={() => navigation?.navigate('Conversas')} accessibilityLabel={t('conversas.titulo')}>
              <Ionicons name="chatbubbles" size={ICONE_HEADER} color={VERDE_HEADER} />
              {conversasNaoLidasN > 0 && (
                <View style={styles.notifBadge}>
                  <Text style={styles.notifBadgeText}>{conversasNaoLidasN > 9 ? '9+' : conversasNaoLidasN}</Text>
                </View>
              )}
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.iconeBtn} onPress={abrirNotificacoes}>
            <Ionicons name="notifications" size={ICONE_HEADER} color="#fff" />
            {notifNaoLidas > 0 && (
              <View style={styles.notifBadge}>
                <Text style={styles.notifBadgeText}>{notifNaoLidas > 9 ? '9+' : notifNaoLidas}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} style={styles.scroll}>

        {/* ── Aviso importante (marcado no Admin) ──────────────────────────── */}
        {avisoDestaque && (
          <AvisoDestaqueCard
            aviso={avisoDestaque}
            onDispensar={dispensarAvisoDestaque}
            onAbrir={avisoDestaque.publico === 'escala' && ehMembro ? () => navigation?.navigate('Membros', { screen: 'Escalas' }) : undefined}
          />
        )}

        {/* ── Ao vivo no topo durante o culto (pedido do Marcos, 23/10): quem
            abre o app no domingo ve a transmissao e a traducao logo de cara.
            Fora do ao vivo o bloco volta ao lugar de sempre, mais abaixo. ── */}
        {isLive && blocoAoVivo}

        {/* ── Banner aniversário ───────────────────────────────────────────── */}
        {isLoggedIn && todayBirthdays.length > 0 && (
          <BirthdayBanner
            birthdays={todayBirthdays}
            mensagem={mensagemIgreja}
            onFelicitar={ehMembro && !!user?.id ? felicitarNoChat : undefined}
          />
        )}

        {/* ── Parabéns do visitante (só ele vê, no dia dele) ──────────────── */}
        {isLoggedIn && !!meuParabens && (
          <View style={{ backgroundColor: '#1A1740', borderRadius: 16, marginBottom: 16, padding: 16, borderWidth: 1, borderColor: 'rgba(245,200,66,0.3)' }}>
            <Text style={{ fontSize: 28, marginBottom: 6 }}>🎂</Text>
            <Text style={{ fontSize: 16, fontWeight: '800', color: '#F5C842', marginBottom: 6 }}>Feliz aniversário!</Text>
            <Text style={{ fontSize: 14, lineHeight: 20, color: 'rgba(255,255,255,0.9)' }}>{meuParabens}</Text>
          </View>
        )}

        {/* ── Notificações desligadas (lembrete discreto) ───────────────────── */}
        {isLoggedIn && <CartaoNotificacoes userId={user?.id} cores={C} />}

        {/* ── Chat da Igreja (só membros) ──────────────────────────────────── */}
        {isLoggedIn && ehMembro && !!user?.id && (
          <ChatGeralCard userId={user.id} ehAdmin={ehAdmin} cores={C} abrirAgora={abrirChatIgreja} textoPronto={textoChatIgreja} />
        )}

        {/* ── Evento em destaque (marcado no Admin, some quando desmarcado) ─
            Logo abaixo do chat (pedido do Marcos, 23/10): no fim da Home quase
            ninguem via o evento sem rolar a tela. */}
        {destaque && (
          <DestaqueHomeCard
            evento={destaque}
            onAbrirAgenda={() => navigation?.navigate('Agenda')}
            onInscrever={destaqueComInscricao ? () => navigation?.navigate('Evento', { id: destaque.id }) : undefined}
          />
        )}

        {/* ── Versículo do dia ─────────────────────────────────────────────── */}
        <View style={styles.versiculo}>
          <Text style={styles.versiculoLabel}>{t('home.versiculoDoDia')}</Text>
          <Text style={styles.versiculoTexto}>"{versiculoTexto}"</Text>
          <View style={styles.versiculoRefRow}>
            <Text style={styles.versiculoRef}>{versiculoRef} - {versiculoVersaoIdioma}</Text>
            {!!LIVRO_VERSICULO_DIA && (
              <TouchableOpacity
                style={styles.versiculoLerCapBtn}
                onPress={() => navigation?.navigate('Biblia', { livroSlug: LIVRO_VERSICULO_DIA.slug, capitulo: LIVRO_VERSICULO_DIA.capitulo })}
              >
                <Text style={styles.versiculoLerCapTexto}>{t('home.lerCapituloInteiro')}</Text>
                <Ionicons name="chevron-forward" size={12} color="#F5C842" />
              </TouchableOpacity>
            )}
          </View>
          <View style={styles.versiculoBtns}>
            <TouchableOpacity style={styles.versiculoBtn} onPress={() => {
              const { Share } = require('react-native');
              Share.share({ message: `"${versiculoTexto}"\n\n— ${versiculoRef} - ${versiculoVersaoIdioma}\n\n${linhaCompartilharApp()}` });
            }}>
              <Ionicons name="share-outline" size={14} color="rgba(255,255,255,0.7)" />
              <Text style={styles.versiculoBtnTexto}>{t('common.compartilhar')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.versiculoBtnDourado} onPress={handleSalvarVersiculo} disabled={salvandoVersiculo}>
              <Ionicons name="bookmark-outline" size={14} color="#F5C842" />
              <Text style={styles.versiculoBtnDouradoTexto}>{salvandoVersiculo ? t('common.salvando') : t('common.salvar')}</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* ── Devocional em destaque ───────────────────────────────────────── */}
        {devocional && (
          <TouchableOpacity
            style={styles.devocionalCard}
            activeOpacity={0.85}
            onPress={() => setDevocionalAberto(!devocionalAberto)}
          >
            {/* Foto do tema (08/10). Quem escolhe é o BANCO, na hora em que o
                devocional é inserido: gatilho `devocional_define_imagem`, fotos
                em `devocional_imagens` (bucket `devocionais`). Foto nova entra
                sem OTA. Devocional antigo, sem foto, fica como era. */}
            {!!devocional.imagem_url && (
            <View style={styles.devocionalImagemWrap}>
              <Image source={{ uri: devocional.imagem_url }} style={styles.devocionalImagem} resizeMode="cover" />
              {/* Escurecimento em degraus na base da foto, para ela se fundir
                  com o card (o app não tem expo-linear-gradient). */}
              <View pointerEvents="none" style={styles.devocionalImagemFade}>
                {[0.08, 0.18, 0.3, 0.45, 0.62, 0.8].map(o => (
                  <View key={o} style={{ flex: 1, backgroundColor: `rgba(15,74,71,${o})` }} />
                ))}
              </View>
              {devocionalSerie && (
                <SeloSerieSobreFoto
                  titulo={devocionalSerie.tituloTraduzido}
                  ordem={devocional.ordem_na_serie}
                  total={devocionalSerie.total_devocionais}
                />
              )}
              {devocionalNovo && (
                <View style={devocionalSerie ? styles.devocionalNovoPillBaixo : styles.devocionalNovoPill}>
                  <Text style={styles.devocionalNovoTexto}>{t('home.devocionalNovo')}</Text>
                </View>
              )}
            </View>
            )}
            {devocionalSerie && !devocional.imagem_url && (
              <SeloSerieLinha
                titulo={devocionalSerie.tituloTraduzido}
                ordem={devocional.ordem_na_serie}
                total={devocionalSerie.total_devocionais}
              />
            )}
            <View style={styles.devocionalHeader}>
              <View style={styles.devocionalIcone}>
                <Ionicons name="book" size={16} color="#F5C842" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.devocionalLabel}>{t('home.devocional')}</Text>
                <Text style={styles.devocionalTitulo}>{devocionalTituloTraduzido}</Text>
                {devocionalSerie && (
                  <ProgressoSerie ordem={devocional.ordem_na_serie} total={devocionalSerie.total_devocionais} />
                )}
              </View>
              <Ionicons name={devocionalAberto ? 'chevron-up' : 'chevron-down'} size={18} color="rgba(255,255,255,0.4)" />
            </View>
            {devocionalAberto && (
              <View style={styles.devocionalBody}>
                <Text style={styles.devocionalVersiculo}>"{devocionalVersiculoTraduzido}"</Text>
                {/* Ouvir em áudio também na Home (12/11/2026). */}
                <OuvirDevocional devocionalId={devocional.id} titulo={devocionalTituloTraduzido} />
                <DevocionalCorpo
                  referencia={devocionalReferenciaTraduzida}
                  texto={devocionalTextoTraduzido}
                  estiloReferencia={styles.devocionalRef}
                  estiloTexto={styles.devocionalTexto}
                />
                <BotaoCompartilharDevocional
                  original={devocional}
                  traduzido={{
                    titulo: devocionalTituloTraduzido,
                    versiculo: devocionalVersiculoTraduzido,
                    referencia: devocionalReferenciaTraduzida,
                    texto: devocionalTextoTraduzido,
                  }}
                  corFundo="rgba(245,200,66,0.15)"
                  corTexto="#F5C842"
                />
              </View>
            )}
          </TouchableOpacity>
        )}

        <TouchableOpacity
          style={styles.verTodosDevocionais}
          activeOpacity={0.7}
          onPress={() => navigation?.navigate('Devocionais')}
        >
          <Text style={styles.verTodosDevocionaisTexto}>{t('home.verTodosDevocionais')}</Text>
          <Ionicons name="arrow-forward" size={14} color="#1A1740" />
        </TouchableOpacity>

        {/* ── Ao vivo + Tradução: aqui quando NAO esta ao vivo ─────────────── */}
        {!isLive && blocoAoVivo}

        {/* ── Short em destaque (marcado no Admin) ─────────────────────────── */}
        {shortDestaque && <ShortDestaqueCard short={shortDestaque} />}

        {/* ── Acesso rápido ─────────────────────────────────────────────────── */}
        <Text style={styles.secaoTitulo}>{t('home.acessoRapido')}</Text>
        {/* Cada atalho com a sua cor da paleta do app. A Oferta tem o mesmo
            cartão e texto dos outros (03/12/2026); o destaque fica só no ícone:
            bolinha cheia com o coração branco, um pouco maior. */}
        <View style={styles.quickGrid}>
          {([
            { key: 'biblia', icone: 'book', cor: '#7C4DFF', label: t('home.quickBiblia'), onPress: () => navigation?.navigate('Biblia') },
            // Agenda saiu do Acesso rápido (03/12/2026): já está na barra de baixo;
            // com 4 atalhos os quadrados ficam mais largos e "Calendário" cabe numa linha.
            // Calendário anual da igreja (11/11/2026): abre a Agenda na aba do mês.
            { key: 'calendario', icone: 'calendar-number', cor: '#E64C93', label: t('home.quickCalendario'), onPress: () => navigation?.navigate('Agenda', { aba: 'mes' }) },
            { key: 'oferta', icone: 'heart', cor: '#E84B1A', label: t('home.quickOferta'), onPress: () => navigation?.navigate('Oferta'), destaque: true },
            { key: 'grupos', icone: 'people', cor: '#27AE60', label: t('home.quickGrupos'), onPress: () => abrirAreaMembro({ screen: 'Grupos' }) },
          ] as const).map(a => {
            const destaque = 'destaque' in a && a.destaque;
            return (
              <TouchableOpacity
                key={a.key}
                style={styles.quickBtn}
                onPress={a.onPress}
                activeOpacity={0.8}
              >
                <View style={[styles.quickIcone, { backgroundColor: destaque ? a.cor : a.cor + (isDark ? '33' : '1A') }]}>
                  <Ionicons
                    name={(destaque ? a.icone : `${a.icone}-outline`) as any}
                    size={destaque ? 24 : 19}
                    color={destaque ? '#fff' : a.cor}
                  />
                </View>
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.quickTexto, { color: C.textPrimary }]}>{a.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* ── Card Peniel Alive ─────────────────────────────────────────────── */}
        <TouchableOpacity
          style={styles.aliveCard}
          activeOpacity={0.85}
          onPress={() => abrirAreaMembro({ screen: 'Grupos', params: { grupoInicial: 'jovens' } })}
        >
          <Image
            source={require('../assets/PenielAlive-Logo.png')}
            style={styles.aliveImage}
            resizeMode="cover"
          />
          <View style={styles.aliveInfo}>
            <Text style={styles.aliveLabel}>{t('home.ministerioJovens')}</Text>
            <Text style={styles.aliveTitle}>Peniel Alive</Text>
            <Text style={styles.aliveSub}>{t('home.eventosDevocionalComunidade')}</Text>
          </View>
          <View style={styles.aliveArrow}>
            <Ionicons name="chevron-forward" size={18} color="rgba(255,255,255,0.5)" />
          </View>
        </TouchableOpacity>

        {/* ── Mensagem de domingo em destaque (blog) ──────────────────────── */}
        {mensagem && (
          <TouchableOpacity
            style={styles.mensagemCard}
            activeOpacity={0.9}
            onPress={() => setMensagemAberta(true)}
          >
            {!!mensagem.imagem_url && (
              <Image source={{ uri: mensagem.imagem_url }} style={styles.mensagemImagem} resizeMode="cover" />
            )}
            <View style={styles.mensagemCorpo}>
              <Text style={styles.mensagemLabel}>{t('home.mensagemDeDomingo')}</Text>
              <Text style={styles.mensagemTitulo}>{mensagemTituloTraduzido}</Text>
              <Text style={styles.mensagemResumo} numberOfLines={2}>{mensagemResumoTraduzido}</Text>
              <View style={styles.mensagemLerMais}>
                <Text style={styles.mensagemLerMaisTexto}>{t('home.lerMensagemCompleta')}</Text>
                <Ionicons name="arrow-forward" size={14} color="#F5C842" />
              </View>
            </View>
          </TouchableOpacity>
        )}

        {/* ── Próximos eventos ─────────────────────────────────────────────── */}
        <Text style={styles.secaoTitulo}>{t('home.proximosEventos')}</Text>
        <View style={styles.card}>
          {eventos.map((ev, idx) => {
            const tag = tagStyle(ev.tipo);
            return (
              <TouchableOpacity
                key={ev.id}
                style={[styles.eventoRow, idx === eventos.length - 1 && { borderBottomWidth: 0 }]}
                activeOpacity={(ev as any).link ? 0.7 : 1}
                disabled={!(ev as any).link}
                onPress={() => Linking.openURL((ev as any).link)
                  .catch(() => Alert.alert(t('common.erro'), t('home.erroAbrirLink')))}
              >
                <View style={[styles.eventoData, ev.hoje && styles.eventoDataHoje]}>
                  <Text style={[styles.eventoDia, ev.hoje && styles.eventoDiaHoje]}>{ev.dia}</Text>
                  <Text style={[styles.eventoMes, ev.hoje && styles.eventoMesHoje]}>{ev.mes}</Text>
                </View>
                <View style={styles.eventoInfo}>
                  <View style={styles.eventoNomeRow}>
                    {ev.hoje && (
                      <View style={styles.hojeBadge}>
                        <Text style={styles.hojeBadgeText}>{t('agenda.hoje')}</Text>
                      </View>
                    )}
                    <Text style={styles.eventoNome} numberOfLines={1}>{ev.nomeKey ? t(`home.${ev.nomeKey}`) : ev.nome}</Text>
                  </View>
                  <Text style={styles.eventoMeta}>{t(`home.${DIAS_DA_SEMANA[ev.diaSemana] ?? 'diaDomingo'}`)} · {ev.horario} · {ev.localKey ? t(`home.${ev.localKey}`) : ev.local}</Text>
                </View>
                <View style={[styles.eventoTag, { backgroundColor: tag.bg }]}>
                  <Text style={[styles.eventoTagTexto, { color: tag.text }]}>{tag.label}</Text>
                </View>
                {/* A seta só aparece onde há link — sem ela, a linha da oração
                    parece igual às outras e ninguém descobre que dá para tocar. */}
                {(ev as any).link && (
                  <Ionicons name="chevron-forward" size={15} color={C.textMuted} style={{ marginLeft: 6 }} />
                )}
              </TouchableOpacity>
            );
          })}
        </View>


        <View style={{ height: 24 }} />
      </ScrollView>


      {/* ── Notificações (sininho) ─────────────────────────────────────────── */}
      <Modal visible={notifModalVisible} animationType="slide" transparent onRequestClose={() => setNotifModalVisible(false)}>
        <View style={[sm.overlay, isDark && { backgroundColor: SININHO_ESCURO.fundo }, { paddingTop: insets.top + 12 }]}>
          <View style={sm.sheet}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
              <Text style={{ fontSize: 18, fontWeight: '700', color: '#fff' }}>{t('home.notificacoes')}</Text>
              <TouchableOpacity onPress={() => setNotifModalVisible(false)}>
                <Text style={sm.cancelar}>{t('common.fechar')}</Text>
              </TouchableOpacity>
            </View>
            {notifLoading ? (
              <ActivityIndicator color="#F5C842" style={{ marginTop: 20 }} />
            ) : notifAvisos.length === 0 ? (
              <Text style={sm.hint}>{t('home.nenhumAvisoAinda')}</Text>
            ) : (
              <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>
                <Text style={sm.swipeHint}>{t('home.deslizeRemover')}</Text>
                {notifAvisos.map(a => {
                  const destino = destinoDoAviso(a, { ehMembro, ehAdmin, logado: isLoggedIn });
                  return (
                    <NotifAvisoCard
                      key={a.id}
                      aviso={a}
                      onRemover={() => removerNotificacao(a.id)}
                      onAbrir={destino ? () => abrirDestinoDoAviso(destino) : undefined}
                    />
                  );
                })}
                <View style={{ height: 30 }} />
              </ScrollView>
            )}

            {/* Sem conta o aviso aparece (a policy do banco é pública), mas o
                push no celular depende de `push_tokens`, que exige user_id.
                Então o convite fala de NOTIFICAÇÃO, não de ver o aviso. */}
            {!isLoggedIn && (
              <TouchableOpacity
                style={sm.convitePush}
                activeOpacity={0.85}
                onPress={() => { setNotifModalVisible(false); navigation?.navigate('Auth'); }}
              >
                <Ionicons name="notifications-outline" size={18} color="#F5C842" />
                <Text style={sm.convitePushTexto}>{t('home.convitePushSemConta')}</Text>
                <Text style={sm.convitePushBotao}>{t('home.convitePushBotao')}</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </Modal>

      <MensagemDetalheModal mensagem={mensagemAberta ? mensagem : null} onClose={() => setMensagemAberta(false)} />

      {/* Quem usa sem conta: de vez em quando, as vantagens de criar o perfil. */}
      <LembreteCriarPerfil onCriar={() => navigation?.navigate('Auth', { modoInicial: 'signup' })} />
    </View>
  );
}

// Header da Home (03/12/2026): a busca saiu e os icones de Conversas e
// Notificacoes ficaram maiores; o de Conversas no verde do chat (o mesmo do
// WhatsApp, em lib/chatFonte.ts) e o sino em branco.
const ICONE_HEADER = 28;
const VERDE_HEADER = '#25D366';

function buildStyles(C: PaletaHome) { return StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  header: { backgroundColor: C.header, paddingBottom: 16, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerEsquerda: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  logo: { width: 48, height: 48, borderRadius: 24 },
  headerSub: { fontSize: 12, color: 'rgba(255,255,255,0.5)' },
  headerTitulo: { fontSize: 18, fontWeight: '500', color: '#fff', marginTop: 2 },
  headerIcones: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  iconeBtn: { padding: 4, position: 'relative' },
  notifBadge: { position: 'absolute', top: -2, right: -4, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 3, backgroundColor: '#E84B1A', borderWidth: 1, borderColor: '#1A1740', alignItems: 'center', justifyContent: 'center' },
  notifBadgeText: { fontSize: 9, fontWeight: '800', color: '#fff' },
  scroll: { flex: 1, padding: 14 },
  // Versículo
  versiculo: { backgroundColor: '#1A1740', borderRadius: 16, padding: 20, marginBottom: 16 },
  versiculoLabel: { fontSize: 11, fontWeight: '500', color: '#F5C842', letterSpacing: 1, marginBottom: 8 },
  versiculoTexto: { fontSize: 14, color: 'rgba(255,255,255,0.9)', lineHeight: 22, fontStyle: 'italic' },
  versiculoRef: { fontSize: 12, color: 'rgba(255,255,255,0.4)', flexShrink: 1 },
  versiculoRefRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  versiculoLerCapBtn: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  versiculoLerCapTexto: { fontSize: 11, fontWeight: '600', color: '#F5C842' },
  versiculoBtns: { flexDirection: 'row', gap: 8, marginTop: 14 },
  versiculoBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(255,255,255,0.1)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 },
  versiculoBtnTexto: { fontSize: 12, color: 'rgba(255,255,255,0.7)' },
  versiculoBtnDourado: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(245,200,66,0.15)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 },
  versiculoBtnDouradoTexto: { fontSize: 12, color: '#F5C842' },
  // Cores dos 3 cards de leitura (23/10): Versiculo = azul-marinho da marca,
  // Mensagem = vinho, Devocional = verde-petroleo. Todos escuros, com o
  // dourado da marca nos rotulos (contraste acima de 6:1 nos tres).
  mensagemCard: { backgroundColor: '#5A1A33', borderRadius: 16, marginBottom: 16, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(245,200,66,0.25)' },
  mensagemImagem: { width: '100%', height: 150 },
  mensagemCorpo: { padding: 16 },
  mensagemLabel: { fontSize: 10, fontWeight: '700', color: '#F5C842', textTransform: 'uppercase', letterSpacing: 1 },
  mensagemTitulo: { fontSize: 16, fontWeight: '800', color: '#fff', marginTop: 4 },
  mensagemResumo: { fontSize: 13, color: 'rgba(255,255,255,0.7)', lineHeight: 19, marginTop: 6 },
  mensagemLerMais: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 },
  mensagemLerMaisTexto: { fontSize: 12, fontWeight: '700', color: '#F5C842' },
  devocionalCard: { backgroundColor: '#0F4A47', borderRadius: 16, padding: 16, marginBottom: 16, borderWidth: 1, borderColor: 'rgba(245,200,66,0.2)', overflow: 'hidden' },
  devocionalImagemWrap: { marginTop: -16, marginHorizontal: -16, marginBottom: 4 },
  devocionalImagem: { width: '100%', aspectRatio: 2, backgroundColor: '#0B3835' },
  devocionalImagemFade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '35%' },
  devocionalNovoPill: { position: 'absolute', top: 12, left: 12, backgroundColor: '#F5C842', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  // Com selo de serie em cima, o NOVO vai para o canto de baixo. Estilo proprio
  // (sem `top`): sobrescrever `top` com undefined esticava a pilula na vertical.
  devocionalNovoPillBaixo: { position: 'absolute', bottom: 12, left: 12, backgroundColor: '#F5C842', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  devocionalNovoTexto: { fontSize: 10, fontWeight: '800', color: '#1A1740', letterSpacing: 0.8, textTransform: 'uppercase' },
  devocionalHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  devocionalIcone: { width: 32, height: 32, borderRadius: 10, backgroundColor: 'rgba(245,200,66,0.15)', alignItems: 'center', justifyContent: 'center' },
  devocionalLabel: { fontSize: 10, fontWeight: '700', color: '#F5C842', textTransform: 'uppercase', letterSpacing: 1 },
  devocionalTitulo: { fontSize: 14, fontWeight: '700', color: '#fff', marginTop: 2 },
  devocionalBody: { marginTop: 14, paddingTop: 14, borderTopWidth: 0.5, borderTopColor: 'rgba(255,255,255,0.1)' },
  devocionalVersiculo: { fontSize: 13, color: 'rgba(255,255,255,0.85)', fontStyle: 'italic', lineHeight: 20 },
  devocionalRef: { fontSize: 11, fontWeight: '700', color: '#F5C842', marginTop: 6 },
  devocionalTexto: { fontSize: 13, color: 'rgba(255,255,255,0.7)', lineHeight: 20, marginTop: 10 },
  verTodosDevocionais: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    marginTop: -4, marginBottom: 16, alignSelf: 'center',
    paddingHorizontal: 18, paddingVertical: 11, borderRadius: 20,
    // Era dourado a 14% com borda a 40%: sumia no fundo navy e não parecia
    // clicável. Dourado cheio com texto navy — mesmo padrão do botão sólido da
    // tradução ao vivo, logo abaixo.
    backgroundColor: '#F5C842',
  },
  verTodosDevocionaisTexto: { fontSize: 14, fontWeight: '800', color: '#1A1740' },
  verTraducaoAoVivo: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    marginBottom: 16, alignSelf: 'center',
    paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20,
    backgroundColor: '#E84B1A',
  },
  verTraducaoAoVivoTexto: { fontSize: 14, fontWeight: '700', color: '#fff' },
  // Live
  secaoHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  secaoTitulo: { fontSize: 14, fontWeight: '500', color: C.textPrimary, marginBottom: 10 },
  liveBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#E84B1A', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 20 },
  livePonto: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#fff' },
  liveTexto: { fontSize: 10, fontWeight: '700', color: '#fff' },
  liveCard: { backgroundColor: C.cardBg, borderRadius: 16, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16, borderWidth: 0.5, borderColor: C.cardBorder },
  liveCardAtivo: { borderColor: '#E84B1A', borderWidth: 1.5 },
  liveThumb: { width: 56, height: 42, backgroundColor: '#1A1740', borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  liveInfo: { flex: 1 },
  liveNome: { fontSize: 13, fontWeight: '500', color: C.textPrimary },
  liveMeta: { fontSize: 11, color: C.textMuted, marginTop: 2 },
  // Quick grid
  quickGrid: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  quickBtn: { flex: 1, backgroundColor: C.cardBg, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 6, alignItems: 'center', gap: 6, borderWidth: 0.5, borderColor: C.cardBorder },
  quickTexto: { fontSize: 12, fontWeight: '500', color: C.accentText, textAlign: 'center' },
  quickIcone: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  // Peniel Alive card
  aliveCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#1E0A4A', borderRadius: 16, marginBottom: 16, overflow: 'hidden', borderWidth: 1, borderColor: '#4A1AA8' },
  aliveImage: { width: 70, height: 70 },
  aliveInfo: { flex: 1, paddingHorizontal: 12 },
  aliveLabel: { fontSize: 10, color: 'rgba(200,200,200,0.6)', textTransform: 'uppercase', letterSpacing: 1 },
  aliveTitle: { fontSize: 16, fontWeight: '800', color: '#fff', marginTop: 1 },
  aliveSub: { fontSize: 11, color: '#E8A87C', marginTop: 3 },
  aliveArrow: { paddingRight: 14 },
  // Eventos
  card: { backgroundColor: C.cardBg, borderRadius: 16, borderWidth: 0.5, borderColor: C.cardBorder, marginBottom: 16, overflow: 'hidden' },
  eventoRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderBottomWidth: 0.5, borderBottomColor: C.cardBorder },
  eventoData: { backgroundColor: C.eventoDataBg, borderRadius: 10, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  eventoDataHoje: { backgroundColor: '#F5C842' },
  eventoDia: { fontSize: 16, fontWeight: '500', color: C.accentText, lineHeight: 18 },
  eventoDiaHoje: { color: '#1A1740', fontWeight: '800' },
  eventoMes: { fontSize: 9, color: C.textMuted, textTransform: 'uppercase' },
  eventoMesHoje: { color: '#1A1740' },
  eventoInfo: { flex: 1 },
  eventoNomeRow: { flexDirection: 'row', alignItems: 'center' },
  hojeBadge: { backgroundColor: '#F5C842', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, marginRight: 6 },
  hojeBadgeText: { fontSize: 9, fontWeight: '800', color: '#1A1740' },
  eventoNome: { fontSize: 13, fontWeight: '500', color: C.textPrimary, flexShrink: 1 },
  eventoMeta: { fontSize: 11, color: C.textMuted, marginTop: 2 },
  eventoTag: { borderRadius: 20, paddingHorizontal: 8, paddingVertical: 3 },
  eventoTagTexto: { fontSize: 10, fontWeight: '500' },
  // Especial
  especialCard: { backgroundColor: C.cardBg, borderRadius: 16, borderWidth: 0.5, borderColor: C.cardBorder, marginBottom: 16, flexDirection: 'row', alignItems: 'center', overflow: 'hidden' },
  especialCorFaixa: { width: 4, alignSelf: 'stretch' },
  // Com imagem: a foto ocupa o topo do card em formato banner 2:1 (ex.:
  // 1600x800), o mesmo do preview no Admin; a linha de texto fica embaixo.
  especialCardComImagem: { backgroundColor: C.cardBg, borderRadius: 16, borderWidth: 0.5, borderColor: C.cardBorder, marginBottom: 16, overflow: 'hidden' },
  especialImagem: { width: '100%', aspectRatio: 2, backgroundColor: C.cardBorder },
  especialLinha: { flexDirection: 'row', alignItems: 'center' },
  especialCorpo: { flex: 1, padding: 14, gap: 4 },
  especialNome: { fontSize: 14, fontWeight: '600', color: C.textPrimary },
  especialDesc: { fontSize: 12, color: C.textMuted, marginTop: 2 },
  especialCta: { alignSelf: 'flex-start', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 5, marginTop: 8 },
  // Aviso em destaque (topo da Home)
  avisoDestaqueCard: { backgroundColor: C.cardBg, borderRadius: 16, borderWidth: 1, borderColor: '#E84B1A55', padding: 14, marginBottom: 16 },
  avisoDestaqueTopo: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  avisoDestaqueLabel: { flex: 1, fontSize: 10, fontWeight: '800', color: '#E84B1A', textTransform: 'uppercase', letterSpacing: 1 },
  avisoDestaqueImagem: { width: '100%', aspectRatio: 2, borderRadius: 12, marginBottom: 10 },
  avisoDestaqueTitulo: { fontSize: 15, fontWeight: '700', color: C.textPrimary },
  avisoDestaqueTexto: { fontSize: 13, color: C.textMuted, marginTop: 4, lineHeight: 19 },
  // Short em destaque
  shortCard: { backgroundColor: C.cardBg, borderRadius: 16, borderWidth: 0.5, borderColor: C.cardBorder, marginBottom: 16, flexDirection: 'row', alignItems: 'center', overflow: 'hidden' },
  shortThumbWrap: { width: 108, height: 84, backgroundColor: C.eventoDataBg },
  shortThumb: { width: '100%', height: '100%' },
  shortThumbVazia: { alignItems: 'center', justifyContent: 'center' },
  shortPlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.32)' },
  shortInfo: { flex: 1, padding: 12, gap: 4 },
  shortTitulo: { fontSize: 14, fontWeight: '600', color: C.textPrimary },
  shortPlayerCard: { backgroundColor: C.cardBg, borderRadius: 16, borderWidth: 0.5, borderColor: C.cardBorder, marginBottom: 16, overflow: 'hidden' },
  shortPlayer: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000' },
  shortPlayerRodape: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 11 },
  especialCtaTexto: { fontSize: 12, fontWeight: '700', color: '#fff' },
  eventoMetaTexto: { fontSize: 12, color: C.textMuted },
}); }
