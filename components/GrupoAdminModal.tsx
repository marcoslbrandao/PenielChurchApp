import React, { useState, useEffect, useMemo } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput,
  Modal, ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Linking, Image, Switch,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { decode } from 'base64-arraybuffer';
import type { TextInputProps } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { useTheme } from '../lib/theme';
import { binarioTemSeletorDeArquivos, escolherArquivo, formatarTamanho, type ArquivoEscolhido } from '../lib/chatGeral';
import { proximaOrdemDaSerie } from './DevocionaisAdmin';
import type { SerieDevocional } from '../lib/devocionalSeries';
import { enviarMaterialDoGrupo, MATERIAL_MAX_BYTES } from '../lib/materiaisDrive';

type Secao = 'aviso' | 'encontro' | 'devocional' | 'short' | 'material';

// Capa do evento do grupo (10/12/2026): mesmo bucket público 'eventos' da
// Agenda, na pasta do grupo (grupos/<grupo>/...). A regra do Storage deixa o
// líder enviar só na pasta do PRÓPRIO grupo.
//
// Devocional do grupo (30/12/2026): mesma escolha de foto e mesma regra de
// pasta, no bucket 'devocionais' (o mesmo dos devocionais do Admin).
async function escolherImagem(): Promise<string | null> {
  const permissao = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permissao.granted) {
    Alert.alert('Permissão necessária', 'Precisamos de acesso às suas fotos para escolher a imagem.');
    return null;
  }
  const r = await ImagePicker.launchImageLibraryAsync({
    // No iOS o corte do sistema é sempre quadrado: lá a foto vai inteira.
    mediaTypes: ['images'], allowsEditing: Platform.OS === 'android', aspect: [2, 1], quality: 0.7,
  });
  if (r.canceled || !r.assets?.[0]) return null;
  return r.assets[0].uri;
}

