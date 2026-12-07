import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type ThemeMode = 'light' | 'dark' | 'system';

export type ThemeColors = {
  scheme: 'light' | 'dark';
  bg: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  primary: string;
  primaryDeep: string;
  primaryLight: string;
  // Cor de ÍCONE e de texto de destaque sobre `surface`. Existe porque
  // `primary` é uma cor de FUNDO (cabeçalho, botão cheio): no tema escuro ela
  // é #1C1916 e, usada como cor de ícone sobre `surface` (#1F1C19), dá
  // contraste de 1,14:1 — o ícone some. Quem desenha um ícone ou um número
  // sobre o fundo da tela usa `icone`; quem pinta um bloco usa `primary`.
  icone: string;
  accent: string;
  accentDim: string;
  text: string;
  textMuted: string;
  textDim: string;
  danger: string;
  success: string;
  statusBarStyle: 'light-content' | 'dark-content';
};

// Paleta clara = identidade visual oficial da Peniel Church. Não muda —
// continua sendo o padrão pra quem não mexer na preferência.
const paletaClara: ThemeColors = {
  scheme: 'light',
  bg: '#F7F4EE',
  surface: '#FFFFFF',
  surfaceAlt: '#F0EDE8',
  border: '#E5E0D8',
  primary: '#1A1740',
  primaryDeep: '#1A1542',
  primaryLight: '#7B61FF',
  icone: '#1A1740', // no claro é o próprio primary: 13,9:1 sobre o branco
  accent: '#F5C842',
  accentDim: '#7A6010',
  text: '#1A1A2E',
  textMuted: '#6E6A63',
  textDim: '#A19B92',
  danger: '#C0392B',
  success: '#27AE60',
  statusBarStyle: 'light-content', // headers usam C.primary (escuro) de fundo
};

// Paleta escura (07/12/2026): fundo e superficies em GRAFITE QUENTE, nao
// mais azul-marinho — os irmaos achavam o modo noturno pesado, "muito azul".
// A marca continua nos destaques: violeta claro (icone), dourado (accent) e
// os cartoes de destaque (versiculo do dia, ao vivo). Combina com o creme do
// modo dia e com o marrom da aba Biblia.
const paletaEscura: ThemeColors = {
  scheme: 'dark',
  bg: '#141210',
  surface: '#1F1C19',
  surfaceAlt: '#2A2622',
  border: '#34302B',
  primary: '#1C1916',
  primaryDeep: '#100E0C',
  primaryLight: '#8F79FF',
  icone: '#B9A9FF', // 7,4:1 sobre surface (#1F1C19) — passa em AA e AAA
  accent: '#F5C842',
  accentDim: '#C9A227',
  text: '#F3EEE6',
  textMuted: '#B5ACA0',
  textDim: '#7F776C',
  danger: '#FF6B6B',
  success: '#4ADE80',
  statusBarStyle: 'light-content',
};

const STORAGE_KEY = '@peniel_theme_mode';

type ThemeContextValue = {
  mode: ThemeMode;
  setMode: (m: ThemeMode) => void;
  isDark: boolean;
  colors: ThemeColors;
};

const ThemeContext = createContext<ThemeContextValue>({
  mode: 'system',
  setMode: () => {},
  isDark: false,
  colors: paletaClara,
});

// Provider único, montado uma vez no topo do App. Guarda a preferência do
// usuário (claro/escuro/segue o sistema) no AsyncStorage — sobrevive a
// reabrir o app, igual ao idioma.
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const sistemaEscuro = useColorScheme() === 'dark';
  const [mode, setModeState] = useState<ThemeMode>('system');

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then(v => {
      if (v === 'light' || v === 'dark' || v === 'system') setModeState(v);
    });
  }, []);

  const setMode = (m: ThemeMode) => {
    setModeState(m);
    AsyncStorage.setItem(STORAGE_KEY, m).catch(() => {});
  };

  const isDark = mode === 'system' ? sistemaEscuro : mode === 'dark';
  const colors = isDark ? paletaEscura : paletaClara;

  const value = useMemo(() => ({ mode, setMode, isDark, colors }), [mode, isDark, colors]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
