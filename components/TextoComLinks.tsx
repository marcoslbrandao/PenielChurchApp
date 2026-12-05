import React, { useState } from 'react';
import { Text, Linking, Alert, Image, Pressable, type StyleProp, type TextStyle } from 'react-native';
import { separarLinks, soLinkDeImagem } from '../lib/links';
import { separarNegrito } from '../lib/negrito';
import { segmentarReferencias, type RefBiblica } from '../lib/referenciasBiblicas';

// Texto de mensagem com os links clicáveis (sublinhados, na cor pedida).
// Instagram, YouTube, Spotify, WhatsApp etc. abrem direto no app da pessoa
// quando ele está instalado — o sistema faz isso sozinho a partir do https://
// (universal links / app links). Sem o app, abre no navegador.
// "Ler mais" (05/12/2026, pedido do Marcos): como no WhatsApp, mensagem
// longa aparece cortada, com "Ler mais" no fim; tocar mostra o texto inteiro.
const LIMITE_LETRAS = 450;
const LIMITE_LINHAS = 10;

/** Corta o texto longo num ponto bom (fim de palavra), sem partir um link. */
export function cortarTextoLongo(texto: string): string | null {
  const linhas = texto.split('\n');
  let corte = texto.length;
  const muitasLinhas = linhas.length > LIMITE_LINHAS + 2;
  if (muitasLinhas) corte = linhas.slice(0, LIMITE_LINHAS).join('\n').length;
  const cortePelasLetras = corte > LIMITE_LETRAS;
  corte = Math.min(corte, LIMITE_LETRAS);
  // Só vale cortar se sobrar um pedaço que faça diferença (ou várias linhas).
  if (!muitasLinhas && texto.length - corte < 60) return null;
  if (corte >= texto.length) return null;
  let pedaco = texto.slice(0, corte);
  const espaco = Math.max(pedaco.lastIndexOf(' '), pedaco.lastIndexOf('\n'));
  if (cortePelasLetras && espaco > corte - 60) pedaco = pedaco.slice(0, espaco);
  // Não deixa um link pela metade no fim.
  const ultima = pedaco.split(/\s/).pop() ?? '';
  if (/^(https?:\/\/|www\.)/i.test(ultima)) pedaco = pedaco.slice(0, pedaco.length - ultima.length);
  return pedaco.replace(/\s+$/, '');
}

export default function TextoComLinks({
  texto: textoCompleto, style, corLink, onLongPress, onReferencia, rotuloLerMais,
}: {
  texto: string;
  style?: StyleProp<TextStyle>;
  // Sem cor: o link herda a cor do texto e se distingue só pelo sublinhado.
  corLink?: string;
  // Repassado aos links para que segurar em cima de um link continue fazendo
  // o que segurar na bolha faz (apagar a mensagem), em vez de nada.
  onLongPress?: () => void;
  // Chats (03/12/2026): "João 3:16" escrito na mensagem fica clicável e abre
  // a Bíblia do app no trecho. Sem isto, a referência é texto comum.
  onReferencia?: (ref: RefBiblica) => void;
  // Com rótulo: mensagem longa sai cortada, com este texto ("Ler mais") no fim.
  rotuloLerMais?: string;
}) {
  const [expandido, setExpandido] = useState(false);
  const cortado = rotuloLerMais && !expandido ? cortarTextoLongo(textoCompleto) : null;
  const texto = cortado ?? textoCompleto;
  const lerMais = cortado ? (
    <>
      {'… '}
      <Text style={{ color: corLink, fontWeight: '700' }} onPress={() => setExpandido(true)} onLongPress={onLongPress}
        suppressHighlighting={false} accessibilityRole="button">{rotuloLerMais}</Text>
    </>
  ) : null;
  // Mensagem que é SÓ um link de imagem (ex.: colado do app da RTM): mostra a
  // imagem. Se ela não carregar, volta a mostrar o link (14/10/2026).
  const urlImagem = soLinkDeImagem(textoCompleto);
  const [imagemFalhou, setImagemFalhou] = useState(false);
  if (urlImagem && !imagemFalhou) {
    return <ImagemDoLink url={urlImagem} onLongPress={onLongPress} onErro={() => setImagemFalhou(true)} />;
  }

  const trechos = separarLinks(texto);
  // *negrito* no padrão do WhatsApp (18/10/2026, lib/negrito.ts). Só no texto
  // comum: um link nunca é cortado ao meio por causa de um asterisco.
  const comNegrito = (valor: string, chave: string | number) => {
    const partes = separarNegrito(valor);
    if (!partes.some(p => p.negrito)) return valor;
    return partes.map((p, j) => (p.negrito
      ? <Text key={`${chave}-${j}`} style={{ fontWeight: '700' }}>{p.texto}</Text>
      : p.texto));
  };
  const comRefs = (valor: string, chave: string | number): React.ReactNode => {
    if (!onReferencia) return comNegrito(valor, chave);
    const partes = segmentarReferencias(valor);
    if (!partes.some(p => p.ref)) return comNegrito(valor, chave);
    return partes.map((p, j) => (p.ref
      ? <Text key={`${chave}-r${j}`} style={{ color: corLink, textDecorationLine: 'underline', fontWeight: '600' }}
          onPress={() => onReferencia(p.ref!)} onLongPress={onLongPress}>{p.texto}</Text>
      : <React.Fragment key={`${chave}-t${j}`}>{comNegrito(p.texto, `${chave}-${j}`)}</React.Fragment>));
  };
  if (!trechos.some(t => t.tipo === 'link')) return <Text style={style}>{comRefs(texto, 0)}{lerMais}</Text>;

  const abrir = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('Não foi possível abrir o link', url);
    }
  };

  return (
    <Text style={style}>
      {trechos.map((t, i) =>
        t.tipo === 'texto' ? <React.Fragment key={i}>{comRefs(t.valor, i)}</React.Fragment> : (
          <Text
            key={i}
            style={corLink ? { color: corLink, textDecorationLine: 'underline' } : { textDecorationLine: 'underline' }}
            onPress={() => abrir(t.url)}
            onLongPress={onLongPress}
            suppressHighlighting={false}
          >
            {t.valor}
          </Text>
        ),
      )}
      {lerMais}
    </Text>
  );
}

const LARGURA = 230;

function ImagemDoLink({ url, onLongPress, onErro }: { url: string; onLongPress?: () => void; onErro: () => void }) {
  // Quadrada até saber o tamanho real; depois respeita a proporção (limitada).
  const [proporcao, setProporcao] = useState(1);
  return (
    <Pressable
      onPress={() => { Linking.openURL(url).catch(() => {}); }}
      onLongPress={onLongPress}
      style={{ borderRadius: 12, overflow: 'hidden', backgroundColor: 'rgba(0,0,0,0.2)' }}
    >
      <Image
        source={{ uri: url }}
        style={{ width: LARGURA, height: LARGURA / proporcao }}
        resizeMode="cover"
        onLoad={e => {
          const { width, height } = e.nativeEvent.source ?? {};
          if (width && height) setProporcao(Math.min(2, Math.max(0.6, width / height)));
        }}
        onError={onErro}
      />
    </Pressable>
  );
}
