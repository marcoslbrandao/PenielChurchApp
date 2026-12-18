// components/LocalizacaoModais.tsx
//
// Telas da localização nos chats (1.8.0):
//   • EscolherLocalizacaoModal — "+" › Localização: mapa com a posição atual,
//     "Enviar localização atual" ou "Compartilhar ao vivo" (30 min / 1 h / 8 h);
//   • MapaDoChatModal — mapa com todos que estão compartilhando naquele chat
//     (atualiza sozinho pelo Realtime), lista embaixo, "Abrir no Google
//     Maps / Mapas / Waze" e "Parar de compartilhar";
//   • MiniMapa — o mapinha parado do cartão na conversa.
// react-native-maps só existe a partir da 1.8.0: require tardio.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Modal, ActivityIndicator, Image, FlatList, Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../lib/supabase';
import {
  pedirPermissao, posicaoAtual, enderecoDe, pessoasNoMapa, abrirNoAppDeMapas, horaCurta,
  estouCompartilhando, pararAoVivo, type PessoaNoMapa,
} from '../lib/localizacao';

function Mapas() {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return require('react-native-maps') as typeof import('react-native-maps');
}

type Cores = { bg: string; sheetBg: string; text: string; textMuted: string; inputBarBorder: string };
export type EscolhaLocalizacao =
  | { tipo: 'fixa'; lat: number; lng: number; endereco: string | null }
  | { tipo: 'aovivo'; lat: number; lng: number; precisao: number | null; minutos: number };

const DURACOES = [30, 60, 480];

function iniciais(nome: string) {
  const p = (nome ?? '').trim().split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] ?? '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() || '?';
}