async function enviarImagemDoGrupo(bucket: 'eventos' | 'devocionais', grupo: string, uriLocal: string): Promise<string> {
  const ext = (uriLocal.split('.').pop()?.toLowerCase() ?? 'jpg') === 'png' ? 'png' : 'jpg';
  const base64 = await FileSystem.readAsStringAsync(uriLocal, { encoding: FileSystem.EncodingType.Base64 });
  const caminho = `grupos/${grupo}/${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from(bucket)
    .upload(caminho, decode(base64), { contentType: ext === 'png' ? 'image/png' : 'image/jpeg', upsert: true });
  if (error) throw error;
  return supabase.storage.from(bucket).getPublicUrl(caminho).data.publicUrl;
}

// Material do grupo (05/12/2026): o líder escolhe o arquivo no celular e ele
// vai para a pasta do grupo no Drive da igreja, no nome da IGREJA (não ocupa o
// espaço do líder) — lib/materiaisDrive.ts. A página de envio
// (docs/materiais.html) fica só para binário sem o seletor de arquivos.
const PAGINA_ENVIO = 'https://marcoslbrandao.github.io/PenielChurchApp/materiais.html';

function paletaGrupoAdmin(isDark: boolean) {
  return isDark ? {
    bg: '#1F1C19',
    text: '#F3EEE6',
    textMuted: '#B5ACA0',
    border: '#34302B',
    inputBg: '#2A2622',
    placeholder: '#7F776C',
  } : {
    bg: '#FFFFFF',
    text: '#1A1A2E',
    textMuted: '#6E6A63',
    border: '#E5E0D8',
    inputBg: '#F7F4EE',
    placeholder: '#A19B92',
  };
}
type PaletaGrupoAdmin = ReturnType<typeof paletaGrupoAdmin>;

// DD/MM/AAAA → AAAA-MM-DD, devolvendo '' quando não é data de verdade.
// Valida o calendário (31/02 não passa) remontando a data e conferindo se o
// Date concorda — sem isso o Postgres é quem recusaria, com uma mensagem que
// a pessoa não entende.
function dataBRparaISO(br: string): string {
  const m = br.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return '';
  const [, d, mes, a] = m;
  const iso = `${a}-${mes}-${d}`;
  const teste = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(teste.getTime())) return '';
  if (teste.getUTCDate() !== Number(d) || teste.getUTCMonth() + 1 !== Number(mes)) return '';
  return iso;
}

// AAAA-MM-DD → DD/MM/AAAA, para recarregar a data no formulário de edição.
function isoParaDataBR(iso: string): string {
  const m = (iso ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

// Painel de admin de um grupo específico — só pro líder daquele grupo (ou
// admin geral). Publica direto em `avisos` / `devocionais` / `shorts_videos`
// com `grupo` preenchido, então a RLS já garante que só quem foi adicionado
// ao grupo enxerga o que for postado aqui (e o push de aviso vai só pra
// eles também — ver supabase/functions/content-notifications).
export type EncontroParaEditar = {
  id: string; titulo: string; descricao: string; dataISO: string;
  horario: string; local: string; tipo: 'presencial' | 'online' | 'casa';
  linkOnline: string | null; horaInicio: string | null; roteiro: string | null;
  imagemUrl?: string | null; naAgenda?: boolean;
};

export type DevocionalParaEditar = {
  id: string; titulo: string; versiculo: string; referencia: string; texto: string;
  imagem_url?: string | null; serie_id?: string | null; ordem_na_serie?: number | null;
};

type EncontroOpcao = { id: string; titulo: string; data: string };

// HH:MM -> 'HH:MM', devolvendo '' quando não é hora de verdade. Vazio é
// legítimo: sem hora de início o encontro simplesmente fica fora do lembrete.
function horaValida(txt: string): string {
  const m = txt.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return '';
  const h = Number(m[1]), min = Number(m[2]);
  if (h > 23 || min > 59) return '';
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

export default function GrupoAdminModal({ visible, grupo, grupoNome, cor, onClose, onSaved, encontroParaEditar, devocionalParaEditar }: {
  visible: boolean;
  grupo: string;
  grupoNome: string;
  cor: string;
  onClose: () => void;
  onSaved?: () => void;
  // Quando vem preenchido, o modal abre direto na aba Encontro com os campos
  // carregados e o botão vira "Salvar alterações". É o caminho de quem errou
  // a data e precisa consertar — antes só dava para apagar e refazer.
  encontroParaEditar?: EncontroParaEditar | null;
  // Mesma ideia para o devocional já publicado: abre na aba Devocional.
  devocionalParaEditar?: DevocionalParaEditar | null;
}) {
  const [secao, setSecao] = useState<Secao>('aviso');

  const [avisoTitulo, setAvisoTitulo] = useState('');
  const [avisoTexto, setAvisoTexto] = useState('');
  const [avisoTipo, setAvisoTipo] = useState<'geral' | 'evento' | 'urgente'>('geral');
  const [avisoCtaTexto, setAvisoCtaTexto] = useState('');
  const [avisoCtaUrl, setAvisoCtaUrl] = useState('');

  const [devTitulo, setDevTitulo] = useState('');
  const [devVersiculo, setDevVersiculo] = useState('');
  const [devReferencia, setDevReferencia] = useState('');
  const [devTexto, setDevTexto] = useState('');
  // Local = escolhida agora (ainda não enviada); Url = a já publicada (edição).
  const [devImagemLocal, setDevImagemLocal] = useState<string | null>(null);
  const [devImagemUrl, setDevImagemUrl] = useState<string | null>(null);
  // Série do grupo (30/12/2026): 'nova' = criar junto com este devocional.
  const [devSeries, setDevSeries] = useState<SerieDevocional[]>([]);
  const [devSerie, setDevSerie] = useState<string | null>(null);
  const [devSerieNome, setDevSerieNome] = useState('');
  const [devSerieTotal, setDevSerieTotal] = useState('');

  const [shortTitulo, setShortTitulo] = useState('');
  const [shortUrl, setShortUrl] = useState('');
  const [shortPlataforma, setShortPlataforma] = useState<'youtube' | 'instagram'>('youtube');

  const [materialTitulo, setMaterialTitulo] = useState('');
  const [materialUrl, setMaterialUrl] = useState('');
  const [materialEvento, setMaterialEvento] = useState<string | null>(null);
  const [arqEscolhido, setArqEscolhido] = useState<ArquivoEscolhido | null>(null);
  const [arqTitulo, setArqTitulo] = useState('');
  const [arqProgresso, setArqProgresso] = useState<number | null>(null);
  const [encontrosOpcoes, setEncontrosOpcoes] = useState<EncontroOpcao[]>([]);

  const [encTitulo, setEncTitulo] = useState('');
  const [encDescricao, setEncDescricao] = useState('');
  const [encData, setEncData] = useState('');
  const [encHorario, setEncHorario] = useState('');
  const [encHoraInicio, setEncHoraInicio] = useState('');
  const [encLocal, setEncLocal] = useState('');
  const [encLink, setEncLink] = useState('');
  const [encRoteiro, setEncRoteiro] = useState('');
  const [encTipo, setEncTipo] = useState<'presencial' | 'online' | 'casa'>('presencial');
  // Imagem: `encImagemLocal` = escolhida agora (ainda não enviada);
  // `encImagemUrl` = a que já está publicada (edição).
  const [encImagemLocal, setEncImagemLocal] = useState<string | null>(null);
  const [encImagemUrl, setEncImagemUrl] = useState<string | null>(null);
  // Padrão para todos os grupos (10/12/2026): entra na Agenda da igreja e vai
  // para o chat do grupo. O líder desliga se for algo só do grupo.
  const [encNaAgenda, setEncNaAgenda] = useState(true);
  const [encNoChat, setEncNoChat] = useState(true);

  const [saving, setSaving] = useState(false);

  const { isDark } = useTheme();
  const C = useMemo(() => paletaGrupoAdmin(isDark), [isDark]);
  const s = useMemo(() => buildStyles(C), [C]);

  useEffect(() => {
    if (!visible) {
      setSecao('aviso');
      setAvisoTitulo(''); setAvisoTexto(''); setAvisoTipo('geral');
      setAvisoCtaTexto(''); setAvisoCtaUrl('');
      setDevTitulo(''); setDevVersiculo(''); setDevReferencia(''); setDevTexto('');
      setDevImagemLocal(null); setDevImagemUrl(null);
      setDevSerie(null); setDevSerieNome(''); setDevSerieTotal('');
      setShortTitulo(''); setShortUrl(''); setShortPlataforma('youtube');
      setMaterialTitulo(''); setMaterialUrl(''); setMaterialEvento(null);
      setArqEscolhido(null); setArqTitulo(''); setArqProgresso(null);
      setEncTitulo(''); setEncDescricao(''); setEncData(''); setEncHorario(''); setEncHoraInicio('');
      setEncLocal(''); setEncLink(''); setEncRoteiro(''); setEncTipo('presencial');
      setEncImagemLocal(null); setEncImagemUrl(null); setEncNaAgenda(true); setEncNoChat(true);
    }
  }, [visible]);

  // Encontros a que o material pode ser preso: os 60 dias anteriores e tudo
  // o que vier pela frente. Mais que isso é rolagem inútil numa lista de
  // pílulas — material de aula é sempre da aula da semana.
  useEffect(() => {
    if (!visible) { setEncontrosOpcoes([]); return; }
    const limite = new Date();
    limite.setDate(limite.getDate() - 60);
    supabase.from('grupo_eventos')
      .select('id, titulo, data')
      .eq('grupo', grupo)
      .gte('data', limite.toISOString().slice(0, 10))
      .order('data', { ascending: false })
      .limit(20)
      .then(({ data }) => setEncontrosOpcoes((data ?? []) as EncontroOpcao[]));
  }, [visible, grupo]);

  useEffect(() => {
    if (!visible || !encontroParaEditar) return;
    const e = encontroParaEditar;
    setSecao('encontro');
    setEncTitulo(e.titulo);
    setEncDescricao(e.descricao ?? '');
    setEncData(isoParaDataBR(e.dataISO));
    setEncHorario(e.horario);
    // Vem do Postgres como HH:MM:SS; o campo só quer HH:MM.
    setEncHoraInicio(e.horaInicio ? e.horaInicio.slice(0, 5) : '');
    setEncLocal(e.local);
    setEncLink(e.linkOnline ?? '');
    setEncRoteiro(e.roteiro ?? '');
    setEncTipo(e.tipo);
    setEncImagemLocal(null);
    setEncImagemUrl(e.imagemUrl ?? null);
    setEncNaAgenda(!!e.naAgenda);
    // Na edição, mandar de novo no chat é opcional (desligado): uma correção
    // de horário não precisa de um segundo cartão no chat.
    setEncNoChat(false);
  }, [visible, encontroParaEditar?.id]);

  useEffect(() => {
    if (!visible || !devocionalParaEditar) return;
    const d = devocionalParaEditar;
    setSecao('devocional');
    setDevTitulo(d.titulo ?? '');
    setDevVersiculo(d.versiculo ?? '');
    setDevReferencia(d.referencia ?? '');
    setDevTexto(d.texto ?? '');
    setDevImagemLocal(null);
    setDevImagemUrl(d.imagem_url ?? null);
    setDevSerie(d.serie_id ?? null);
  }, [visible, devocionalParaEditar?.id]);

  const carregarSeries = async () => {
    const { data } = await supabase.from('devocional_series').select('*')
      .eq('grupo', grupo).eq('ativa', true).order('ordem', { ascending: false });
    setDevSeries((data as SerieDevocional[]) ?? []);
  };
  useEffect(() => { if (visible) carregarSeries(); else setDevSeries([]); }, [visible, grupo]);

  // Nome e total acompanham a série escolhida (dá para corrigir o nome aqui).
  useEffect(() => {
    const sr = devSeries.find(x => x.id === devSerie);
    setDevSerieNome(sr?.titulo ?? '');
    setDevSerieTotal(sr?.total_devocionais ? String(sr.total_devocionais) : '');
  }, [devSerie, devSeries]);

  // Cria a série nova (ou grava a correção do nome) e devolve o id e o número
  // deste devocional nela.
  const resolverSerie = async (): Promise<{ serie_id: string | null; ordem_na_serie: number | null }> => {
    if (!devSerie) return { serie_id: null, ordem_na_serie: null };
    const dados = { titulo: devSerieNome.trim(), total_devocionais: devSerieTotal ? Number(devSerieTotal) : null };
    if (devSerie === 'nova') {
      const ordem = Math.max(0, ...devSeries.map(x => x.ordem ?? 0)) + 1;
      const { data, error } = await supabase.from('devocional_series')
        .insert({ ...dados, grupo, ordem, ativa: true }).select('*').single();
      if (error) throw error;
      // Já fica escolhida: se o devocional falhar, tentar de novo não duplica a série.
      setDevSeries(prev => [data as SerieDevocional, ...prev]);
      setDevSerie(data.id);
      return { serie_id: data.id, ordem_na_serie: 1 };
    }
    const atual = devSeries.find(x => x.id === devSerie);
    if (atual && (atual.titulo !== dados.titulo || (atual.total_devocionais ?? null) !== dados.total_devocionais)) {
      const { error } = await supabase.from('devocional_series').update(dados).eq('id', devSerie);
      if (error) throw error;
    }
    if (devocionalParaEditar?.serie_id === devSerie) {
      return { serie_id: devSerie, ordem_na_serie: devocionalParaEditar.ordem_na_serie ?? null };
    }
    return { serie_id: devSerie, ordem_na_serie: await proximaOrdemDaSerie(devSerie) };
  };

  const publicarAviso = async () => {
    if (!avisoTitulo.trim() || !avisoTexto.trim()) { Alert.alert('Atenção', 'Preencha o título e o texto do aviso.'); return; }
    setSaving(true);
    const { error } = await supabase.from('avisos').insert({
      titulo: avisoTitulo.trim(), texto: avisoTexto.trim(), tipo: avisoTipo, data: new Date().toISOString(), grupo,
      // Rótulo sem link não vira botão — ver o mesmo comentário no AdminScreen.
      cta_texto: avisoCtaUrl.trim() ? (avisoCtaTexto.trim() || null) : null,
      cta_url: avisoCtaUrl.trim() || null,
    });
    setSaving(false);
    if (error) { Alert.alert('Erro', error.message); return; }
    Alert.alert('Enviado', `Notificação publicada só pro grupo ${grupoNome}.`);
    setAvisoTitulo(''); setAvisoTexto(''); setAvisoCtaTexto(''); setAvisoCtaUrl('');
    onSaved?.();
  };

  const publicarDevocional = async () => {
    if (!devTitulo.trim() || !devVersiculo.trim() || !devReferencia.trim() || !devTexto.trim()) {
      Alert.alert('Atenção', 'Preencha todos os campos do devocional.'); return;
    }
    if (devSerie && !devSerieNome.trim()) { Alert.alert('Atenção', 'Dê um nome para a série.'); return; }
    setSaving(true);
    let imagemUrl = devImagemUrl;
    if (devImagemLocal) {
      try {
        imagemUrl = await enviarImagemDoGrupo('devocionais', grupo, devImagemLocal);
      } catch (e: any) {
        setSaving(false);
        Alert.alert('Erro', `Não foi possível enviar a imagem. ${e?.message ?? ''}`.trim());
        return;
      }
    }
    let serie: { serie_id: string | null; ordem_na_serie: number | null };
    try {
      serie = await resolverSerie();
    } catch (e: any) {
      setSaving(false);
      Alert.alert('Erro', `Não foi possível salvar a série. ${e?.message ?? ''}`.trim());
      return;
    }
    const campos = {
      ...serie,
      titulo: devTitulo.trim(), versiculo: devVersiculo.trim(), referencia: devReferencia.trim(),
      texto: devTexto.trim(), imagem_url: imagemUrl,
    };
    if (devocionalParaEditar) {
      // Sem permissão, a RLS não dá erro: só não altera nada. Por isso o select.
      const { data, error } = await supabase.from('devocionais')
        .update(campos).eq('id', devocionalParaEditar.id).eq('grupo', grupo).select('id');
      setSaving(false);
      if (error || !data?.length) { Alert.alert('Erro', error?.message ?? 'Não foi possível salvar este devocional.'); return; }
      Alert.alert('Salvo', 'Devocional atualizado. O grupo não recebe notificação de novo.');
      onSaved?.();
      onClose();
      return;
    }
    // Sem imagem, o gatilho `devocional_define_imagem` escolhe uma foto pelo tema.
    const { error } = await supabase.from('devocionais').insert({
      ...campos, autor: 'Peniel Church', data: new Date().toISOString(), grupo,
    });
    setSaving(false);
    if (error) { Alert.alert('Erro', error.message); return; }
    Alert.alert('Publicado', `Devocional publicado pro grupo ${grupoNome}.`);
    setDevTitulo(''); setDevVersiculo(''); setDevReferencia(''); setDevTexto('');
    setDevImagemLocal(null); setDevImagemUrl(null); setDevSerie(null);
    carregarSeries();
    onSaved?.();
  };

  const publicarShort = async () => {
    if (!shortTitulo.trim() || !shortUrl.trim()) { Alert.alert('Atenção', 'Preencha o título e o link do vídeo.'); return; }
    setSaving(true);
    const { error } = await supabase.from('shorts_videos').insert({
      titulo: shortTitulo.trim(), url: shortUrl.trim(), plataforma: shortPlataforma, grupo,
    });
    setSaving(false);
    if (error) { Alert.alert('Erro', error.message); return; }
    Alert.alert('Publicado', `Short publicado pro grupo ${grupoNome}.`);
    setShortTitulo(''); setShortUrl('');
    onSaved?.();
  };

  const escolherMaterial = async () => {
    try {
      const a = await escolherArquivo();
      if (!a) return;
      if (a.tamanho && a.tamanho > MATERIAL_MAX_BYTES) {
        Alert.alert('Arquivo grande demais', 'Esse arquivo passa de 200 MB. Para vídeo, use o YouTube e publique como short.');
        return;
      }
      setArqEscolhido(a);
    } catch {
      Alert.alert('Erro', 'Não foi possível abrir os arquivos do celular.');
    }
  };

  const enviarMaterial = async () => {
    if (!arqEscolhido || arqProgresso !== null) return;
    setArqProgresso(0);
    try {
      await enviarMaterialDoGrupo({ grupo, arquivo: arqEscolhido, titulo: arqTitulo, onProgresso: setArqProgresso });
      Alert.alert('Enviado', `O material já está em ${grupoNome} › Materiais, e o grupo recebe o aviso no celular.`);
      setArqEscolhido(null); setArqTitulo('');
    } catch (e: any) {
      Alert.alert('Não foi possível enviar', e?.message || 'Confira a internet e tente de novo.');
    } finally {
      setArqProgresso(null);
    }
  };

  const publicarMaterial = async () => {
    if (!materialTitulo.trim() || !materialUrl.trim()) { Alert.alert('Atenção', 'Preencha o título e o link do material.'); return; }
    setSaving(true);
    const { error } = await supabase.from('grupo_arquivos').insert({
      titulo: materialTitulo.trim(), url: materialUrl.trim(), grupo,
      evento_id: materialEvento,
    });
    setSaving(false);
    if (error) { Alert.alert('Erro', error.message); return; }
    Alert.alert('Publicado', `Material publicado pro grupo ${grupoNome}.`);
    setMaterialTitulo(''); setMaterialUrl(''); setMaterialEvento(null);
    onSaved?.();
  };

  // "Próximos Eventos" é a PRIMEIRA seção de toda aba de grupo, e ficava
  // permanentemente vazia: `grupo_eventos` só era lida, não havia insert em
  // tela nenhuma do app. O gatilho `evento_grupo_no_mural` (migração
  // 20260908230000) já existia esperando por este insert — ele espelha o
  // encontro em `avisos` com `grupo` preenchido, e é assim que o push sai
  // para quem é do grupo, e só para quem é do grupo.
  const publicarEncontro = async () => {
    if (!encTitulo.trim() || !encData.trim() || !encHorario.trim() || !encLocal.trim()) {
      Alert.alert('Atenção', 'Preencha título, data, horário e local do encontro.'); return;
    }
    const iso = dataBRparaISO(encData);
    if (!iso) { Alert.alert('Atenção', 'A data precisa estar no formato DD/MM/AAAA.'); return; }

    // Hora de início é opcional, mas digitada errado ela some sem avisar e o
    // lembrete nunca sai — por isso reclama em vez de gravar null calado.
    const hora = encHoraInicio.trim() ? horaValida(encHoraInicio) : '';
    if (encHoraInicio.trim() && !hora) {
      Alert.alert('Atenção', 'A hora de início precisa estar no formato HH:MM (ex: 20:00).'); return;
    }

    setSaving(true);
    let imagemUrl = encImagemUrl;
    if (encImagemLocal) {
      try {
        imagemUrl = await enviarImagemDoGrupo('eventos', grupo, encImagemLocal);
      } catch (e: any) {
        setSaving(false);
        Alert.alert('Erro', `Não foi possível enviar a imagem. ${e?.message ?? ''}`.trim());
        return;
      }
    }

    const campos = {
      titulo: encTitulo.trim(),
      descricao: encDescricao.trim() || null,
      data: iso,
      horario: encHorario.trim(),
      hora_inicio: hora || null,
      local: encLocal.trim(),
      link_online: encLink.trim() || null,
      roteiro: encRoteiro.trim() || null,
      tipo: encTipo,
      imagem_url: imagemUrl,
      grupo,
    };

    // Editando: `update`, e NÃO um insert seguido de delete. O gatilho
    // `evento_grupo_no_mural` dispara no insert — refazer a linha mandaria um
    // push novo a cada correção de horário, e o grupo receberia "Novo
    // encontro" três vezes pelo mesmo encontro.
    let eventoId = encontroParaEditar?.id ?? null;
    if (encontroParaEditar) {
      const { error } = await supabase.from('grupo_eventos').update(campos).eq('id', encontroParaEditar.id);
      if (error) { setSaving(false); Alert.alert('Erro', error.message); return; }
    } else {
      const { data, error } = await supabase.from('grupo_eventos').insert(campos).select('id').single();
      if (error || !data) { setSaving(false); Alert.alert('Erro', error?.message ?? 'Não foi possível salvar.'); return; }
      eventoId = data.id;
    }

    // Agenda da igreja + cartão no chat do grupo (10/12/2026). Na edição a
    // função também tira da Agenda quando o líder desligou a opção.
    let avisoExtra = '';
    const mexeNaAgenda = encNaAgenda || !!encontroParaEditar?.naAgenda;
    if (eventoId && (mexeNaAgenda || encNoChat)) {
      const { error } = await supabase.rpc('publicar_evento_do_grupo', {
        p_evento: eventoId, p_agenda: encNaAgenda, p_chat: encNoChat, p_cor: cor,
      });
      if (error) avisoExtra = '\n\nO evento foi salvo, mas não deu para colocar na Agenda/chat agora. Tente editar e salvar de novo.';
      else {
        const partes = [encNaAgenda ? 'na Agenda da igreja' : null, encNoChat ? `no chat do ${grupoNome}` : null].filter(Boolean);
        if (partes.length) avisoExtra = `\n\nTambém foi ${encontroParaEditar ? 'atualizado' : 'colocado'} ${partes.join(' e ')}.`;
      }
    }
    setSaving(false);
    Alert.alert(
      encontroParaEditar ? 'Salvo' : 'Publicado',
      (encontroParaEditar
        ? 'Encontro atualizado. O grupo não recebe notificação nova por uma correção.'
        : `Encontro publicado pro grupo ${grupoNome}.`) + avisoExtra,
    );
    setEncTitulo(''); setEncDescricao(''); setEncData(''); setEncHorario(''); setEncHoraInicio('');
    setEncLocal(''); setEncLink(''); setEncRoteiro('');
    setEncImagemLocal(null); setEncImagemUrl(null); setEncNaAgenda(true); setEncNoChat(true);
    onSaved?.();
    if (encontroParaEditar) onClose();
  };

  const SECOES: { id: Secao; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
    { id: 'aviso', label: 'Aviso', icon: 'megaphone-outline' },
    // "Evento" (10/12/2026): é onde o líder cria o evento do grupo, com imagem.
    { id: 'encontro', label: 'Evento', icon: 'calendar-outline' },
    { id: 'devocional', label: 'Devocional', icon: 'book-outline' },
    { id: 'short', label: 'Short', icon: 'film-outline' },
    { id: 'material', label: 'Material', icon: 'document-text-outline' },
  ];

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={s.overlay}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ width: '100%', maxHeight: '90%' }}>
          <View style={s.sheet}>
            <View style={s.header}>
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={s.title}>Admin do Grupo</Text>
                <Text style={s.subtitle}>{grupoNome} · só quem está no grupo vê o que você postar aqui</Text>
              </View>
              <TouchableOpacity onPress={onClose}>
                <Ionicons name="close" size={22} color={C.textMuted} />
              </TouchableOpacity>
            </View>

            <View style={s.tabBar}>
              {SECOES.map(sec => (
                <TouchableOpacity
                  key={sec.id}
                  style={[s.tabItem, secao === sec.id && { borderBottomWidth: 2, borderBottomColor: cor }]}
                  onPress={() => setSecao(sec.id)}
                >
                  <Ionicons name={sec.icon} size={16} color={secao === sec.id ? cor : C.textMuted} />
                  <Text style={[s.tabLabel, secao === sec.id && { color: cor, fontWeight: '700' }]}>{sec.label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={{ marginTop: 14, flexShrink: 1 }}>
              {secao === 'aviso' && (
                <>
                  <View style={s.fieldWrap}>
                    <Text style={s.fieldLabel}>Tipo</Text>
                    <View style={s.pillsRow}>
                      {/* Sem "Evento" aqui (10/12/2026): evento se cria na aba "Evento" de cima,
                          com imagem, Agenda e chat — o tipo repetido confundia. */}
                      {(['geral', 'urgente'] as const).map(tp => (
                        <TouchableOpacity key={tp} style={[s.pill, avisoTipo === tp && { backgroundColor: cor + '22', borderColor: cor }]} onPress={() => setAvisoTipo(tp)}>
                          <Text style={[s.pillText, avisoTipo === tp && { color: cor, fontWeight: '700' }]}>
                            {tp === 'geral' ? '📢 Geral' : '🚨 Urgente'}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                  <Field s={s} C={C} label="Título" value={avisoTitulo} onChangeText={setAvisoTitulo} placeholder="Ex: Encontro de sábado adiado" />
                  <Field s={s} C={C} label="Texto" value={avisoTexto} onChangeText={setAvisoTexto} placeholder="Detalhes do aviso..." multiline height={100} />
                  <Field
                    s={s} C={C} label="Link do botão (opcional)" value={avisoCtaUrl} onChangeText={setAvisoCtaUrl}
                    placeholder="https://us02web.zoom.us/j/..." autoCapitalize="none"
                  />
                  {!!avisoCtaUrl.trim() && (
                    <Field
                      s={s} C={C} label="Texto do botão" value={avisoCtaTexto} onChangeText={setAvisoCtaTexto}
                      placeholder="Ex: Entrar no Zoom"
                    />
                  )}
                  <Text style={s.hint}>Quem está no grupo {grupoNome} recebe push na hora. Mais ninguém vê esse aviso. Com um link preenchido, o aviso ganha um botão no sininho.</Text>
                  <SaveBtn s={s} cor={cor} saving={saving} onPress={publicarAviso} label="Enviar aviso ao grupo" icon="megaphone-outline" />
                </>
              )}

              {secao === 'encontro' && (
                <>
                  <View style={s.fieldWrap}>
                    <Text style={s.fieldLabel}>Tipo</Text>
                    <View style={s.pillsRow}>
                      {(['presencial', 'online', 'casa'] as const).map(tp => (
                        <TouchableOpacity key={tp} style={[s.pill, encTipo === tp && { backgroundColor: cor + '22', borderColor: cor }]} onPress={() => setEncTipo(tp)}>
                          <Text style={[s.pillText, encTipo === tp && { color: cor, fontWeight: '700' }]}>
                            {tp === 'presencial' ? '⛪ Na igreja' : tp === 'online' ? '💻 Online' : '🏠 Em casa'}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                  <Field s={s} C={C} label="Título" value={encTitulo} onChangeText={setEncTitulo} placeholder="Ex: Café da manhã das mulheres" />
                  <CampoImagem
                    s={s} C={C} cor={cor} label="Imagem do evento (opcional)" uri={encImagemLocal ?? encImagemUrl}
                    onEscolher={setEncImagemLocal} onTirar={() => { setEncImagemLocal(null); setEncImagemUrl(null); }}
                  />
                  <Field s={s} C={C} label="Data" value={encData} onChangeText={setEncData} placeholder="DD/MM/AAAA" keyboardType="numbers-and-punctuation" />
                  <Field s={s} C={C} label="Horário" value={encHorario} onChangeText={setEncHorario} placeholder="Ex: 10h às 12h" />
                  <Field
                    s={s} C={C} label="Hora de início (opcional)" value={encHoraInicio} onChangeText={setEncHoraInicio}
                    placeholder="HH:MM — ex: 20:00" keyboardType="numbers-and-punctuation"
                  />
                  <Field
                    s={s} C={C} label="Local" value={encLocal} onChangeText={setEncLocal}
                    placeholder={encTipo === 'online' ? 'Ex: Zoom' : encTipo === 'casa' ? 'Ex: casa da Ana — Reading' : 'Ex: Salão da igreja'}
                  />
                  <Field
                    s={s} C={C} label="Link do Zoom (opcional)" value={encLink} onChangeText={setEncLink}
                    placeholder="https://zoom.us/j/..." autoCapitalize="none"
                  />
                  <Field s={s} C={C} label="Descrição (opcional)" value={encDescricao} onChangeText={setEncDescricao} placeholder="Detalhes, o que levar..." multiline height={90} />
                  <Field
                    s={s} C={C} label="Roteiro da aula (opcional)" value={encRoteiro} onChangeText={setEncRoteiro}
                    placeholder={'Ex:\n1. Leitura de Romanos 8\n2. Perguntas de discussão\n3. Oração final'}
                    multiline height={120}
                  />
                  <View style={s.opcaoLinha}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.opcaoTitulo}>Mostrar na Agenda da igreja</Text>
                      <Text style={s.opcaoSub}>Todos veem na Agenda, como evento especial, com a imagem.</Text>
                    </View>
                    <Switch value={encNaAgenda} onValueChange={setEncNaAgenda} trackColor={{ true: cor, false: C.border }} />
                  </View>
                  <View style={s.opcaoLinha}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.opcaoTitulo}>{encontroParaEditar ? `Mandar de novo no chat do ${grupoNome}` : `Compartilhar no chat do ${grupoNome}`}</Text>
                      <Text style={s.opcaoSub}>Vai como cartão de evento, com a data, o horário e o local.</Text>
                    </View>
                    <Switch value={encNoChat} onValueChange={setEncNoChat} trackColor={{ true: cor, false: C.border }} />
                  </View>
                  <Text style={s.hint}>
                    Com a hora de início preenchida, quem é do grupo recebe um lembrete 30 minutos antes, com o link junto. Sem ela, o encontro continua normal — só não tem lembrete.
                  </Text>
                  <Text style={s.hint}>
                    {encontroParaEditar
                      ? 'Correção de encontro já publicado: o grupo não recebe notificação de novo.'
                      : `Aparece em "Próximos Eventos" da aba ${grupoNome} e some sozinho depois que a data passa. Quem está no grupo recebe push.`}
                  </Text>
                  <SaveBtn s={s} cor={cor} saving={saving} onPress={publicarEncontro} label={encontroParaEditar ? 'Salvar alterações' : 'Publicar encontro'} icon="calendar-outline" />
                </>
              )}

              {secao === 'devocional' && (
                <>
                  <Field s={s} C={C} label="Título" value={devTitulo} onChangeText={setDevTitulo} placeholder="Ex: Confiando no tempo de Deus" />
                  <CampoImagem
                    s={s} C={C} cor={cor} label="Imagem do devocional (opcional)" uri={devImagemLocal ?? devImagemUrl}
                    onEscolher={setDevImagemLocal} onTirar={() => { setDevImagemLocal(null); setDevImagemUrl(null); }}
                    dica={devocionalParaEditar
                      ? 'Formato ideal: deitada, 1600 × 800.'
                      : 'Formato ideal: deitada, 1600 × 800. Sem imagem, o app escolhe uma foto pelo tema.'}
                  />
                  <Field s={s} C={C} label="Versículo" value={devVersiculo} onChangeText={setDevVersiculo} placeholder='Ex: "Tudo posso naquele que me fortalece."' multiline height={70} />
                  <Field s={s} C={C} label="Referência" value={devReferencia} onChangeText={setDevReferencia} placeholder="Ex: Filipenses 4:13" />
                  <Field s={s} C={C} label="Reflexão" value={devTexto} onChangeText={setDevTexto} placeholder="Escreva a reflexão do devocional..." multiline height={110} />
                  <View style={s.fieldWrap}>
                    <Text style={s.fieldLabel}>Série (opcional)</Text>
                    <View style={s.pillsRow}>
                      {[{ id: null, titulo: 'Sem série' }, ...devSeries, { id: 'nova', titulo: '+ Nova série' }].map(op => {
                        const ativo = devSerie === op.id;
                        return (
                          <TouchableOpacity
                            key={op.id ?? 'sem'}
                            style={[s.pill, ativo && { backgroundColor: cor, borderColor: cor }]}
                            onPress={() => setDevSerie(op.id)}
                          >
                            <Text style={[s.pillText, ativo && { color: '#fff' }]}>{op.titulo}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                  {!!devSerie && (
                    <>
                      <Field s={s} C={C} label="Nome da série" value={devSerieNome} onChangeText={setDevSerieNome} placeholder="Ex: Firmes na fé" />
                      <Field
                        s={s} C={C} label="Quantos devocionais terá (opcional)" value={devSerieTotal}
                        onChangeText={v => setDevSerieTotal(v.replace(/\D/g, ''))} placeholder="Ex: 7" keyboardType="number-pad"
                      />
                    </>
                  )}
                  <Text style={s.hint}>
                    Em "Ver todos", cada série vira um card com os seus devocionais em ordem. Os que não têm série ficam juntos em "Outros devocionais".
                  </Text>
                  <SaveBtn s={s} cor={cor} saving={saving} onPress={publicarDevocional} label={devocionalParaEditar ? 'Salvar alterações' : 'Publicar devocional'} icon="book-outline" />
                </>
              )}

              {secao === 'short' && (
                <>
                  <View style={s.fieldWrap}>
                    <Text style={s.fieldLabel}>Plataforma</Text>
                    <View style={s.pillsRow}>
                      {(['youtube', 'instagram'] as const).map(p => (
                        <TouchableOpacity key={p} style={[s.pill, shortPlataforma === p && { backgroundColor: cor + '22', borderColor: cor }]} onPress={() => setShortPlataforma(p)}>
                          <Text style={[s.pillText, shortPlataforma === p && { color: cor, fontWeight: '700' }]}>
                            {p === 'youtube' ? '▶️ YouTube Shorts' : '📸 Instagram Reels'}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                  <Field s={s} C={C} label="Título" value={shortTitulo} onChangeText={setShortTitulo} placeholder="Ex: 1 minuto de fé" />
                  <Field
                    s={s} C={C}
                    label="Link do vídeo" value={shortUrl} onChangeText={setShortUrl}
                    placeholder={shortPlataforma === 'youtube' ? 'https://youtube.com/shorts/...' : 'https://instagram.com/reel/...'}
                    autoCapitalize="none"
                  />
                  <SaveBtn s={s} cor={cor} saving={saving} onPress={publicarShort} label="Publicar short" icon="film-outline" />
                </>
              )}

              {secao === 'material' && (
                <>
                  {binarioTemSeletorDeArquivos() ? (
                    <>
                      <TouchableOpacity
                        style={[s.arqCaixa, { borderColor: arqEscolhido ? cor : C.border }]}
                        onPress={escolherMaterial}
                        disabled={arqProgresso !== null}
                        accessibilityRole="button"
                      >
                        <Ionicons name={arqEscolhido ? 'document-attach-outline' : 'folder-open-outline'} size={26} color={cor} />
                        <View style={{ flex: 1 }}>
                          <Text style={s.arqNome} numberOfLines={2}>{arqEscolhido ? arqEscolhido.nome : 'Escolher arquivo do celular'}</Text>
                          <Text style={s.arqInfo}>
                            {arqEscolhido
                              ? (arqEscolhido.tamanho ? formatarTamanho(arqEscolhido.tamanho) + ' · ' : '') + 'toque para trocar'
                              : 'PDF, apostila, slides, áudio… até 200 MB'}
                          </Text>
                        </View>
                      </TouchableOpacity>
                      {arqEscolhido && (
                        <Field s={s} C={C} label="Título (opcional)" value={arqTitulo} onChangeText={setArqTitulo} placeholder="Ex: Apostila da aula 3" />
                      )}
                      {arqProgresso !== null && (
                        <View style={s.arqBarraFundo}>
                          <View style={[s.arqBarra, { width: `${Math.round(arqProgresso * 100)}%`, backgroundColor: cor }]} />
                        </View>
                      )}
                      <SaveBtn
                        s={s} cor={arqEscolhido ? cor : C.border} saving={arqProgresso !== null} icon="cloud-upload-outline"
                        label={arqProgresso !== null ? `Enviando… ${Math.round(arqProgresso * 100)}%` : 'Enviar para o grupo'}
                        onPress={arqEscolhido ? enviarMaterial : escolherMaterial}
                      />
                      <Text style={[s.hint, { marginTop: 8, marginBottom: 18 }]}>O arquivo vai para a pasta do grupo {grupoNome} no Drive da igreja, aparece aqui na hora e o grupo recebe push. Ninguém precisa pedir acesso.</Text>
                    </>
                  ) : (
                    <>
                      <SaveBtn
                        s={s} cor={cor} saving={false} icon="cloud-upload-outline" label="Enviar arquivo (PDF, apostila…)"
                        onPress={() => Linking.openURL(`${PAGINA_ENVIO}?grupo=${encodeURIComponent(grupo)}`)
                          .catch(() => Alert.alert('Erro', 'Não foi possível abrir a página de envio.'))}
                      />
                      <Text style={[s.hint, { marginTop: 8, marginBottom: 18 }]}>Abre a página de envio no navegador. Entre com o mesmo login do app: o arquivo vai para a pasta do grupo {grupoNome} no Drive da igreja, aparece aqui na hora e o grupo recebe push. Ninguém precisa pedir acesso.</Text>
                    </>
                  )}
                  <Text style={[s.hint, { marginTop: 0, fontWeight: '700' }]}>Ou publique um link:</Text>
                  <Field s={s} C={C} label="Título" value={materialTitulo} onChangeText={setMaterialTitulo} placeholder="Ex: Apostila da aula 3 (PDF)" />
                  <Field
                    s={s} C={C}
                    label="Link" value={materialUrl} onChangeText={setMaterialUrl}
                    placeholder="Cole aqui o link do PDF (Google Drive, WeTransfer...)"
                    autoCapitalize="none"
                  />
                  {encontrosOpcoes.length > 0 && (
                    <View style={s.fieldWrap}>
                      <Text style={s.fieldLabel}>Prender a uma aula (opcional)</Text>
                      <View style={s.pillsRow}>
                        <TouchableOpacity
                          style={[s.pill, materialEvento === null && { backgroundColor: cor + '22', borderColor: cor }]}
                          onPress={() => setMaterialEvento(null)}
                        >
                          <Text style={[s.pillText, materialEvento === null && { color: cor, fontWeight: '700' }]}>Solto no grupo</Text>
                        </TouchableOpacity>
                        {encontrosOpcoes.map(e => (
                          <TouchableOpacity
                            key={e.id}
                            style={[s.pill, materialEvento === e.id && { backgroundColor: cor + '22', borderColor: cor }]}
                            onPress={() => setMaterialEvento(e.id)}
                          >
                            <Text style={[s.pillText, materialEvento === e.id && { color: cor, fontWeight: '700' }]}>
                              {e.data.slice(8, 10)}/{e.data.slice(5, 7)} · {e.titulo}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                  )}
                  <Text style={s.hint}>Para um link de fora (site, vídeo, arquivo de outro lugar). Só quem está no grupo {grupoNome} vê. Preso a uma aula, o material aparece também dentro daquela aula.</Text>
                  <SaveBtn s={s} cor={cor} saving={saving} onPress={publicarMaterial} label="Publicar material" icon="document-text-outline" />
                </>
              )}

              <View style={{ height: 20 }} />
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

function Field({ s, C, label, value, onChangeText, placeholder, multiline, height, autoCapitalize, keyboardType }: {
  s: ReturnType<typeof buildStyles>; C: PaletaGrupoAdmin;
  label: string; value: string; onChangeText: (t: string) => void; placeholder: string;
  multiline?: boolean; height?: number; autoCapitalize?: 'none' | 'sentences';
  keyboardType?: TextInputProps['keyboardType'];
}) {
  return (
    <View style={s.fieldWrap}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TextInput
        style={[s.fieldInput, multiline ? { height, textAlignVertical: 'top', paddingTop: 10 } : null]}
        placeholder={placeholder} placeholderTextColor={C.placeholder}
        value={value} onChangeText={onChangeText} multiline={multiline} autoCapitalize={autoCapitalize}
        keyboardType={keyboardType}
      />
    </View>
  );
}

function CampoImagem({ s, C, cor, label, uri, onEscolher, onTirar, dica }: {
  s: ReturnType<typeof buildStyles>; C: PaletaGrupoAdmin; cor: string; label: string;
  uri: string | null; onEscolher: (uri: string) => void; onTirar: () => void; dica?: string;
}) {
  const escolher = async () => { const u = await escolherImagem(); if (u) onEscolher(u); };
  return (
    <View style={s.fieldWrap}>
      <Text style={s.fieldLabel}>{label}</Text>
      {uri ? (
        <View>
          <Image source={{ uri }} style={s.capaPreview} resizeMode="cover" />
          <View style={{ flexDirection: 'row', gap: 16, marginTop: 8 }}>
            <TouchableOpacity onPress={escolher}>
              <Text style={{ color: cor, fontWeight: '700' }}>Trocar imagem</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={onTirar}>
              <Text style={{ color: C.textMuted, fontWeight: '700' }}>Tirar imagem</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <TouchableOpacity style={[s.capaBotao, { borderColor: cor }]} onPress={escolher}>
          <Ionicons name="image-outline" size={20} color={cor} />
          <Text style={{ color: cor, fontWeight: '700' }}>Escolher imagem</Text>
        </TouchableOpacity>
      )}
      {!!dica && <Text style={[s.hint, { marginTop: 8, marginBottom: 0 }]}>{dica}</Text>}
    </View>
  );
}

function SaveBtn({ s, cor, saving, onPress, label, icon }: {
  s: ReturnType<typeof buildStyles>; cor: string; saving: boolean; onPress: () => void; label: string; icon: keyof typeof Ionicons.glyphMap;
}) {
  return (
    <TouchableOpacity style={[s.saveBtn, { backgroundColor: cor }, saving && { opacity: 0.7 }]} onPress={onPress} disabled={saving}>
      {saving ? <ActivityIndicator color="#fff" /> : (
        <><Ionicons name={icon} size={18} color="#fff" /><Text style={s.saveBtnText}>{label}</Text></>
      )}
    </TouchableOpacity>
  );
}

function buildStyles(C: PaletaGrupoAdmin) { return StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { flexShrink: 1, backgroundColor: C.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 30 },
  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 14 },
  title: { fontSize: 17, fontWeight: '800', color: C.text },
  subtitle: { fontSize: 11, color: C.textMuted, marginTop: 3 },
  tabBar: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: C.border },
  // Empilhado (ícone em cima) porque com cinco abas o rótulo ao lado do
  // ícone não cabe num celular estreito e quebra a linha.
  tabItem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, paddingVertical: 8 },
  tabLabel: { fontSize: 11, color: C.textMuted, fontWeight: '500' },
  fieldWrap: { marginBottom: 14 },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: C.textMuted, marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.4 },
  fieldInput: { borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, fontSize: 15, color: C.text, backgroundColor: C.inputBg },
  pillsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { borderWidth: 1, borderColor: C.border, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7, backgroundColor: C.inputBg },
  pillText: { fontSize: 12, color: C.textMuted, fontWeight: '600' },
  hint: { fontSize: 11, color: C.textMuted, marginBottom: 10, marginTop: -6, lineHeight: 16 },
  capaPreview: { width: '100%', aspectRatio: 2, borderRadius: 12, backgroundColor: C.inputBg },
  capaBotao: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1.5, borderStyle: 'dashed', borderRadius: 12, paddingVertical: 18 },
  opcaoLinha: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, marginBottom: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border },
  opcaoTitulo: { fontSize: 14, fontWeight: '700', color: C.text },
  opcaoSub: { fontSize: 11.5, color: C.textMuted, marginTop: 2, lineHeight: 16 },
  arqCaixa: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1.5, borderStyle: 'dashed', borderRadius: 14, padding: 14, marginBottom: 14, backgroundColor: C.inputBg },
  arqNome: { fontSize: 14, fontWeight: '700', color: C.text },
  arqInfo: { fontSize: 12, color: C.textMuted, marginTop: 2 },
  arqBarraFundo: { height: 6, borderRadius: 3, backgroundColor: C.border, overflow: 'hidden', marginBottom: 12 },
  arqBarra: { height: 6, borderRadius: 3 },
  saveBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 14, paddingVertical: 14, marginTop: 4 },
  saveBtnText: { fontSize: 15, fontWeight: '700', color: '#fff' },
}); }
