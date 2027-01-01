import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Linking, Alert, ActivityIndicator, RefreshControl, Image, AppState } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigation, useFocusEffect, useRoute } from '@react-navigation/native';
import CalendarioAnual from '../components/CalendarioAnual';
import { intervaloDeDatas } from '../lib/datas';
import { supabase } from '../lib/supabase';
import { compartilharEvento } from '../lib/compartilharEvento';
import { useCampoTraduzido } from '../lib/useTraducao';
import { useTheme } from '../lib/theme';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// Só os cards "claros" (header já é escuro nos dois temas) precisam de
// paleta alternativa.
function paletaAgenda(isDark: boolean) {
  return isDark ? {
    header: '#1C1916',
    bg: '#141210', cardBg: '#1F1C19', cardBorder: '#34302B',
    textPrimary: '#F3EEE6', textMuted: '#B5ACA0', accentText: '#B5ACA0',
    eventoDataBg: '#332E29',
  } : {
    header: '#1A1740',
    bg: '#F9F8FF', cardBg: '#FFFFFF', cardBorder: 'rgba(83,74,183,0.13)',
    textPrimary: '#1A1740', textMuted: '#8B83D4', accentText: '#534AB7',
    eventoDataBg: '#EEEDFE',
  };
}
type PaletaAgenda = ReturnType<typeof paletaAgenda>;

// ─── Helpers ──────────────────────────────────────────────────────────────────
// Calcula a próxima data de um evento recorrente pelo dia da semana
// voltaEm (AAAA-MM-DD): recorrente em recesso — conta a partir da data de
// retorno em vez de hoje (ex.: oração e estudo voltando em janeiro).
function proximaData(diaSemana: number, meses: string[], voltaEm?: string | null): { dia: number; mes: string; dataISO: string } {
  const hoje = new Date();
  const hojeISO = hoje.toLocaleDateString('en-CA');
  const base = voltaEm && voltaEm > hojeISO ? new Date(`${voltaEm}T12:00:00`) : hoje;
  const diff = (diaSemana - base.getDay() + 7) % 7;
  const proxima = new Date(base);
  proxima.setDate(base.getDate() + diff);
  return {
    dia: proxima.getDate(),
    mes: meses[proxima.getMonth()],
    dataISO: proxima.toISOString(),
  };
}

// "AAAA-MM-DD" no fuso do aparelho (o dataISO vem em UTC e, no horario de
// verao, a meia-noite cairia no dia anterior).
function chaveDoDia(iso: string): string {
  return new Date(iso).toLocaleDateString('en-CA');
}

function formatDataEspecifica(dataStr: string, meses: string[], mesesLongos: string[], dataDe: string): { dia: number; mes: string; dataISO: string; label: string } {
  const d = new Date(`${dataStr}T00:00:00`);
  return {
    dia: d.getDate(),
    mes: meses[d.getMonth()],
    dataISO: d.toISOString(),
    label: `${d.getDate()} ${dataDe} ${mesesLongos[d.getMonth()]} ${dataDe} ${d.getFullYear()}`,
  };
}

type EventoDB = {
  id: string; nome: string; tipo: string; recorrente: boolean; dia_semana: number | null;
  data: string | null; data_fim?: string | null; horario: string; local: string; descricao: string | null;
  link_zoom: string | null; meeting_id: string | null; passcode: string | null;
  map_url: string | null; especial: boolean; cor: string | null;
  imagem_url?: string | null; cta_url?: string | null;
  volta_em?: string | null;
};

type EventoUI = {
  id: string; nome: string; diaSemanaLabel: string; horario: string; local: string;
  tipo: string; descricao: string; acao: string | null; meetingId: string | null;
  passcode: string | null; mapUrl: string | null;
  dia: number; mes: string; dataISO: string;
};

