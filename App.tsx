import { StripeProvider } from '@stripe/stripe-react-native';
import { useEffect, useRef, useState, type ComponentType } from 'react';
import { requireOptionalNativeModule } from 'expo';
import { Alert, Linking } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer, StackActions, createNavigationContainerRef } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import HomeScreen from './screens/HomeScreen';
import BibleScreen from './screens/BibleScreen';
import AgendaScreen from './screens/AgendaScreen';
import PerfilScreen from './screens/PerfilScreen';
import MidiaScreen from './screens/MidiaScreen';
import AreaMembroScreen from './screens/AreaMembroScreen';
import OfertaScreen from './screens/OfertaScreen';
import NovaSenhaScreen from './screens/NovaSenhaScreen';
import MeuCadastroScreen from './screens/MeuCadastroScreen';
import AniversariantesScreen from './screens/AniversariantesScreen';
import PenielKidsScreen from './screens/PenielKidsScreen';
import RegistrarVisitanteScreen from './screens/RegistrarVisitanteScreen';
import VisitantesScreen from './screens/VisitantesScreen';
import DevocionaisScreen from './screens/DevocionaisScreen';
import ConversasScreen from './screens/ConversasScreen';
import EventoScreen from './screens/EventoScreen';
import TraducaoAoVivoScreen from './screens/TraducaoAoVivoScreen';
import AuthScreen from './screens/AuthScreen';
import PastorScreen from './screens/PastorScreen';
import ConviteScreen from './screens/ConviteScreen';
import AtivarMembroScreen from './screens/AtivarMembroScreen';
import BemVindoScreen from './screens/BemVindoScreen';
import { supabase } from './lib/supabase';
import i18n from 'i18next';
import { carregarIdiomaSalvo } from './lib/i18n';
import { ThemeProvider, useTheme } from './lib/theme';
import { AcessoProvider, useAcesso } from './lib/acesso';
import * as Notifications from 'expo-notifications';
import { useAuth } from './lib/useAuth';
import { usePresencaGlobal } from './lib/presenca';
import { destinoDaNotificacao } from './lib/destinoNotificacao';
import AvisoDeAtualizacao from './components/AvisoDeAtualizacao';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import AtualizacaoRapida from './components/AtualizacaoRapida';
import { travarEmRetrato } from './lib/orientacao';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();
const navigationRef = createNavigationContainerRef();

// "Compartilhar → Peniel Church": o receptor usa o `expo-share-intent`, que é
// NATIVO (binário 1.5.0+). Um OTA também chega nos binários antigos, e lá
// importar o módulo fecharia o app — por isso o componente só é carregado
// quando o binário tem o módulo (mesma ideia do binarioPodeGravarAudio).
const RecebeCompartilhamento: ComponentType<{ irParaLogin: () => void }> | null = (() => {
  try {
    if (!requireOptionalNativeModule('ExpoShareIntentModule')) return null;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('./components/RecebeCompartilhamento').default;
  } catch {
    return null;
  }
})();

// ─── Deep link de recuperação de senha ────────────────────────────────────────
// O e-mail de "esqueci minha senha" abre penielchurch://reset-password com o
// token no fragmento (#) ou na query (?), dependendo do fluxo do Supabase.
//
// Este caminho continua aqui por causa dos e-mails já enviados, mas deixou de
// ser o principal: o app agora redefine a senha por CÓDIGO de 6 dígitos, na
// própria AuthScreen. Dois motivos, os dois vistos em produção:
//
//  1. ARRANQUE A FRIO. `Linking.getInitialURL()` resolve antes de a navegação
//     terminar de montar, e o código antigo checava `isReady()` uma única vez:
//     se desse falso — que é o caso quando o app é aberto PELO link — a sessão
//     era criada e a navegação simplesmente nunca acontecia. O app abria na
//     Home, sem erro nenhum, e a tela de nova senha não aparecia.
//  2. TOKEN JÁ CONSUMIDO. O token do link é de uso único, e vários provedores
//     de e-mail abrem os links antes do usuário, para escanear. Quando a
//     pessoa clica, o Supabase devolve `#error=access_denied&
//     error_code=otp_expired` — e o código antigo devolvia `false` em silêncio.
type ResultadoDeepLink = { ok: boolean; erro?: string };

