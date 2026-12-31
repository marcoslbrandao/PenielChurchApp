// Ligação durante a gravação de vídeo (31/12/2026, pedido do Marcos). Vale
// para a câmera dos Shorts e para a câmera de TODOS os chats.
//
// • Só tocando: a gravação continua e a pessoa escolhe atender ou não.
//   Android já é assim (a ligação vira um aviso no topo). No iPhone, o toque
//   derruba o microfone e para o vídeo, a não ser que o app peça o contrário:
//   é o `semInterrupcao` do módulo nativo (binário 1.8.1 em diante).
// • Atendeu, bloqueou ou trocou de app: para, e a parte gravada é aproveitada.
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import Proximidade from '../modules/proximidade';

function semInterrupcao(ligar: boolean) {
  // Binário antigo e Android não têm a função.
  if (typeof Proximidade?.semInterrupcao !== 'function') return;
  Proximidade.semInterrupcao(ligar).catch(() => {});
}

/** Devolve `fim()`: a hora em que a gravação acabou de verdade. Com o app
 *  parado durante a ligação, o relógio contaria a ligação inteira. */
export function useGravacaoComLigacao(aberta: boolean, gravando: boolean, parar: () => void): () => number {
  const saiuEm = useRef<number | null>(null);
  const pararRef = useRef(parar);
  pararRef.current = parar;

  useEffect(() => {
    if (!aberta) return;
    semInterrupcao(true);
    return () => semInterrupcao(false);
  }, [aberta]);

  useEffect(() => {
    if (!gravando) return;
    saiuEm.current = null;
    const sub = AppState.addEventListener('change', e => {
      if (e !== 'background' || saiuEm.current !== null) return;
      saiuEm.current = Date.now();
      try { pararRef.current(); } catch { /* a câmera já parou */ }
    });
    return () => sub.remove();
  }, [gravando]);

  return () => saiuEm.current ?? Date.now();
}