// Card de um evento da agenda — nome e descrição (digitados pelo admin em
// português) são traduzidos automaticamente pro idioma do app.
function EventoCard({ evento, hoje, aberto, onToggleDetalhes, onAbrirZoom, onAbrirMapa, onAbrirWhatsApp, t, inscricoes }: {
  evento: EventoUI; hoje: boolean; aberto: boolean; inscricoes?: boolean;
  onToggleDetalhes: () => void; onAbrirZoom: () => void; onAbrirMapa: () => void; onAbrirWhatsApp: () => void;
  t: (key: string, opts?: any) => string;
}) {
  const navegacao = useNavigation<any>();
  const nome = useCampoTraduzido(evento.nome, 'agenda_eventos', evento.id, 'nome');
  const descricao = useCampoTraduzido(evento.descricao, 'agenda_eventos', evento.id, 'descricao');
  const { isDark } = useTheme();
  const C = useMemo(() => paletaAgenda(isDark), [isDark]);
  const styles = useMemo(() => buildStyles(C), [C]);

  return (
    <View style={[styles.eventoCard, hoje && styles.eventoCardHoje]}>
      <View style={styles.eventoEsquerda}>
        <View style={[styles.eventoData, hoje && styles.eventoDataHoje]}>
          <Text style={[styles.eventoDia, hoje && styles.eventoDiaHoje]}>
            {evento.dia}
          </Text>
          <Text style={[styles.eventoMes, hoje && styles.eventoMesHoje]}>
            {evento.mes}
          </Text>
        </View>
        <View style={[styles.eventoLinha, {
          backgroundColor: evento.tipo === 'presencial' ? '#534AB7' :
            evento.tipo === 'online' ? '#1D9E75' : evento.tipo === 'externo' ? '#D9480F' : '#BA7517'
        }]} />
      </View>

      <View style={styles.eventoCorpo}>
        <View style={styles.eventoTop}>
          {hoje && (
            <View style={styles.hojeBadge}>
              <Text style={styles.hojeBadgeText}>{t('agenda.hoje')}</Text>
            </View>
          )}
          <Text style={styles.eventoNome} numberOfLines={1}>{nome}</Text>
          <View style={[styles.eventoTag, {
            backgroundColor: evento.tipo === 'presencial' ? '#EEEDFE' :
              evento.tipo === 'online' ? '#E1F5EE' : evento.tipo === 'externo' ? '#FFEDE3' : '#FEF6DC'
          }]}>
            <Text style={[styles.eventoTagTexto, {
              color: evento.tipo === 'presencial' ? '#534AB7' :
                evento.tipo === 'online' ? '#085041' : evento.tipo === 'externo' ? '#B4380B' : '#633806'
            }]}>
              {evento.tipo === 'presencial' ? t('agenda.presencial') :
                evento.tipo === 'online' ? t('agenda.online') : evento.tipo === 'externo' ? t('agenda.externo') : t('agenda.casa')}
            </Text>
          </View>
        </View>

        <View style={styles.eventoInfoRow}>
          <Ionicons name="time-outline" size={13} color={C.textMuted} />
          <Text style={styles.eventoInfoTexto}>{evento.diaSemanaLabel} · {evento.horario}</Text>
        </View>
        <View style={styles.eventoInfoRow}>
          <Ionicons name="location-outline" size={13} color={C.textMuted} />
          <Text style={styles.eventoInfoTexto}>{evento.local}</Text>
        </View>
        <Text style={styles.eventoDescricao}>{descricao}</Text>

        {/* Inscrever-se (12/11/2026): também nos eventos que não são especiais. */}
        {inscricoes && (
          <TouchableOpacity
            onPress={() => navegacao.navigate('Evento', { id: evento.id })}
            style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, marginBottom: 10, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: '#E84B1A' }}
          >
            <Ionicons name="ticket-outline" size={15} color="#fff" />
            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>{t('eventos.inscreverSe')}</Text>
          </TouchableOpacity>
        )}

        {/* Botões Online */}
        {evento.tipo === 'online' && evento.acao && (
          <View style={styles.botoesRow}>
            <TouchableOpacity
              style={styles.btnZoom}
              onPress={onAbrirZoom}
            >
              <Ionicons name="videocam-outline" size={14} color="#fff" />
              <Text style={styles.btnZoomTexto}>{t('agenda.entrarZoom')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.btnDetalhes}
              onPress={onToggleDetalhes}
            >
              <Text style={styles.btnDetalhesTexto}>
                {aberto ? t('agenda.ocultar') : t('agenda.verDetalhes')}
              </Text>
              <Ionicons
                name={aberto ? 'chevron-up' : 'chevron-down'}
                size={13} color="#1D9E75"
              />
            </TouchableOpacity>
          </View>
        )}

        {evento.tipo === 'online' && aberto && (
          <View style={styles.zoomInfo}>
            <View style={styles.zoomRow}>
              <Ionicons name="grid-outline" size={13} color="#085041" />
              <Text style={styles.zoomLabel}>{t('agenda.idLabel')}: {evento.meetingId}</Text>
              <TouchableOpacity onPress={() => Alert.alert(t('agenda.idDaReuniao'), evento.meetingId!)}>
                <Ionicons name="expand-outline" size={13} color="#1D9E75" />
              </TouchableOpacity>
            </View>
            <View style={styles.zoomRow}>
              <Ionicons name="key-outline" size={13} color="#085041" />
              <Text style={styles.zoomLabel}>{t('agenda.senhaLabel')}: {evento.passcode}</Text>
              <TouchableOpacity onPress={() => Alert.alert(t('agenda.senhaDaReuniao'), evento.passcode!)}>
                <Ionicons name="expand-outline" size={13} color="#1D9E75" />
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Botão Presencial */}
        {(evento.tipo === 'presencial' || evento.tipo === 'externo') && evento.mapUrl && (
          <TouchableOpacity
            style={styles.eventoBtn}
            onPress={onAbrirMapa}
          >
            <Ionicons name="map-outline" size={14} color={C.accentText} />
            <Text style={styles.eventoBtnTexto}>{t('agenda.comoChegar')}</Text>
          </TouchableOpacity>
        )}

        {/* Botão Casa */}
        {evento.tipo === 'casa' && (
          <TouchableOpacity style={styles.eventoBtn} onPress={onAbrirWhatsApp}>
            <Ionicons name="logo-whatsapp" size={14} color="#BA7517" />
            <Text style={[styles.eventoBtnTexto, { color: '#BA7517' }]}>
              {t('agenda.entrarContato')}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

// Card de evento especial — nome e descrição também traduzidos.
// Antes era um TouchableOpacity sem `onPress`: tinha a seta de "abrir" e não
// fazia nada, e só mostrava a data se o evento tivesse uma data fixa (um
// especial recorrente aparecia sem dia, sem hora e sem link). Agora mostra
// dia/hora/local sempre e, ao tocar, abre a descrição e o botão do Zoom ou do
// mapa.
type EspecialUI = {
  id: string; nome: string; descricao: string; cor: string; data: string;
  horario: string; local: string; tipo: string;
  linkZoom: string | null; mapUrl: string | null;
  imagemUrl: string | null; ctaUrl: string | null;
};

function EventoEspecialCard({ evento, onAbrirLink, inscricoes }: { evento: EspecialUI; onAbrirLink: (url: string, tipo: 'zoom' | 'mapa') => void; inscricoes?: boolean }) {
  const navegacao = useNavigation<any>();
  const { t } = useTranslation();
  const nome = useCampoTraduzido(evento.nome, 'agenda_eventos', evento.id, 'nome');
  const descricao = useCampoTraduzido(evento.descricao, 'agenda_eventos', evento.id, 'descricao');
  const { isDark } = useTheme();
  const C = useMemo(() => paletaAgenda(isDark), [isDark]);
  const styles = useMemo(() => buildStyles(C), [C]);
  const [aberto, setAberto] = useState(false);
  const temMais = !!descricao || !!evento.linkZoom || !!evento.mapUrl;
  const convidar = () => compartilharEvento({
    nome, quando: [evento.data, evento.horario].filter(Boolean).join(' · '),
    local: evento.local, descricao,
    link: evento.ctaUrl ?? evento.linkZoom, mapaUrl: evento.mapUrl, imagemUrl: evento.imagemUrl,
  });
  const quando = [evento.data, evento.horario].filter(Boolean).join(' · ');
  return (
    <TouchableOpacity
      style={[styles.especialCard, !!evento.imagemUrl && { flexDirection: 'column', alignItems: 'stretch' }]}
      activeOpacity={temMais ? 0.75 : 1}
      onPress={() => temMais && setAberto(a => !a)}
    >
      {/* Capa do evento (a mesma do destaque da Home) — pedido do Marcos, 23/10. */}
      {!!evento.imagemUrl && (
        <Image source={{ uri: evento.imagemUrl }} style={styles.especialImagem} resizeMode="cover" />
      )}
      <View style={styles.especialLinha}>
      <View style={[styles.especialCorFaixa, { backgroundColor: evento.cor }]} />
      <View style={styles.especialCorpo}>
        {/* "Compartilhar convite" na linha do nome, logo abaixo da imagem,
            sem precisar abrir o evento (23/10) — igual ao card da Home. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <Text style={[styles.especialNome, { flex: 1, marginBottom: 0 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>{nome}</Text>
          <TouchableOpacity
            onPress={convidar}
            hitSlop={8}
            accessibilityRole="button"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 16, backgroundColor: evento.cor, borderWidth: isDark ? 1 : 0, borderColor: 'rgba(255,255,255,0.35)' }}
          >
            <Ionicons name="share-social" size={14} color="#fff" />
            <Text style={{ fontSize: 12, fontWeight: '700', color: '#fff' }}>{t('common.compartilhar')}</Text>
          </TouchableOpacity>
        </View>
        {!!quando && (
          <View style={styles.eventoInfoRow}>
            <Ionicons name="calendar-outline" size={13} color={C.textMuted} />
            <Text style={styles.eventoInfoTexto}>{quando}</Text>
          </View>
        )}
        {/* Evento com inscrição (Retiro Peniel 2027 etc., 11/11/2026). */}
        {inscricoes && (
          <TouchableOpacity
            onPress={() => navegacao.navigate('Evento', { id: evento.id })}
            style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, marginVertical: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: evento.cor }}
          >
            <Ionicons name="ticket-outline" size={14} color="#fff" />
            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12.5 }}>{t('eventos.inscreverSe')}</Text>
          </TouchableOpacity>
        )}
        {!!evento.local && (
          <View style={styles.eventoInfoRow}>
            <Ionicons name={evento.tipo === 'online' ? 'videocam-outline' : 'location-outline'} size={13} color={C.textMuted} />
            <Text style={styles.eventoInfoTexto}>{evento.local}</Text>
          </View>
        )}
        {aberto && (
          <>
            {!!descricao && <Text style={styles.eventoDescricao}>{descricao}</Text>}
            {!!evento.linkZoom && (
              <View style={styles.botoesRow}>
                <TouchableOpacity style={styles.btnZoom} onPress={() => onAbrirLink(evento.linkZoom!, 'zoom')}>
                  <Ionicons name="videocam-outline" size={14} color="#fff" />
                  <Text style={styles.btnZoomTexto}>{t('agenda.entrarZoom')}</Text>
                </TouchableOpacity>
              </View>
            )}
            {!!evento.mapUrl && (
              <TouchableOpacity style={[styles.eventoBtn, { marginTop: 8 }]} onPress={() => onAbrirLink(evento.mapUrl!, 'mapa')}>
                <Ionicons name="map-outline" size={14} color={C.accentText} />
                <Text style={styles.eventoBtnTexto}>{t('agenda.comoChegar')}</Text>
              </TouchableOpacity>
            )}

          </>
        )}
      </View>
      {temMais && (
        <Ionicons name={aberto ? 'chevron-up' : 'chevron-down'} size={18} color={C.textMuted} style={{ marginRight: 12 }} />
      )}
      </View>
    </TouchableOpacity>
  );
}