async function handleAuthDeepLink(url: string | null): Promise<ResultadoDeepLink> {
  if (!url || !url.includes('reset-password')) return { ok: false };
  const [base, fragment] = url.split('#');
  const queryStr = fragment || (base.includes('?') ? base.split('?')[1] : '');
  if (!queryStr) return { ok: false };
  const params = new URLSearchParams(queryStr);

  // O Supabase manda o erro no próprio fragmento quando o token não vale mais.
  const erro = params.get('error_code') ?? params.get('error');
  if (erro) return { ok: false, erro };

  const access_token = params.get('access_token');
  const refresh_token = params.get('refresh_token');
  const token_hash = params.get('token_hash');
  const code = params.get('code');

  if (access_token && refresh_token) {
    const { error } = await supabase.auth.setSession({ access_token, refresh_token });
    return { ok: !error, erro: error?.message };
  }
  if (token_hash) {
    const { error } = await supabase.auth.verifyOtp({ token_hash, type: 'recovery' });
    return { ok: !error, erro: error?.message };
  }
  if (code) {
    // Fluxo PKCE (padrão em projetos Supabase mais novos): o link do email
    // não traz o token pronto, traz um "code" de uma tentativa que precisa
    // ser trocado por uma sessão de verdade.
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    return { ok: !error, erro: error?.message };
  }
  return { ok: false };
}

function MainTabs() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  // A aba "Membros" só existe pra quem é membro, líder ou admin. Visitante
  // não vê uma porta trancada — não vê porta. Quem tem um código de convite
  // ativa o acesso pelo card do Perfil (rota "AtivarMembro"), e a aba aparece
  // sozinha assim que o papel muda.
  const { ehMembro } = useAcesso();
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarStyle: { backgroundColor: colors.primary, borderTopColor: 'rgba(255,255,255,0.08)' },
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: 'rgba(255,255,255,0.4)',
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
      }}
    >
      <Tab.Screen
        name="Inicio"
        component={HomeScreen}
        options={{
          tabBarLabel: t('tabs.inicio'),
          tabBarIcon: ({ color, size }) => <Ionicons name="home-outline" size={size} color={color} />,
        }}
      />
      <Tab.Screen
        name="Biblia"
        component={BibleScreen}
        options={{
          tabBarLabel: t('tabs.biblia'),
          tabBarIcon: ({ color, size }) => <Ionicons name="book-outline" size={size} color={color} />,
        }}
      />
      <Tab.Screen
        name="Agenda"
        component={AgendaScreen}
        options={{
          tabBarLabel: t('tabs.agenda'),
          tabBarIcon: ({ color, size }) => <Ionicons name="calendar-outline" size={size} color={color} />,
        }}
      />
      <Tab.Screen
        name="Midia"
        component={MidiaScreen}
        options={{
          tabBarLabel: t('tabs.midia'),
          tabBarIcon: ({ color, size }) => <Ionicons name="play-circle-outline" size={size} color={color} />,
        }}
      />
      {ehMembro && (
        <Tab.Screen
          name="Membros"
          component={AreaMembroScreen}
          options={{
            tabBarLabel: t('tabs.membros'),
            tabBarIcon: ({ color, size }) => <Ionicons name="people-outline" size={size} color={color} />,
          }}
        />
      )}
      <Tab.Screen
        name="Perfil"
        component={PerfilScreen}
        options={{
          tabBarLabel: t('tabs.perfil'),
          tabBarIcon: ({ color, size }) => <Ionicons name="person-outline" size={size} color={color} />,
        }}
      />
    </Tab.Navigator>
  );
}

