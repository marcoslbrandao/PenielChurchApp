// Planos de leitura na aba Biblia (07/12/2026): cartao do plano ativo,
// escolha de plano (catalogo) e plano da igreja. As leituras dos planos
// "gerados" vem de lib/planosLeitura.ts; as dos tematicos, de
// planos_leitura_dias. Progresso pelas RPCs plano_* (data de Londres).

import { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, Modal, ScrollView, Alert, StyleSheet, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useFocusEffect } from '@react-navigation/native';
import { supabase } from '../lib/supabase';
import PlanoTematicoEditor from './PlanoTematicoEditor';
import PlanoLembrete from './PlanoLembrete';
import { diasDoPlano, rotuloDia, rotuloTrecho, capituloNoDia, type DiaDoPlano, type Trecho } from '../lib/planosLeitura';

export type PlanoEstado = {
  plano_id: string; dia_atual: number; total: number;
  lido_hoje: boolean; sequencia: number; dias_sem_ler: number | null;
};
export type PlanoCatalogo = {
  id: string; titulo: string; descricao: string | null; dias: number;
  tipo: 'gerado' | 'tematico'; da_igreja: boolean; ativo?: boolean; leitores: number; meu_dia: number | null;
  grupo?: string | null; so_grupo?: boolean; pode_editar?: boolean; do_meu_grupo?: boolean;
};
export type PaletaPlano = {
  cardBg: string; cardBorder: string; chipBg: string; textPrimary: string; textMuted: string;
  ouro: string; ouroTexto: string; ouroBotaoTexto: string; planoMarca: string; linha: string; iconeSuave: string;
};

/** Nome do grupo para o selo do plano ("Peniel Alive"). */
const CHAVE_GRUPO: Record<string, [string, string]> = {
  mulheres: ['grupos.mulheresNome', 'Grupo de Mulheres'],
  homens: ['grupos.homensNome', 'Grupo de Homens'],
  jovens: ['grupos.jovensNome', 'Peniel Alive'],
  estudo_biblico: ['grupos.estudoBiblicoNome', 'Estudo Bíblico'],
  infantil: ['compartilhar.infantil', 'Ministério Infantil'],
};
export function nomeDoGrupo(t: (k: string, o?: any) => string, grupo: string) {
  const c = CHAVE_GRUPO[grupo];
  return c ? t(c[0], { defaultValue: c[1] }) : grupo;
}

/** Titulo/descricao traduzidos para os planos do app; os tematicos usam o texto do banco. */
export function tituloDoPlano(t: (k: string, o?: any) => string, p: { id: string; titulo?: string; tipo?: string }) {
  return t(`planos.nomes.${p.id}`, { defaultValue: p.titulo ?? p.id });
}
function descricaoDoPlano(t: (k: string, o?: any) => string, p: PlanoCatalogo) {
  return t(`planos.desc.${p.id}`, { defaultValue: p.descricao ?? '' });
}