export default function AgendaScreen() {
  const { t } = useTranslation();
  // Abas "Esta semana · Calendário · Ano" (calendário anual, 11/11/2026).
  // A Home abre direto no calendário com { aba: 'mes' }.
  const route = useRoute<any>();
  const navegacaoAgenda = useNavigation<any>();
  const [aba, setAba] = useState<'semana' | 'mes' | 'ano'>('semana');
  const [mesInicial, setMesInicial] = useState<Date | null>(null);
  // "Ver no calendário" de um compromisso do pastor: abre já no dia.
  const [diaInicial, setDiaInicial] = useState<{ iso: string } | null>(null);
  useEffect(() => {
    const pedida = route.params?.aba;
    if (pedida === 'mes' || pedida === 'ano' || pedida === 'semana') {
      setAba(pedida);
      setDiaInicial(route.params?.dia ? { iso: route.params.dia } : null);
      navegacaoAgenda.setParams({ aba: undefined, dia: undefined });
    }
  }, [route.params?.aba, route.params?.dia, navegacaoAgenda]);
  // Eventos especiais com inscrição ligada (precisa estar logado para ler).
  const [comInscricao, setComInscricao] = useState<Set<string>>(new Set());
  useFocusEffect(useCallback(() => {
    supabase.from('evento_inscricao_config').select('evento_id').eq('ativa', true)
      .then(({ data }) => setComInscricao(new Set(((data ?? []) as { evento_id: string }[]).map(r => r.evento_id))));
  }, []));
  const { isDark } = useTheme();
  const C = useMemo(() => paletaAgenda(isDark), [isDark]);
  const styles = useMemo(() => buildStyles(C), [C]);
  const MESES = t('agenda.meses', { returnObjects: true }) as string[];
  const MESES_LONGOS = t('agenda.mesesLongos', { returnObjects: true }) as string[];
  const DIAS_SEMANA = t('agenda.diasSemana', { returnObjects: true }) as string[];
  const DATA_DE = t('agenda.dataDe');

  const [filtro, setFiltro] = useState('todos');
  const [detalhesAbertos, setDetalhesAbertos] = useState<string[]>([]);
  const [eventosDB, setEventosDB] = useState<EventoDB[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const fetchEventos = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true); else setLoading(true);
    const { data } = await supabase.from('agenda_eventos').select('*').order('created_at', { ascending: true });
    if (data) setEventosDB(data as EventoDB[]);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => { fetchEventos(); }, [fetchEventos]);

  // Virada do dia (pedido do Marcos, 23/10): a lista se reordena sozinha
  // depois da meia-noite — o evento de hoje fica em primeiro ate 00:00, e
  // depois vai para o fim (proxima semana). Recalcula num timer marcado para
  // a meia-noite e quando o app volta para a frente.
  const [, setDiaAtual] = useState(() => new Date().toDateString());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const agendar = () => {
      const agora = new Date();
      const meiaNoite = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 1, 0, 0, 5);
      timer = setTimeout(() => { setDiaAtual(new Date().toDateString()); agendar(); }, meiaNoite.getTime() - agora.getTime());
    };
    agendar();
    const sub = AppState.addEventListener('change', e => { if (e === 'active') setDiaAtual(new Date().toDateString()); });
    return () => { clearTimeout(timer); sub.remove(); };
  }, []);

  const eventosNormais = eventosDB.filter(e => !e.especial);
  const eventosEspeciaisDB = eventosDB.filter(e => e.especial);

  // Calcula datas dinamicamente (recorrente = próxima ocorrência; senão, a data cadastrada)
  const eventosComData: EventoUI[] = eventosNormais.map(e => {
    const dt = e.recorrente && e.dia_semana !== null
      ? proximaData(e.dia_semana, MESES, e.volta_em)
      : e.data ? formatDataEspecifica(e.data, MESES, MESES_LONGOS, DATA_DE) : { dia: 0, mes: '', dataISO: '' };
    return {
      id: e.id, nome: e.nome, tipo: e.tipo, horario: e.horario, local: e.local,
      descricao: e.descricao ?? '', acao: e.link_zoom, meetingId: e.meeting_id,
      passcode: e.passcode, mapUrl: e.map_url,
      diaSemanaLabel: e.recorrente && e.dia_semana !== null ? DIAS_SEMANA[e.dia_semana] : '',
      dia: dt.dia, mes: dt.mes, dataISO: dt.dataISO,
    };
  })
    // Ordem pela proxima data a partir de HOJE (antes seguia a ordem de
    // cadastro); no mesmo dia, pelo horario. Evento com data fixa que ja
    // passou sai da lista; sem data nenhuma vai para o fim.
    // Evento de vários dias fica na lista até o último dia (12/11/2026).
    .filter(e => !e.dataISO || chaveDoDia(e.dataISO) >= chaveDoDia(new Date().toISOString())
      || (eventosNormais.find(n => n.id === e.id)?.data_fim ?? '') >= chaveDoDia(new Date().toISOString()))
    .sort((a, b) =>
      (a.dataISO ? chaveDoDia(a.dataISO) : '9999').localeCompare(b.dataISO ? chaveDoDia(b.dataISO) : '9999')
      || (a.horario ?? '').localeCompare(b.horario ?? ''));

  // Especial com data já passada sai da lista (ficava para sempre). O
  // recorrente mostra o dia da semana e a próxima data.
  const hojeISO = new Date().toLocaleDateString('en-CA');
  const eventosEspeciais: EspecialUI[] = eventosEspeciaisDB
    .filter(e => e.recorrente || !e.data || (e.data_fim ?? e.data) >= hojeISO)
    .map(e => {
      let data = '';
      if (e.data && e.data_fim) data = intervaloDeDatas(e.data, e.data_fim, MESES_LONGOS, DATA_DE);
      else if (e.data) data = formatDataEspecifica(e.data, MESES, MESES_LONGOS, DATA_DE).label;
      else if (e.recorrente && e.dia_semana !== null) {
        const p = proximaData(e.dia_semana, MESES, e.volta_em);
        data = `${DIAS_SEMANA[e.dia_semana]} · ${p.dia} ${p.mes}`;
      }
      return {
        id: e.id, nome: e.nome, descricao: e.descricao ?? '', cor: e.cor ?? '#E84B1A', data,
        horario: e.horario ?? '', local: e.local ?? '', tipo: e.tipo,
        linkZoom: e.link_zoom, mapUrl: e.map_url,
        imagemUrl: e.imagem_url ?? null, ctaUrl: e.cta_url ?? null,
      };
    });

  const eventosFiltrados = filtro === 'todos'
    ? eventosComData
    : eventosComData.filter(e => e.tipo === filtro);

  const toggleDetalhes = (id: string) => {
    setDetalhesAbertos(prev =>
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  const abrirZoom = (url: string) => {
    Linking.openURL(url).catch(() =>
      Alert.alert(t('common.erro'), t('agenda.erroZoom'))
    );
  };

  const abrirMapa = (url: string) => {
    Linking.openURL(url).catch(() =>
      Alert.alert(t('common.erro'), t('agenda.erroMapa'))
    );
  };

  // 447123456789 era um número de exemplo que ficou no código: o botão
  // "Entrar em contato" de todo evento em casa abria conversa com um número
  // que não existe. Este é o número real da igreja (o mesmo da Home).
  const abrirWhatsApp = () => {
    Linking.openURL('https://wa.me/447540880456').catch(() =>
      Alert.alert(t('common.erro'), t('agenda.erroWhatsapp'))
    );
  };

  // Verifica se o evento é hoje
  const isHoje = (dataISO: string) => {
    const hoje = new Date();
    const data = new Date(dataISO);
    return data.getDate() === hoje.getDate() &&
      data.getMonth() === hoje.getMonth() &&
      data.getFullYear() === hoje.getFullYear();
  };

  // `paddingTop` fixo em 55 dava um respiro engraçado em aparelho sem
  // entalhe e apertava o título contra o relógio nos iPhone mais novos. A
  // área segura é a medida real do aparelho.
  const insets = useSafeAreaInsets();

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <View>
          <Text style={styles.headerSub}>{aba === 'semana' ? t('agenda.semanaAtual') : t('calendario.subtitulo')}</Text>
          <Text style={styles.headerTitulo}>{t('agenda.titulo')}</Text>
        </View>
        {/* Antes era um botão sem `onPress`: dava o feedback de toque e não
            fazia nada. Agora recarrega a agenda, que é o que a pessoa espera
            de um ícone de calendário no cabeçalho de uma lista de eventos. */}
        {aba === 'semana' && (
          <TouchableOpacity style={styles.iconeBtn} onPress={() => fetchEventos(true)}>
            <Ionicons name="refresh-outline" size={22} color="rgba(255,255,255,0.7)" />
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.abasContainer}>
        <View style={styles.abas}>
          {([
            ['semana', t('calendario.abaSemana')],
            ['mes', t('calendario.abaCalendario')],
            ['ano', t('calendario.abaAno')],
          ] as const).map(([id, rotulo]) => (
            <TouchableOpacity key={id} style={[styles.aba, aba === id && styles.abaAtiva]} onPress={() => { setDiaInicial(null); setAba(id); }}>
              <Text style={[styles.abaTexto, aba === id && styles.abaTextoAtivo]}>{rotulo}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {aba !== 'semana' ? (
        <View style={{ flex: 1, backgroundColor: C.bg }}>
          <CalendarioAnual
            modo={aba}
            C={C}
            mesInicial={mesInicial}
            diaInicial={diaInicial}
            onAbrirMes={(d) => { setMesInicial(d); setDiaInicial(null); setAba('mes'); }}
          />
        </View>
      ) : (<>
      <View style={styles.filtrosContainer}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filtrosScrollContent}>
          <View style={styles.filtrosRow}>
            {['todos', 'presencial', 'online', 'casa', 'externo'].map((f) => (
              <TouchableOpacity
                key={f}
                style={[styles.filtroPill, filtro === f && styles.filtroPillAtivo]}
                onPress={() => setFiltro(f)}
              >
                <Text style={[styles.filtroTexto, filtro === f && styles.filtroTextoAtivo]}>
                  {f === 'todos' ? t('agenda.todos') : f === 'presencial' ? t('agenda.presencial') : f === 'online' ? t('agenda.online') : f === 'externo' ? t('agenda.externo') : t('agenda.casa')}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </ScrollView>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        style={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => fetchEventos(true)} tintColor="#534AB7" />}
      >
        <Text style={styles.secaoTitulo}>{t('agenda.estaSemana')}</Text>

        {loading ? (
          <ActivityIndicator color="#534AB7" style={{ marginVertical: 24 }} />
        ) : eventosFiltrados.length === 0 ? (
          <Text style={{ fontSize: 13, color: '#8B83D4', marginBottom: 16 }}>{t('agenda.nenhumEventoEncontrado')}</Text>
        ) : null}

        {!loading && eventosFiltrados.map((evento) => (
          <EventoCard
            key={evento.id}
            evento={evento}
            hoje={isHoje(evento.dataISO)}
            aberto={detalhesAbertos.includes(evento.id)}
            onToggleDetalhes={() => toggleDetalhes(evento.id)}
            onAbrirZoom={() => evento.acao && abrirZoom(evento.acao)}
            onAbrirMapa={() => evento.mapUrl && abrirMapa(evento.mapUrl)}
            onAbrirWhatsApp={abrirWhatsApp}
            t={t}
            inscricoes={comInscricao.has(evento.id)}
          />
        ))}

        {/* Eventos especiais */}
        {!loading && eventosEspeciais.length > 0 && (
          <View style={styles.especiaisTitulo}>
            <Ionicons name="star-outline" size={16} color="#E84B1A" />
            <Text style={styles.secaoTituloEspecial}>{t('agenda.eventosEspeciais')}</Text>
          </View>
        )}

        {eventosEspeciais.map((e) => (
          <EventoEspecialCard key={e.id} evento={e} inscricoes={comInscricao.has(e.id)} onAbrirLink={(url, tipo) => (tipo === 'zoom' ? abrirZoom(url) : abrirMapa(url))} />
        ))}

        <View style={{ height: 30 }} />
      </ScrollView>
      </>)}
    </View>
  );
}

function buildStyles(C: PaletaAgenda) { return StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  header: { backgroundColor: C.header, paddingBottom: 16, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerSub: { fontSize: 12, color: 'rgba(255,255,255,0.5)' },
  headerTitulo: { fontSize: 18, fontWeight: '500', color: '#fff', marginTop: 2 },
  iconeBtn: { padding: 4 },
  filtrosContainer: { backgroundColor: C.header, paddingBottom: 14 },
  abasContainer: { backgroundColor: C.header, paddingHorizontal: 18, paddingBottom: 12 },
  abas: { flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 14, padding: 4 },
  aba: { flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: 'center' },
  abaAtiva: { backgroundColor: '#F5C842' },
  abaTexto: { fontSize: 13, fontWeight: '600', color: 'rgba(255,255,255,0.7)' },
  abaTextoAtivo: { color: '#1A1740', fontWeight: '800' },
  filtrosScrollContent: { paddingHorizontal: 18 },
  filtrosRow: { flexDirection: 'row', gap: 8 },
  filtroPill: { paddingHorizontal: 16, paddingVertical: 7, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 0.5, borderColor: 'rgba(255,255,255,0.2)' },
  filtroPillAtivo: { backgroundColor: '#534AB7', borderColor: '#534AB7' },
  filtroTexto: { fontSize: 13, fontWeight: '500', color: 'rgba(255,255,255,0.6)' },
  filtroTextoAtivo: { color: '#fff' },
  scroll: { flex: 1, padding: 14 },
  secaoTitulo: { fontSize: 14, fontWeight: '500', color: C.textPrimary, marginBottom: 12 },
  secaoTituloEspecial: { fontSize: 14, fontWeight: '500', color: '#E84B1A' },
  especiaisTitulo: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12, marginTop: 8 },
  eventoCard: { backgroundColor: C.cardBg, borderRadius: 16, borderWidth: 0.5, borderColor: C.cardBorder, marginBottom: 12, flexDirection: 'row', overflow: 'hidden' },
  eventoCardHoje: { borderColor: '#F5C842', borderWidth: 1.5 },
  hojeBadge: { backgroundColor: '#F5C842', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, marginRight: 6 },
  hojeBadgeText: { fontSize: 9, fontWeight: '800', color: '#1A1740' },
  eventoEsquerda: { alignItems: 'center', paddingTop: 14, paddingLeft: 12, paddingRight: 8, gap: 6 },
  eventoData: { backgroundColor: C.eventoDataBg, borderRadius: 10, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  eventoDataHoje: { backgroundColor: '#F5C842' },
  eventoDia: { fontSize: 16, fontWeight: '500', color: C.accentText, lineHeight: 18 },
  eventoDiaHoje: { color: '#1A1740', fontWeight: '800' },
  eventoMes: { fontSize: 9, color: C.textMuted, textTransform: 'uppercase' },
  eventoMesHoje: { color: '#1A1740' },
  eventoLinha: { width: 2, flex: 1, borderRadius: 2, marginBottom: 14 },
  eventoCorpo: { flex: 1, padding: 14 },
  eventoTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  eventoNome: { fontSize: 14, fontWeight: '500', color: C.textPrimary, flex: 1 },
  eventoTag: { borderRadius: 20, paddingHorizontal: 8, paddingVertical: 3, marginLeft: 8 },
  eventoTagTexto: { fontSize: 10, fontWeight: '500' },
  eventoInfoRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 4 },
  eventoInfoTexto: { fontSize: 12, color: C.textMuted },
  eventoDescricao: { fontSize: 12, color: C.textMuted, lineHeight: 18, marginTop: 6, marginBottom: 10 },
  botoesRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 },
  btnZoom: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#1D9E75', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20 },
  btnZoomTexto: { fontSize: 12, fontWeight: '500', color: '#fff' },
  btnDetalhes: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  btnDetalhesTexto: { fontSize: 12, fontWeight: '500', color: '#1D9E75' },
  zoomInfo: { backgroundColor: '#E1F5EE', borderRadius: 8, padding: 10, marginBottom: 8, gap: 6 },
  zoomRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  zoomLabel: { fontSize: 12, color: '#085041', fontWeight: '500', flex: 1 },
  eventoBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  eventoBtnTexto: { fontSize: 12, fontWeight: '500', color: C.accentText },
  especialCard: { backgroundColor: C.cardBg, borderRadius: 16, borderWidth: 0.5, borderColor: C.cardBorder, marginBottom: 12, flexDirection: 'row', alignItems: 'center', overflow: 'hidden' },
  especialCorFaixa: { width: 4, alignSelf: 'stretch' },
  especialImagem: { width: '100%', aspectRatio: 2, backgroundColor: C.cardBorder },
  especialLinha: { flexDirection: 'row', alignItems: 'center', flexGrow: 1 },
  especialCorpo: { flex: 1, padding: 14 },
  especialNome: { fontSize: 14, fontWeight: '500', color: C.textPrimary, marginBottom: 6 },
}); }
