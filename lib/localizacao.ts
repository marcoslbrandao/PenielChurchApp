// lib/localizacao.ts
//
// Localização nos chats (1.8.0, pedido do Marcos em 18/12/2026), igual ao
// WhatsApp e em TODOS os chats:
//   • "Localização atual": um ponto fixo no cartão;
//   • "Ao vivo" por 30 min / 1 h / 8 h: a posição segue atualizando mesmo com
//     o celular bloqueado (iPhone: faixa azul; Android: notificação fixa),
//     usando só a permissão "durante o uso" — sem pedir "sempre".
//   • Quem vê o chat abre o mapa com todos que estão compartilhando
//     (localizacao_ao_vivo + localizacoes_do_chat, migração 20261218130000).
//
// Os módulos (expo-location, expo-task-manager, react-native-maps) só
// existem a partir da 1.8.0: tudo é carregado com require tardio, e
// `localizacaoDisponivel()` esconde a opção nos binários antigos.
import { Alert, Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { supabase } from './supabase';

export const TAREFA_LOCALIZACAO = 'peniel-localizacao-ao-vivo';
const CHAVE_ATIVOS = 'localizacao_ao_vivo_ativos';

export type Compartilhando = { chave: string; ate: string; cartaoId?: string | null };
export type PessoaNoMapa = {
  user_id: string; nome: string; avatar_url: string | null;
  lat: number; lng: number; precisao: number | null; direcao: number | null;
  ate: string; atualizado_em: string;
};

export function localizacaoDisponivel(): boolean {
  return !!requireOptionalNativeModule('ExpoLocation') && !!requireOptionalNativeModule('ExpoTaskManager');
}

function Location() {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return require('expo-location') as typeof import('expo-location');
}

// ── Compartilhamentos ativos (guardados no aparelho) ───────────────────────
export async function lerAtivos(): Promise<Compartilhando[]> {
  try {
    const v = JSON.parse((await AsyncStorage.getItem(CHAVE_ATIVOS)) ?? '[]') as Compartilhando[];
    return v.filter(a => new Date(a.ate).getTime() > Date.now());
  } catch {
    return [];
  }
}
async function gravarAtivos(lista: Compartilhando[]) {
  await AsyncStorage.setItem(CHAVE_ATIVOS, JSON.stringify(lista));
}
export async function estouCompartilhando(chave: string): Promise<Compartilhando | null> {
  return (await lerAtivos()).find(a => a.chave === chave) ?? null;
}

// ── Permissão e posição ────────────────────────────────────────────────────
/** Pede a permissão "durante o uso". Devolve false (e avisa) se negada. */
export async function pedirPermissao(t: (k: string) => string): Promise<boolean> {
  const L = Location();
  const atual = await L.getForegroundPermissionsAsync();
  if (atual.granted) return true;
  const r = await L.requestForegroundPermissionsAsync();
  if (r.granted) return true;
  Alert.alert(t('localizacao.semPermissaoTitulo'), t('localizacao.semPermissao'), [
    { text: t('common.cancelar'), style: 'cancel' },
    { text: t('localizacao.abrirAjustes'), onPress: () => Linking.openSettings() },
  ]);
  return false;
}

export async function posicaoAtual(): Promise<{ lat: number; lng: number; precisao: number | null } | null> {
  const L = Location();
  try {
    const p = await L.getCurrentPositionAsync({ accuracy: L.Accuracy.High });
    return { lat: p.coords.latitude, lng: p.coords.longitude, precisao: p.coords.accuracy ?? null };
  } catch {
    const u = await L.getLastKnownPositionAsync().catch(() => null);
    return u ? { lat: u.coords.latitude, lng: u.coords.longitude, precisao: u.coords.accuracy ?? null } : null;
  }
}

/** Endereço curto ("Abbey Square, Reading") para o cartão; pode falhar. */
export async function enderecoDe(lat: number, lng: number): Promise<string | null> {
  try {
    const [e] = await Location().reverseGeocodeAsync({ latitude: lat, longitude: lng });
    if (!e) return null;
    return [e.name && e.name !== e.street ? e.name : null, e.street, e.city ?? e.subregion].filter(Boolean).join(', ') || null;
  } catch {
    return null;
  }
}

// ── Ao vivo ────────────────────────────────────────────────────────────────
export async function comecarAoVivo(chave: string, minutos: number, cartaoId: string | null,
  inicial: { lat: number; lng: number; precisao: number | null }, textos: { titulo: string; corpo: string }): Promise<void> {
  const ate = new Date(Date.now() + minutos * 60 * 1000).toISOString();
  const { data: s } = await supabase.auth.getSession();
  const uid = s.session?.user.id;
  if (!uid) throw new Error('sessao');
  const { error } = await supabase.from('localizacao_ao_vivo').upsert({
    user_id: uid, chave, cartao_id: cartaoId, lat: inicial.lat, lng: inicial.lng, precisao: inicial.precisao,
    ate, atualizado_em: new Date().toISOString(),
  }, { onConflict: 'user_id,chave' });
  if (error) throw error;
  const lista = (await lerAtivos()).filter(a => a.chave !== chave);
  lista.push({ chave, ate, cartaoId });
  await gravarAtivos(lista);
  await ligarRastreio(textos);
}

export async function pararAoVivo(chave: string): Promise<void> {
  const { data: s } = await supabase.auth.getSession();
  const uid = s.session?.user.id;
  if (uid) await supabase.from('localizacao_ao_vivo').delete().eq('user_id', uid).eq('chave', chave);
  const lista = (await lerAtivos()).filter(a => a.chave !== chave);
  await gravarAtivos(lista);
  if (!lista.length) await desligarRastreio();
}

async function ligarRastreio(textos: { titulo: string; corpo: string }) {
  const L = Location();
  const ja = await L.hasStartedLocationUpdatesAsync(TAREFA_LOCALIZACAO).catch(() => false);
  if (ja) return;
  await L.startLocationUpdatesAsync(TAREFA_LOCALIZACAO, {
    accuracy: L.Accuracy.High,
    timeInterval: 15000,
    distanceInterval: 25,
    activityType: L.ActivityType.AutomotiveNavigation,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    foregroundService: { notificationTitle: textos.titulo, notificationBody: textos.corpo, notificationColor: '#00A884' },
  });
}

async function desligarRastreio() {
  const L = Location();
  const ja = await L.hasStartedLocationUpdatesAsync(TAREFA_LOCALIZACAO).catch(() => false);
  if (ja) await L.stopLocationUpdatesAsync(TAREFA_LOCALIZACAO).catch(() => {});
}

/** Chamado pela tarefa em segundo plano (lib/localizacaoTarefa.ts). */
export async function enviarPosicao(lat: number, lng: number, precisao: number | null, direcao: number | null) {
  const ativos = await lerAtivos();
  await gravarAtivos(ativos);
  if (!ativos.length) { await desligarRastreio(); return; }
  const { data: s } = await supabase.auth.getSession();
  const uid = s.session?.user.id;
  if (!uid) return;
  const agora = new Date().toISOString();
  await Promise.all(ativos.map(a => supabase.from('localizacao_ao_vivo')
    .update({ lat, lng, precisao, direcao, atualizado_em: agora })
    .eq('user_id', uid).eq('chave', a.chave)));
}

/** Ao abrir o app: limpa o que venceu e desliga o GPS se não sobrou nada. */
export async function conferirAoVivo(): Promise<void> {
  if (!localizacaoDisponivel()) return;
  const ativos = await lerAtivos();
  await gravarAtivos(ativos);
  if (!ativos.length) await desligarRastreio();
}

// ── Mapa ───────────────────────────────────────────────────────────────────
export async function pessoasNoMapa(chave: string): Promise<PessoaNoMapa[]> {
  const { data, error } = await supabase.rpc('localizacoes_do_chat', { p_chave: chave });
  return error ? [] : ((data as PessoaNoMapa[]) ?? []);
}

/** Abre a navegação no app de mapas que a pessoa escolher. */
export function abrirNoAppDeMapas(lat: number, lng: number, nome: string, t: (k: string) => string) {
  const google = Platform.OS === 'ios'
    ? `comgooglemaps://?q=${lat},${lng}&center=${lat},${lng}`
    : `geo:${lat},${lng}?q=${lat},${lng}(${encodeURIComponent(nome)})`;
  const googleWeb = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  const apple = `http://maps.apple.com/?ll=${lat},${lng}&q=${encodeURIComponent(nome)}`;
  const waze = `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`;
  const abrir = async (url: string, reserva?: string) => {
    try {
      if (await Linking.canOpenURL(url)) { await Linking.openURL(url); return; }
    } catch { /* cai na reserva */ }
    if (reserva) Linking.openURL(reserva).catch(() => {});
  };
  const opcoes = [
    { text: 'Google Maps', onPress: () => abrir(google, googleWeb) },
    ...(Platform.OS === 'ios' ? [{ text: t('localizacao.mapasApple'), onPress: () => abrir(apple) }] : []),
    { text: 'Waze', onPress: () => abrir(waze) },
    { text: t('common.cancelar'), style: 'cancel' as const },
  ];
  Alert.alert(t('localizacao.abrirCom'), nome, opcoes);
}

/** "até 14:35" para o cartão e o mapa. */
export function horaCurta(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