// ── Estado do plano (hook usado pela BibleScreen) ────────────────────────────
export function usePlanoLeitura(userId: string | undefined) {
  const [plano, setPlano] = useState<PlanoEstado | null>(null);
  const [catalogo, setCatalogo] = useState<PlanoCatalogo[]>([]);
  const [diasTematico, setDiasTematico] = useState<{ id: string; dias: DiaDoPlano[]; textos: (string | null)[] } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  // Onde a pessoa pode criar plano tematico: 'igreja' (Admin) e/ou os grupos que lidera.
  const [podeCriarEm, setPodeCriarEm] = useState<string[]>([]);

  const carregar = useCallback(async () => {
    if (!userId) { setPlano(null); setCatalogo([]); setPodeCriarEm([]); return; }
    const [e, c, g] = await Promise.all([
      supabase.rpc('plano_estado'), supabase.rpc('planos_catalogo'), supabase.rpc('planos_posso_criar'),
    ]);
    if (!e.error) setPlano((e.data as PlanoEstado) ?? null);
    if (!c.error && Array.isArray(c.data)) setCatalogo(c.data as PlanoCatalogo[]);
    if (!g.error && Array.isArray(g.data)) setPodeCriarEm(g.data as string[]);
  }, [userId]);

  useEffect(() => { carregar(); }, [carregar]);
  useFocusEffect(useCallback(() => { carregar(); }, [carregar]));

  // Leituras de um plano tematico (do banco), so quando ele e o ativo.
  useEffect(() => {
    const id = plano?.plano_id;
    if (!id || diasDoPlano(id) || diasTematico?.id === id) return;
    supabase.from('planos_leitura_dias').select('dia, trechos, texto').eq('plano_id', id).order('dia')
      .then(({ data }) => {
        if (!data) return;
        const total = plano?.total ?? data.length;
        const dias: DiaDoPlano[] = Array.from({ length: total }, () => []);
        const textos: (string | null)[] = Array.from({ length: total }, () => null);
        data.forEach((d: any) => {
          if (d.dia >= 1 && d.dia <= total) {
            dias[d.dia - 1] = Array.isArray(d.trechos) ? (d.trechos as Trecho[]) : [];
            textos[d.dia - 1] = d.texto ?? null;
          }
        });
        setDiasTematico({ id, dias, textos });
      });
  }, [plano?.plano_id, plano?.total]);

  const dias: DiaDoPlano[] = useMemo(() => {
    if (!plano) return [];
    return diasDoPlano(plano.plano_id) ?? (diasTematico?.id === plano.plano_id ? diasTematico.dias : []);
  }, [plano?.plano_id, diasTematico]);
  const textos = plano && diasTematico?.id === plano.plano_id ? diasTematico.textos : null;

  const chamar = async (fn: string, args?: any): Promise<boolean> => {
    if (ocupado) return false;
    setOcupado(true);
    const { data, error } = await supabase.rpc(fn, args);
    setOcupado(false);
    if (error) return false;
    setPlano((data as PlanoEstado) ?? null);
    return true;
  };

  return { plano, catalogo, dias, textos, ocupado, podeCriarEm, carregar, chamar };
}

export type PlanoLeitura = ReturnType<typeof usePlanoLeitura>;

/** O que o leitor mostra no fim do capitulo quando foi aberto pelo plano. */
export function planoParaLeitor(p: PlanoLeitura, diaAberto: number | null, onMarcar: () => void) {
  const { plano, dias } = p;
  if (diaAberto === null || !plano) return undefined;
  const dia = dias[diaAberto - 1];
  if (!dia) return undefined;
  const contem = (livro: string, cap: number) => capituloNoDia(dia, livro, cap);
  if (diaAberto === plano.dia_atual && !plano.lido_hoje) return { contem, estado: 'marcar' as const, onMarcar };
  if (diaAberto === plano.dia_atual - 1 && plano.lido_hoje) return { contem, estado: 'feito' as const, onMarcar: () => {} };
  return undefined;
}

