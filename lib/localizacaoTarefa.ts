// lib/localizacaoTarefa.ts
//
// Tarefa em segundo plano da localização ao vivo (1.8.0). Tem de ser
// registrada logo na abertura do app (index.ts), antes de qualquer tela:
// quando o celular está bloqueado o sistema acorda o JS só para rodar isto.
// Num binário antigo (sem expo-task-manager) não faz nada.
import { requireOptionalNativeModule } from 'expo-modules-core';
import { TAREFA_LOCALIZACAO, enviarPosicao, conferirAoVivo } from './localizacao';

if (requireOptionalNativeModule('ExpoTaskManager') && requireOptionalNativeModule('ExpoLocation')) {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const TaskManager = require('expo-task-manager') as typeof import('expo-task-manager');
  if (!TaskManager.isTaskDefined(TAREFA_LOCALIZACAO)) {
    TaskManager.defineTask(TAREFA_LOCALIZACAO, async ({ data, error }) => {
      if (error || !data) return;
      const locais = (data as { locations?: { coords: { latitude: number; longitude: number; accuracy: number | null; heading: number | null } }[] }).locations;
      const ultimo = locais?.[locais.length - 1];
      if (!ultimo) return;
      const { latitude, longitude, accuracy, heading } = ultimo.coords;
      try {
        await enviarPosicao(latitude, longitude, accuracy ?? null, heading != null && heading >= 0 ? heading : null);
      } catch {
        // Sem internet no momento: a próxima posição tenta de novo.
      }
    });
  }
  // Ao abrir o app: desliga o GPS se o tempo de todos os compartilhamentos já acabou.
  setTimeout(() => { conferirAoVivo().catch(() => {}); }, 4000);
}