// ── "+" › Localização ──────────────────────────────────────────────────────
export function EscolherLocalizacaoModal({ visivel, cor, C, onFechar, onEscolher }: {
  visivel: boolean; cor: string; C: Cores; onFechar: () => void;
  onEscolher: (e: EscolhaLocalizacao) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [pos, setPos] = useState<{ lat: number; lng: number; precisao: number | null } | null>(null);
  const [endereco, setEndereco] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [escolhendoTempo, setEscolhendoTempo] = useState(false);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!visivel) { setPos(null); setEndereco(null); setEscolhendoTempo(false); return; }
    let vivo = true;
    (async () => {
      if (!(await pedirPermissao(t))) { onFechar(); return; }
      setCarregando(true);
      const p = await posicaoAtual();
      if (!vivo) return;
      setCarregando(false);
      if (!p) { Alert.alert(t('localizacao.titulo'), t('localizacao.semSinal')); onFechar(); return; }
      setPos(p);
      enderecoDe(p.lat, p.lng).then(e => { if (vivo) setEndereco(e); });
    })();
    return () => { vivo = false; };
  }, [visivel]);

  const escolher = async (e: EscolhaLocalizacao) => {
    setEnviando(true);
    const ok = await onEscolher(e);
    setEnviando(false);
    if (ok) onFechar();
  };

  const { default: MapView, Marker } = Mapas();
  return (
    <Modal visible={visivel} animationType="slide" onRequestClose={onFechar}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <View style={[st.topo, { paddingTop: insets.top + 8, backgroundColor: cor }]}>
          <TouchableOpacity onPress={onFechar} hitSlop={10}><Ionicons name="close" size={26} color="#fff" /></TouchableOpacity>
          <Text style={st.topoTitulo}>{t('localizacao.titulo')}</Text>
          <View style={{ width: 26 }} />
        </View>
        <View style={{ flex: 1 }}>
          {pos ? (
            <MapView style={StyleSheet.absoluteFill} showsUserLocation
              initialRegion={{ latitude: pos.lat, longitude: pos.lng, latitudeDelta: 0.008, longitudeDelta: 0.008 }}>
              <Marker coordinate={{ latitude: pos.lat, longitude: pos.lng }} pinColor={cor} />
            </MapView>
          ) : (
            <View style={st.centro}><ActivityIndicator color={cor} /><Text style={{ color: C.textMuted, marginTop: 10 }}>{t('localizacao.procurando')}</Text></View>
          )}
        </View>
        <View style={[st.painel, { backgroundColor: C.sheetBg, paddingBottom: insets.bottom + 14, borderTopColor: C.inputBarBorder }]}>
          {!escolhendoTempo ? (
            <>
              <TouchableOpacity disabled={!pos || enviando} style={st.opcao} onPress={() => setEscolhendoTempo(true)}>
                <View style={[st.bola, { backgroundColor: '#00A884' }]}><Ionicons name="radio" size={20} color="#fff" /></View>
                <View style={{ flex: 1 }}>
                  <Text style={[st.opcaoTitulo, { color: C.text }]}>{t('localizacao.aoVivo')}</Text>
                  <Text style={{ color: C.textMuted, fontSize: 12.5 }}>{t('localizacao.aoVivoExplica')}</Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity disabled={!pos || enviando} style={st.opcao}
                onPress={() => pos && escolher({ tipo: 'fixa', lat: pos.lat, lng: pos.lng, endereco })}>
                <View style={[st.bola, { backgroundColor: cor }]}><Ionicons name="location" size={20} color="#fff" /></View>
                <View style={{ flex: 1 }}>
                  <Text style={[st.opcaoTitulo, { color: C.text }]}>{t('localizacao.atual')}</Text>
                  <Text style={{ color: C.textMuted, fontSize: 12.5 }} numberOfLines={1}>
                    {carregando ? t('localizacao.procurando') : (endereco ?? (pos?.precisao ? t('localizacao.precisao', { m: Math.round(pos.precisao) }) : ''))}
                  </Text>
                </View>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <Text style={[st.opcaoTitulo, { color: C.text, textAlign: 'center', marginBottom: 6 }]}>{t('localizacao.porQuantoTempo')}</Text>
              <View style={st.tempos}>
                {DURACOES.map(m => (
                  <TouchableOpacity key={m} disabled={!pos || enviando}
                    onPress={() => pos && escolher({ tipo: 'aovivo', lat: pos.lat, lng: pos.lng, precisao: pos.precisao, minutos: m })}
                    style={[st.tempo, { borderColor: cor }]}>
                    <Text style={{ color: cor, fontWeight: '800', fontSize: 15 }}>{t(`localizacao.dur_${m}`)}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={{ color: C.textMuted, fontSize: 12, textAlign: 'center', marginTop: 8 }}>{t('localizacao.aviso')}</Text>
              <TouchableOpacity onPress={() => setEscolhendoTempo(false)} style={{ alignSelf: 'center', marginTop: 10 }}>
                <Text style={{ color: C.textMuted, fontWeight: '700' }}>{t('common.cancelar')}</Text>
              </TouchableOpacity>
            </>
          )}
          {enviando && <ActivityIndicator color={cor} style={{ marginTop: 8 }} />}
        </View>
      </View>
    </Modal>
  );
}

// ── Mapa com todos do chat ─────────────────────────────────────────────────
export function MapaDoChatModal({ visivel, chave, cor, C, ponto, onFechar }: {
  visivel: boolean; chave: string; cor: string; C: Cores;
  /** Aberto a partir de um cartão de localização fixa. */
  ponto?: { lat: number; lng: number; nome: string } | null;
  onFechar: () => void;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [pessoas, setPessoas] = useState<PessoaNoMapa[]>([]);
  const [eu, setEu] = useState<string | null>(null);
  const [compartilhando, setCompartilhando] = useState(false);
  const mapaRef = useRef<any>(null);
  const enquadrou = useRef(false);

  const atualizar = useCallback(async () => {
    setPessoas(await pessoasNoMapa(chave));
    setCompartilhando(!!(await estouCompartilhando(chave)));
  }, [chave]);

  useEffect(() => {
    if (!visivel) { enquadrou.current = false; return; }
    supabase.auth.getSession().then(({ data }) => setEu(data.session?.user.id ?? null));
    atualizar();
    const canal = supabase
      .channel(`aovivo_${chave}_${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'localizacao_ao_vivo', filter: `chave=eq.${chave}` }, () => atualizar())
      .subscribe();
    const relogio = setInterval(atualizar, 30000); // tira quem venceu
    return () => { supabase.removeChannel(canal); clearInterval(relogio); };
  }, [visivel, chave, atualizar]);

  const pontos = useMemo(() => [
    ...pessoas.map(p => ({ latitude: p.lat, longitude: p.lng })),
    ...(ponto ? [{ latitude: ponto.lat, longitude: ponto.lng }] : []),
  ], [pessoas, ponto]);

  useEffect(() => {
    if (!visivel || enquadrou.current || !pontos.length || !mapaRef.current) return;
    enquadrou.current = true;
    setTimeout(() => mapaRef.current?.fitToCoordinates(pontos, {
      edgePadding: { top: 80, right: 60, bottom: 260, left: 60 }, animated: true,
    }), 400);
  }, [visivel, pontos]);

  const parar = () => Alert.alert(t('localizacao.pararTitulo'), undefined, [
    { text: t('common.cancelar'), style: 'cancel' },
    { text: t('localizacao.parar'), style: 'destructive', onPress: async () => { await pararAoVivo(chave); atualizar(); } },
  ]);

  const { default: MapView, Marker } = Mapas();
  const inicio = pontos[0] ?? { latitude: 51.4545, longitude: -0.9781 }; // Reading, se não houver ninguém
  return (
    <Modal visible={visivel} animationType="slide" onRequestClose={onFechar}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <View style={[st.topo, { paddingTop: insets.top + 8, backgroundColor: cor }]}>
          <TouchableOpacity onPress={onFechar} hitSlop={10}><Ionicons name="arrow-back" size={26} color="#fff" /></TouchableOpacity>
          <Text style={st.topoTitulo}>{t('localizacao.mapa')}</Text>
          <View style={{ width: 26 }} />
        </View>
        <MapView ref={mapaRef} style={{ flex: 1 }} showsUserLocation
          initialRegion={{ ...inicio, latitudeDelta: 0.05, longitudeDelta: 0.05 }}>
          {ponto && <Marker coordinate={{ latitude: ponto.lat, longitude: ponto.lng }} pinColor={cor} title={ponto.nome} />}
          {pessoas.map(p => (
            <Marker key={p.user_id} coordinate={{ latitude: p.lat, longitude: p.lng }} title={p.nome}
              description={t('localizacao.ate', { h: horaCurta(p.ate) })} anchor={{ x: 0.5, y: 0.5 }}
              onCalloutPress={() => abrirNoAppDeMapas(p.lat, p.lng, p.nome, t)}>
              <View style={[st.pino, { borderColor: p.user_id === eu ? '#00A884' : cor }]}>
                {p.avatar_url
                  ? <Image source={{ uri: p.avatar_url }} style={st.pinoFoto} />
                  : <View style={[st.pinoFoto, { backgroundColor: cor, alignItems: 'center', justifyContent: 'center' }]}>
                      <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>{iniciais(p.nome)}</Text>
                    </View>}
              </View>
            </Marker>
          ))}
        </MapView>
        <View style={[st.lista, { backgroundColor: C.sheetBg, paddingBottom: insets.bottom + 10, borderTopColor: C.inputBarBorder }]}>
          {compartilhando && (
            <TouchableOpacity onPress={parar} style={[st.parar, { borderColor: '#E53935' }]}>
              <Ionicons name="stop-circle" size={18} color="#E53935" />
              <Text style={{ color: '#E53935', fontWeight: '800' }}>{t('localizacao.parar')}</Text>
            </TouchableOpacity>
          )}
          <FlatList
            data={pessoas}
            keyExtractor={p => p.user_id}
            style={{ maxHeight: 200 }}
            ListEmptyComponent={!ponto ? <Text style={{ color: C.textMuted, textAlign: 'center', padding: 12 }}>{t('localizacao.ninguem')}</Text> : null}
            ListHeaderComponent={ponto ? (
              <LinhaPessoa nome={ponto.nome} sub={t('localizacao.fixa')} cor={cor} C={C}
                onMapa={() => abrirNoAppDeMapas(ponto.lat, ponto.lng, ponto.nome, t)}
                onIr={() => mapaRef.current?.animateToRegion({ latitude: ponto.lat, longitude: ponto.lng, latitudeDelta: 0.01, longitudeDelta: 0.01 })} />
            ) : null}
            renderItem={({ item: p }) => (
              <LinhaPessoa nome={p.user_id === eu ? t('localizacao.voce') : p.nome} foto={p.avatar_url} cor={cor} C={C}
                sub={`${t('localizacao.aoVivoCurto')} · ${t('localizacao.ate', { h: horaCurta(p.ate) })}`}
                onMapa={() => abrirNoAppDeMapas(p.lat, p.lng, p.nome, t)}
                onIr={() => mapaRef.current?.animateToRegion({ latitude: p.lat, longitude: p.lng, latitudeDelta: 0.01, longitudeDelta: 0.01 })} />
            )}
          />
        </View>
      </View>
    </Modal>
  );
}

function LinhaPessoa({ nome, sub, foto, cor, C, onMapa, onIr }: {
  nome: string; sub: string; foto?: string | null; cor: string; C: Cores; onMapa: () => void; onIr: () => void;
}) {
  return (
    <TouchableOpacity onPress={onIr} style={st.linha}>
      {foto ? <Image source={{ uri: foto }} style={st.linhaFoto} />
        : <View style={[st.linhaFoto, { backgroundColor: cor, alignItems: 'center', justifyContent: 'center' }]}>
            <Text style={{ color: '#fff', fontWeight: '800' }}>{iniciais(nome)}</Text>
          </View>}
      <View style={{ flex: 1 }}>
        <Text style={{ color: C.text, fontWeight: '700', fontSize: 15 }} numberOfLines={1}>{nome}</Text>
        <Text style={{ color: C.textMuted, fontSize: 12.5 }}>{sub}</Text>
      </View>
      <TouchableOpacity onPress={onMapa} hitSlop={8} style={[st.navegar, { backgroundColor: cor }]}>
        <Ionicons name="navigate" size={18} color="#fff" />
      </TouchableOpacity>
    </TouchableOpacity>
  );
}

// ── Mapinha do cartão ──────────────────────────────────────────────────────
export function MiniMapa({ lat, lng, cor, largura = 230, altura = 120 }: { lat: number; lng: number; cor: string; largura?: number; altura?: number }) {
  const { default: MapView, Marker } = Mapas();
  return (
    <View style={{ width: largura, height: altura, borderRadius: 10, overflow: 'hidden' }} pointerEvents="none">
      <MapView style={StyleSheet.absoluteFill} liteMode scrollEnabled={false} zoomEnabled={false} rotateEnabled={false} pitchEnabled={false}
        initialRegion={{ latitude: lat, longitude: lng, latitudeDelta: 0.006, longitudeDelta: 0.006 }}>
        <Marker coordinate={{ latitude: lat, longitude: lng }} pinColor={cor} />
      </MapView>
    </View>
  );
}

const st = StyleSheet.create({
  topo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 12 },
  topoTitulo: { color: '#fff', fontSize: 17, fontWeight: '800' },
  centro: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  painel: { paddingHorizontal: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  opcao: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  opcaoTitulo: { fontSize: 15.5, fontWeight: '800' },
  bola: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  tempos: { flexDirection: 'row', gap: 10, justifyContent: 'center' },
  tempo: { borderWidth: 1.8, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 9 },
  pino: { width: 42, height: 42, borderRadius: 21, borderWidth: 3, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  pinoFoto: { width: 34, height: 34, borderRadius: 17 },
  lista: { paddingHorizontal: 12, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  parar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1.5, borderRadius: 20, paddingVertical: 8, marginBottom: 8 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  linhaFoto: { width: 38, height: 38, borderRadius: 19 },
  navegar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});
