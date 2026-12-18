// Ponte JS do recorte de figurinhas (1.8.0). `requireOptionalNativeModule`
// devolve null num binario antigo: o JS que chega por OTA nao quebra la.
import { requireOptionalNativeModule } from 'expo-modules-core';

export type Recortado = { uri: string; largura: number; altura: number };

type ModuloRecorte = {
  /** iPhone: iOS 17+. Android: Google Play services. */
  disponivel(): Promise<boolean>;
  /**
   * Recorta a pessoa/objeto principal da foto e devolve um PNG transparente
   * (ja cortado no tamanho do recorte). Erros: 'nada' (nao achou nada),
   * 'baixando' (Android ainda baixando o modelo), 'indisponivel'.
   */
  recortar(uri: string): Promise<Recortado>;
};

export default requireOptionalNativeModule<ModuloRecorte>('Recorte');