// ── Cartao ────────────────────────────────────────────────────────────────────
export function PlanoCard({ p, C, logado, ehAdmin, userId, onAbrir, onPedirLogin }: {
  p: PlanoLeitura; C: PaletaPlano; logado: boolean; ehAdmin: boolean; userId?: string;
  onAbrir: (dia: number, trecho: Trecho) => void; onPedirLogin: () => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const st = useMemo(() => estilos(C), [C]);
  const [escolher, setEscolher] = useState(false);
  const [verTodos, setVerTodos] = useState(false);
  const { plano, catalogo, dias, textos, ocupado, chamar } = p;
  const daIgreja = catalogo.find(c => c.da_igreja);
  const infoPlano = plano ? catalogo.find(c => c.id === plano.plano_id) : undefined;

  const erro = () => Alert.alert(t('biblia.erroAoSalvar'), t('biblia.planoErro'));
  const marcar = async () => { if (!(await chamar('plano_marcar'))) erro(); };
  const desfazer = async () => { if (!(await chamar('plano_desfazer'))) erro(); };
  const reiniciar = () => Alert.alert(t('biblia.reiniciarConfirmTitulo'), t('biblia.reiniciarConfirmMsg'), [
    { text: t('common.cancelar'), style: 'cancel' },
    { text: t('biblia.reiniciarPlano'), style: 'destructive', onPress: async () => { if (!(await chamar('plano_reiniciar'))) erro(); } },
  ]);
  const escolherPlano = async (id: string) => {
    setEscolher(false);
    setVerTodos(false);
    if (!(await chamar('plano_escolher', { p_plano: id }))) erro();
    p.carregar();
  };
  const pararPlano = () => Alert.alert(t('planos.pararTitulo'), t('planos.pararMsg'), [
    { text: t('common.cancelar'), style: 'cancel' },
    { text: t('planos.parar'), style: 'destructive', onPress: async () => { setEscolher(false); await chamar('plano_parar'); p.carregar(); } },
  ]);

  const modal = (
    <EscolherPlanoModal visivel={escolher} C={C} catalogo={catalogo} atual={plano?.plano_id ?? null} ehAdmin={ehAdmin} podeCriarEm={p.podeCriarEm}
      onFechar={() => setEscolher(false)} onEscolher={escolherPlano} onParar={plano ? pararPlano : undefined}
      onRecarregar={p.carregar} />
  );

  // Sem login
  if (!logado) {
    return (
      <View style={st.card}>
        <View style={st.topo}>
          <View style={{ flex: 1 }}>
            <Text style={st.titulo}>{t('planos.titulo')}</Text>
            <Text style={st.sub}>{t('biblia.facaLoginParaAcompanhar')}</Text>
          </View>
          <Ionicons name="book-outline" size={20} color={C.iconeSuave} />
        </View>
        <TouchableOpacity style={st.botao} onPress={onPedirLogin}>
          <Text style={st.botaoTexto}>{t('biblia.facaLogin')}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // Sem plano ativo: convite (com o plano da igreja em destaque)
  if (!plano) {
    return (
      <View style={st.card}>
        <View style={st.topo}>
          <View style={{ flex: 1 }}>
            <Text style={st.titulo}>{t('planos.titulo')}</Text>
            <Text style={st.sub}>{t('planos.escolhaUm')}</Text>
          </View>
          <Ionicons name="book-outline" size={20} color={C.iconeSuave} />
        </View>
        {!!daIgreja && (
          <TouchableOpacity style={st.igreja} onPress={() => escolherPlano(daIgreja.id)} disabled={ocupado}>
            <Text style={st.igrejaSelo}>{t('planos.daIgreja')}</Text>
            <Text style={st.igrejaTitulo}>{tituloDoPlano(t, daIgreja)}</Text>
            <Text style={st.sub}>
              {t('planos.nDias', { count: daIgreja.dias })}{daIgreja.leitores > 0 ? `  ·  ${t('planos.nLendo', { count: daIgreja.leitores })}` : ''}
            </Text>
            <Text style={st.igrejaComecar}>{daIgreja.meu_dia && daIgreja.meu_dia > 1 ? t('planos.continuar') : t('planos.comecar')} →</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity style={st.botao} onPress={() => setEscolher(true)}>
          <Ionicons name="list" size={15} color={C.ouroBotaoTexto} />
          <Text style={st.botaoTexto}>{t('planos.verTodos')}</Text>
        </TouchableOpacity>
        {modal}
      </View>
    );
  }

  const titulo = tituloDoPlano(t, infoPlano ?? { id: plano.plano_id });
  const total = plano.total;
  const dia = plano.dia_atual;
  const lidoHoje = plano.lido_hoje;
  const concluido = dia > total;

  const linhaDia = (d: number, ultimo: boolean) => {
    const leitura = dias[d - 1];
    const feito = d < dia;
    const destaque = d === dia && !lidoHoje;
    const sufixo = d === dia ? (lidoHoje ? t('biblia.amanhaSufixo') : t('biblia.hojeSufixo')) : '';
    return (
      <TouchableOpacity key={d} style={[st.item, ultimo && { borderBottomWidth: 0 }]}
        onPress={() => leitura?.[0] && onAbrir(d, leitura[0])} disabled={!leitura?.length}>
        <View style={[st.check, feito && st.checkFeito]}>
          {feito ? <Ionicons name="checkmark" size={12} color={C.cardBg} /> : <Ionicons name="ellipse-outline" size={12} color={C.planoMarca} />}
        </View>
        <Text style={[st.itemTexto, destaque && { color: C.planoMarca, fontWeight: '600' }]} numberOfLines={2}>
          {verTodos || total > 31 ? `${t('biblia.diaCurto', { dia: d })} · ` : ''}{leitura ? rotuloDia(leitura, lang) : '…'}{sufixo}
        </Text>
        <Ionicons name="chevron-forward" size={14} color={C.iconeSuave} />
      </TouchableOpacity>
    );
  };

  // Leituras de hoje com mais de um trecho: um botao para cada trecho.
  const hoje = !concluido ? dias[(lidoHoje ? dia - 1 : dia) - 1] : undefined;

  return (
    <View style={st.card}>
      <View style={st.topo}>
        <View style={{ flex: 1 }}>
          {infoPlano?.da_igreja && <Text style={st.igrejaSelo}>{t('planos.daIgreja')}</Text>}
          {!infoPlano?.da_igreja && !!infoPlano?.grupo && <Text style={st.igrejaSelo}>{nomeDoGrupo(t, infoPlano.grupo)}</Text>}
          <Text style={st.titulo}>{titulo}</Text>
          <Text style={st.sub}>
            {concluido ? t('biblia.planoConcluido') : t('biblia.diaXdeY', { dia: lidoHoje ? dia - 1 : dia, total })}
            {!concluido && plano.sequencia >= 2 ? `  ·  ${t('biblia.sequenciaDias', { count: plano.sequencia })}` : ''}
            {(infoPlano?.da_igreja || infoPlano?.grupo) && infoPlano.leitores > 1 ? `  ·  ${t('planos.nLendo', { count: infoPlano.leitores })}` : ''}
          </Text>
        </View>
        <Ionicons name={concluido ? 'trophy-outline' : 'book-outline'} size={20} color={concluido ? C.ouroTexto : C.iconeSuave} />
      </View>

      <View style={st.barra}>
        <View style={[st.barraFill, { width: `${Math.min(100, ((dia - 1) / total) * 100)}%` }]} />
      </View>

      {!concluido && !lidoHoje && !!plano.dias_sem_ler && plano.dias_sem_ler >= 2 && (
        <Text style={st.volta}>{t('biblia.continueDeOndeParou', { count: plano.dias_sem_ler })}</Text>
      )}

      {!concluido && (
        <View style={st.lista}>
          {verTodos
            ? Array.from({ length: total }, (_, i) => linhaDia(i + 1, i === total - 1))
            : [dia > 1 ? dia - 1 : null, dia].filter((d): d is number => d !== null).map((d, i, arr) => linhaDia(d, i === arr.length - 1))}
        </View>
      )}
      {concluido && verTodos && (
        <View style={st.lista}>{Array.from({ length: total }, (_, i) => linhaDia(i + 1, i === total - 1))}</View>
      )}

      {/* Trechos de hoje, quando sao mais de um (ex.: AT + NT) */}
      {!verTodos && !!hoje && hoje.length > 1 && (
        <View style={st.trechos}>
          {hoje.map((tr, i) => (
            <TouchableOpacity key={i} style={st.trechoChip} onPress={() => onAbrir(lidoHoje ? dia - 1 : dia, tr)}>
              <Text style={st.trechoTexto}>{rotuloTrecho(tr, lang)}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
      {!verTodos && !!textos?.[(lidoHoje ? dia - 1 : dia) - 1] && (
        <Text style={st.textoDia} numberOfLines={4}>{textos[(lidoHoje ? dia - 1 : dia) - 1]}</Text>
      )}

      <View style={st.rodape}>
        <TouchableOpacity style={st.acao} onPress={() => setVerTodos(v => !v)}>
          <Ionicons name={verTodos ? 'chevron-up' : 'list'} size={16} color={C.planoMarca} />
          <Text style={st.acaoTexto} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{verTodos ? t('biblia.ocultarPlano') : t('biblia.verPlanoCompleto')}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={st.acao} onPress={() => setEscolher(true)}>
          <Ionicons name="swap-horizontal" size={16} color={C.planoMarca} />
          <Text style={st.acaoTexto} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{t('planos.trocar')}</Text>
        </TouchableOpacity>
      </View>

      {!concluido && !!userId && <PlanoLembrete userId={userId} C={C} />}

      {concluido ? (
        <>
          {lidoHoje && (
            <TouchableOpacity style={st.desfazerSo} onPress={desfazer} disabled={ocupado}>
              <Text style={st.desfazerTexto}>{t('biblia.desfazer')}</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={st.botao} onPress={reiniciar} disabled={ocupado}>
            <Ionicons name="refresh" size={14} color={C.ouroBotaoTexto} />
            <Text style={st.botaoTexto}>{t('biblia.reiniciarPlano')}</Text>
          </TouchableOpacity>
        </>
      ) : lidoHoje ? (
        <View style={st.feito}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
            <Ionicons name="checkmark-circle" size={16} color={C.ouroTexto} />
            <Text style={st.feitoTexto}>{t('biblia.leituraFeitaHoje')}</Text>
          </View>
          <TouchableOpacity onPress={desfazer} disabled={ocupado} hitSlop={10}>
            <Text style={st.desfazerTexto}>{t('biblia.desfazer')}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <TouchableOpacity style={st.botao} onPress={marcar} disabled={ocupado}>
          <Ionicons name="checkmark-circle-outline" size={16} color={C.ouroBotaoTexto} />
          <Text style={st.botaoTexto}>{t('biblia.marcarLeituraHoje')}</Text>
        </TouchableOpacity>
      )}
      {modal}
    </View>
  );
}

// ── Escolher plano ───────────────────────────────────────────────────────────
function EscolherPlanoModal({ visivel, C, catalogo, atual, ehAdmin, podeCriarEm, onFechar, onEscolher, onParar, onRecarregar }: {
  visivel: boolean; C: PaletaPlano; catalogo: PlanoCatalogo[]; atual: string | null; ehAdmin: boolean; podeCriarEm: string[];
  onFechar: () => void; onEscolher: (id: string) => void; onParar?: () => void; onRecarregar: () => void;
}) {
  const { t } = useTranslation();
  const st = useMemo(() => estilos(C), [C]);
  const [salvando, setSalvando] = useState(false);
  // Editor de plano tematico (so Admin): undefined = fechado, null = plano novo.
  const [editando, setEditando] = useState<string | null | undefined>(undefined);

  const definirDaIgreja = async (p: PlanoCatalogo) => {
    setSalvando(true);
    const { error } = await supabase.rpc('plano_definir_da_igreja', { p_plano: p.da_igreja ? null : p.id });
    setSalvando(false);
    if (error) Alert.alert(t('biblia.erroAoSalvar'), t('biblia.planoErro'));
    onRecarregar();
  };

  const item = (p: PlanoCatalogo) => {
    const eAtual = p.id === atual;
    const grupoNome = p.grupo ? nomeDoGrupo(t, p.grupo) : null;
    return (
      <TouchableOpacity key={p.id} style={[st.opcao, eAtual && st.opcaoAtual]} onPress={() => (eAtual ? onFechar() : onEscolher(p.id))}>
        {p.da_igreja && <Text style={st.igrejaSelo}>{t('planos.daIgreja')}</Text>}
        {p.ativo === false && <Text style={st.rascunhoSelo}>{t('planosAdmin.rascunho')}</Text>}
        {!!grupoNome && (
          <Text style={st.grupoSelo}>{grupoNome}{p.so_grupo ? ` · ${t('planos.soGrupo')}` : ''}</Text>
        )}
        <Text style={st.opcaoTitulo}>{tituloDoPlano(t, p)}</Text>
        {!!descricaoDoPlano(t, p) && <Text style={st.opcaoDesc}>{descricaoDoPlano(t, p)}</Text>}
        <Text style={st.opcaoInfo}>
          {t('planos.nDias', { count: p.dias })}
          {p.leitores > 0 ? `  ·  ${t('planos.nLendo', { count: p.leitores })}` : ''}
          {eAtual ? `  ·  ${t('planos.atual')}` : p.meu_dia && p.meu_dia > 1 ? `  ·  ${t('planos.voceParou', { dia: Math.min(p.meu_dia, p.dias) })}` : ''}
        </Text>
        {(ehAdmin || p.pode_editar) && (
          <View style={{ flexDirection: 'row', gap: 18, marginTop: 8 }}>
            {ehAdmin && p.ativo !== false && !p.so_grupo && (
              <TouchableOpacity onPress={() => definirDaIgreja(p)} disabled={salvando} hitSlop={6}>
                <Text style={st.adminLink}>{p.da_igreja ? t('planos.tirarDaIgreja') : t('planos.tornarDaIgreja')}</Text>
              </TouchableOpacity>
            )}
            {p.pode_editar && (
              <TouchableOpacity onPress={() => setEditando(p.id)} hitSlop={6}>
                <Text style={st.adminLink}>{t('planosAdmin.editar')}</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </TouchableOpacity>
    );
  };

  // Secoes: plano da igreja, do meu grupo, tematicos (igreja e grupos abertos), Biblia.
  const doMeuGrupo = (p: PlanoCatalogo) => !!p.grupo && !!p.do_meu_grupo;
  const secoes = [
    { id: 'igreja', titulo: `⭐  ${t('planos.secaoIgreja')}`, itens: catalogo.filter(p => p.da_igreja) },
    { id: 'grupo', titulo: `👥  ${t('planos.secaoMeuGrupo')}`, itens: catalogo.filter(p => !p.da_igreja && doMeuGrupo(p)) },
    { id: 'tematicos', titulo: `📖  ${t('planos.secaoTematicos')}`, itens: catalogo.filter(p => !p.da_igreja && !doMeuGrupo(p) && p.tipo === 'tematico') },
    { id: 'biblia', titulo: `📚  ${t('planos.secaoBiblia')}`, itens: catalogo.filter(p => !p.da_igreja && p.tipo === 'gerado') },
  ];

  return (
    <Modal visible={visivel} transparent animationType="slide" onRequestClose={onFechar}>
      <View style={st.modalFundo}>
        <View style={st.modalCard}>
          <View style={st.modalTopo}>
            <Text style={st.modalTitulo}>{t('planos.escolher')}</Text>
            <TouchableOpacity onPress={onFechar} hitSlop={10}><Ionicons name="close" size={22} color={C.textMuted} /></TouchableOpacity>
          </View>
          {salvando && <ActivityIndicator color={C.planoMarca} style={{ marginBottom: 8 }} />}
          <ScrollView showsVerticalScrollIndicator={false}>
            {podeCriarEm.length > 0 && (
              <TouchableOpacity style={st.criar} onPress={() => setEditando(null)}>
                <Ionicons name="add-circle-outline" size={18} color={C.planoMarca} />
                <Text style={st.criarTexto}>{t('planosAdmin.criar')}</Text>
              </TouchableOpacity>
            )}
            {secoes.map(sec => sec.itens.length > 0 && (
              <View key={sec.id}>
                <Text style={st.secao}>{sec.titulo}</Text>
                {sec.itens.map(item)}
              </View>
            ))}
            {!!onParar && (
              <TouchableOpacity onPress={onParar} style={{ alignSelf: 'center', paddingVertical: 14 }}>
                <Text style={st.pararTexto}>{t('planos.parar')}</Text>
              </TouchableOpacity>
            )}
            <View style={{ height: 20 }} />
          </ScrollView>
        </View>
      </View>
      {(podeCriarEm.length > 0 || ehAdmin) && (
        <PlanoTematicoEditor visivel={editando !== undefined} planoId={editando ?? null} C={C} podeCriarEm={podeCriarEm}
          onFechar={() => setEditando(undefined)} onSalvo={onRecarregar} />
      )}
    </Modal>
  );
}

function estilos(C: PaletaPlano) { return StyleSheet.create({
  card: { backgroundColor: C.cardBg, borderWidth: 0.5, borderColor: C.cardBorder, marginHorizontal: 14, borderRadius: 16, marginBottom: 14 },
  topo: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14, gap: 10 },
  titulo: { fontSize: 14, fontWeight: '600', color: C.textPrimary },
  sub: { fontSize: 11, color: C.textMuted, marginTop: 2 },
  barra: { height: 3, backgroundColor: C.chipBg, marginHorizontal: 14 },
  barraFill: { height: 3, backgroundColor: C.ouro, borderRadius: 2 },
  volta: { fontSize: 12, color: C.ouroTexto, marginHorizontal: 14, marginTop: 10, lineHeight: 17 },
  lista: { paddingHorizontal: 14, paddingTop: 6 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 0.5, borderBottomColor: C.linha },
  check: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: C.planoMarca, alignItems: 'center', justifyContent: 'center' },
  checkFeito: { backgroundColor: C.planoMarca, borderColor: C.planoMarca },
  itemTexto: { flex: 1, fontSize: 13, color: C.textPrimary },
  trechos: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 14, paddingTop: 4 },
  trechoChip: { backgroundColor: C.chipBg, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 },
  trechoTexto: { fontSize: 12, fontWeight: '600', color: C.textPrimary },
  textoDia: { fontSize: 13, color: C.textMuted, lineHeight: 19, marginHorizontal: 14, marginTop: 10, fontStyle: 'italic' },
  rodape: { flexDirection: 'row', gap: 10, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 10 },
  // Botoes "Ver plano completo" e "Trocar plano": contorno na cor de destaque
  // para chamarem atencao sem competir com o botao dourado de marcar.
  acao: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 10, paddingHorizontal: 6, borderRadius: 12, borderWidth: 1.5, borderColor: C.planoMarca, backgroundColor: C.chipBg },
  acaoTexto: { fontSize: 13, fontWeight: '700', color: C.planoMarca, flexShrink: 1 },
  botao: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: C.ouro, borderRadius: 12, paddingVertical: 12, marginHorizontal: 14, marginBottom: 14 },
  botaoTexto: { fontSize: 13, fontWeight: '700', color: C.ouroBotaoTexto },
  feito: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, backgroundColor: C.chipBg, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, marginHorizontal: 14, marginBottom: 14 },
  feitoTexto: { fontSize: 13, fontWeight: '600', color: C.ouroTexto, flexShrink: 1 },
  desfazerSo: { alignSelf: 'center', paddingVertical: 4, marginBottom: 8 },
  desfazerTexto: { fontSize: 13, fontWeight: '600', color: C.textMuted, textDecorationLine: 'underline' },
  igreja: { marginHorizontal: 14, marginBottom: 12, padding: 12, borderRadius: 12, backgroundColor: C.chipBg },
  igrejaSelo: { fontSize: 10, fontWeight: '700', color: C.ouroTexto, letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 3 },
  igrejaTitulo: { fontSize: 14, fontWeight: '600', color: C.textPrimary },
  igrejaComecar: { fontSize: 12, fontWeight: '700', color: C.planoMarca, marginTop: 8 },
  modalFundo: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: C.cardBg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '85%' },
  modalTopo: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  modalTitulo: { fontSize: 16, fontWeight: '600', color: C.textPrimary },
  opcao: { padding: 14, borderRadius: 12, marginBottom: 8, backgroundColor: C.chipBg, borderWidth: 1.5, borderColor: 'transparent' },
  opcaoAtual: { borderColor: C.planoMarca },
  opcaoTitulo: { fontSize: 14, fontWeight: '600', color: C.textPrimary },
  opcaoDesc: { fontSize: 12, color: C.textMuted, marginTop: 3, lineHeight: 17 },
  opcaoInfo: { fontSize: 11, color: C.textMuted, marginTop: 6 },
  adminLink: { fontSize: 12, fontWeight: '600', color: C.planoMarca, textDecorationLine: 'underline' },
  criar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 12, borderRadius: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.planoMarca, marginBottom: 10 },
  criarTexto: { fontSize: 13, fontWeight: '700', color: C.planoMarca },
  secao: { fontSize: 12, fontWeight: '700', color: C.textMuted, letterSpacing: 0.4, marginTop: 10, marginBottom: 8 },
  grupoSelo: { fontSize: 10, fontWeight: '700', color: C.planoMarca, letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 3 },
  rascunhoSelo: { fontSize: 10, fontWeight: '700', color: C.textMuted, letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 3 },
  pararTexto: { fontSize: 13, fontWeight: '600', color: C.textMuted, textDecorationLine: 'underline' },
}); }