// ─── Toque na notificação leva à tela certa ───────────────────────────────────
// Vive DENTRO do AcessoProvider porque a decisão depende do papel do usuário
// (ver lib/destinoNotificacao.ts), e o papel chega do servidor depois da
// primeira renderização.
//
// O `getLastNotificationResponseAsync()` é o que faz isto funcionar com o app
// FECHADO, que é o caso mais comum de todos: quando o toque é o que abre o
// app, o listener não dispara — a resposta já aconteceu antes de o React
// montar. Sem essa chamada, o recurso funciona perfeitamente nos testes (app
// em segundo plano) e nunca na vida real.
function RoteadorDeNotificacoes({ navPronta }: { navPronta: boolean }) {
  const { ehMembro, ehAdmin, carregando } = useAcesso();
  const { isLoggedIn } = useAuth();
  const [pendente, setPendente] = useState<any>(null);
  const jaTratouInicial = useRef(false);

  useEffect(() => {
    // App aberto PELO toque (arranque a frio).
    if (!jaTratouInicial.current) {
      jaTratouInicial.current = true;
      Notifications.getLastNotificationResponseAsync().then(resposta => {
        const dados = resposta?.notification?.request?.content?.data;
        if (dados) setPendente(dados);
      });
    }
    // App já aberto ou em segundo plano.
    const sub = Notifications.addNotificationResponseReceivedListener(resposta => {
      setPendente(resposta?.notification?.request?.content?.data ?? null);
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    // Espera as três coisas: o pedido, a navegação montada e o papel
    // resolvido. Navegar antes do papel faria todo push de grupo cair no
    // sininho nos primeiros segundos depois de abrir o app — o mesmo engano
    // que a guarda de `carregandoPapel` evita nos atalhos da Home.
    if (!pendente || !navPronta || carregando || !navigationRef.isReady()) return;
    const dados = pendente;
    setPendente(null);
    (async () => {
      // O push de aviso traz só o `id`. Se o aviso tem link (Zoom, YouTube),
      // busca aqui — vale também para pushes que já estão no celular.
      let d = dados;
      if (d?.type === 'aviso' && d?.id && !d?.grupo && !d?.url) {
        const { data: av } = await supabase.from('avisos').select('cta_url').eq('id', d.id).maybeSingle();
        if (av?.cta_url) d = { ...d, url: av.cta_url };
      }
      const destino = destinoDaNotificacao(d, { ehMembro, ehAdmin, logado: isLoggedIn });
      if (!destino) return;
      if (destino.url) { Linking.openURL(destino.url).catch(() => {}); return; }
      if (!navigationRef.isReady()) return;
    // O ref é criado sem tipagem de rotas (`createNavigationContainerRef()`
    // sem parâmetro), então a sobrecarga de dois argumentos do `navigate`
    // não aceita `never` no segundo. O cast é na função, não nos valores:
    // assim `nome` e `params` continuam conferidos aqui dentro.
      // Destino nas abas: volta para a MainTabs que já existe (popTo). Com
      // navigate, um push tocado com um modal aberto empilhava outra Home.
      if (destino.nome === 'MainTabs') {
        navigationRef.dispatch(StackActions.popTo('MainTabs', destino.params));
        return;
      }
      (navigationRef.navigate as (nome: string, params?: any) => void)(destino.nome!, destino.params);
    })();
  }, [pendente, navPronta, carregando, ehMembro, ehAdmin, isLoggedIn]);

  return null;
}

// "online" nas conversas (01/12/2026): presença global enquanto o app está
// aberto, logado e de membro (lib/presenca.ts).
function PresencaOnline() {
  const { user } = useAuth();
  const { ehMembro } = useAcesso();
  usePresencaGlobal(user?.id, !!user && ehMembro);
  return null;
}

export default function App() {
  useEffect(() => { carregarIdiomaSalvo(); }, []);
  // O nativo aceita paisagem (por causa do vídeo); o app fica em retrato.
  useEffect(() => { travarEmRetrato(); }, []);

  // O pedido de "abrir a tela de nova senha" fica GUARDADO até a navegação
  // existir. Era exatamente isso que faltava: no arranque a frio o link chegava
  // antes da navegação estar pronta e o pedido se perdia sem deixar rastro.
  const [novaSenhaPendente, setNovaSenhaPendente] = useState(false);
  const [navPronta, setNavPronta] = useState(false);

  useEffect(() => {
    const tratarLink = async (url: string | null) => {
      const { ok, erro } = await handleAuthDeepLink(url);
      if (ok) { setNovaSenhaPendente(true); return; }
      if (erro) {
        Alert.alert(
          i18n.t('auth.linkExpiradoTitulo'),
          i18n.t('auth.linkExpiradoMsg'),
        );
      }
    };

    Linking.getInitialURL().then(tratarLink);
    const subscription = Linking.addEventListener('url', ({ url }) => tratarLink(url));
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (novaSenhaPendente && navPronta && navigationRef.isReady()) {
      navigationRef.navigate('NovaSenha' as never);
      setNovaSenhaPendente(false);
    }
  }, [novaSenhaPendente, navPronta]);

  return (
    // Gestos nativos (react-native-gesture-handler, app 1.6.0).
    <GestureHandlerRootView style={{ flex: 1 }}>
    <StripeProvider
      publishableKey={process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY!}
      merchantIdentifier="merchant.org.uk.penielchurch.app"
      urlScheme="penielchurch"
    >
      <SafeAreaProvider>
        <ThemeProvider>
          <AcessoProvider>
          <RoteadorDeNotificacoes navPronta={navPronta} />
          <AvisoDeAtualizacao />
          <AtualizacaoRapida />
          <PresencaOnline />
          {RecebeCompartilhamento && (
            <RecebeCompartilhamento
              irParaLogin={() => { if (navigationRef.isReady()) navigationRef.navigate('Auth' as never); }}
            />
          )}
          <NavigationContainer ref={navigationRef} onReady={() => setNavPronta(true)}>
            <Stack.Navigator screenOptions={{ headerShown: false }}>
              <Stack.Screen name="MainTabs" component={MainTabs} />
              <Stack.Screen
                name="Oferta"
                component={OfertaScreen}
                options={{ presentation: 'modal' }}
              />
              <Stack.Screen
                name="MeuCadastro"
                component={MeuCadastroScreen}
                options={{ presentation: 'modal' }}
              />
              <Stack.Screen
                name="Aniversariantes"
                component={AniversariantesScreen}
                options={{ presentation: 'modal' }}
              />
              <Stack.Screen
                name="PenielKids"
                component={PenielKidsScreen}
                options={{ presentation: 'modal' }}
              />
              <Stack.Screen
                name="RegistrarVisitante"
                component={RegistrarVisitanteScreen}
                options={{ presentation: 'modal' }}
              />
              <Stack.Screen
                name="Visitantes"
                component={VisitantesScreen}
                options={{ presentation: 'modal' }}
              />
              <Stack.Screen
                name="Devocionais"
                component={DevocionaisScreen}
                options={{ presentation: 'modal' }}
              />
              <Stack.Screen
                name="Conversas"
                component={ConversasScreen}
                options={{ presentation: 'modal' }}
              />
              <Stack.Screen
                name="Evento"
                component={EventoScreen}
                options={{ presentation: 'modal' }}
              />
              {/* Área do Pastor (12/11/2026): Face ID, agenda, anotações, lembretes. */}
              <Stack.Screen
                name="Pastor"
                component={PastorScreen}
                options={{ presentation: 'modal' }}
              />
              {/* Compromisso para o qual o pastor convidou a pessoa (01/01/2027). */}
              <Stack.Screen
                name="Convite"
                component={ConviteScreen}
                options={{ presentation: 'modal' }}
              />
              <Stack.Screen
                name="TraducaoAoVivo"
                component={TraducaoAoVivoScreen}
                options={{ presentation: 'modal' }}
              />
              <Stack.Screen
                name="NovaSenha"
                component={NovaSenhaScreen}
                options={{ presentation: 'fullScreenModal', gestureEnabled: false }}
              />
              {/* Login/cadastro deixou de morar dentro da aba Membros: agora é
                  uma rota própria, aberta pelo card do Perfil. Antes, quem
                  estava deslogado só conseguia entrar tocando numa aba que
                  parecia ser "a lista de membros da igreja". */}
              <Stack.Screen
                name="Auth"
                component={AuthScreen}
                options={{ presentation: 'modal' }}
              />
              <Stack.Screen
                name="AtivarMembro"
                component={AtivarMembroScreen}
                options={{ presentation: 'modal' }}
              />
              <Stack.Screen
                name="BemVindo"
                component={BemVindoScreen}
                options={{ presentation: 'fullScreenModal', gestureEnabled: false }}
              />
            </Stack.Navigator>
          </NavigationContainer>
          </AcessoProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </StripeProvider>
    </GestureHandlerRootView>
  );
}