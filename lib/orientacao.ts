// lib/orientacao.ts
//
// Giro da tela (04/12/2026, app 1.7.0).
// O app continua sempre em retrato. Só o player de vídeo libera o giro enquanto
// está aberto: virou o celular, o vídeo vai para a horizontal em tela cheia.
//
// O iPhone e o Android passaram a aceitar paisagem no nativo (Info.plist e
// AndroidManifest), e quem trava em retrato é o expo-screen-orientation.
// Em binário antigo (sem o módulo nativo) nada disso roda: o require é tardio
// e protegido, então um OTA não derruba a 1.6.0.
import { requireOptionalNativeModule } from 'expo';

type ModuloGiro = typeof import('expo-screen-orientation');
let modulo: ModuloGiro | null | undefined;

function giro(): ModuloGiro | null {
  if (modulo !== undefined) return modulo;
  try {
    modulo = requireOptionalNativeModule('ExpoScreenOrientation')
      ? (require('expo-screen-orientation') as ModuloGiro)
      : null;
  } catch {
    modulo = null;
  }
  return modulo;
}

/** O binário sabe girar a tela? (1.7.0 em diante) */
export function podeGirar(): boolean {
  return !!giro();
}

/** Trava o app em retrato (abertura do app e ao fechar o player). */
export function travarEmRetrato(): void {
  const m = giro();
  if (!m) return;
  m.lockAsync(m.OrientationLock.PORTRAIT_UP).catch(() => {});
}

/** Libera o giro (enquanto o player de vídeo está aberto). */
export function liberarGiro(): void {
  const m = giro();
  if (!m) return;
  m.unlockAsync().catch(() => {});
}
