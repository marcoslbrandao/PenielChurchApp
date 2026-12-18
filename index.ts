import './lib/fonteMaxima'; // limite da fonte grande do celular — tem que vir primeiro
import { registerRootComponent } from 'expo';
// Localização ao vivo (1.8.0): a tarefa de segundo plano tem de existir antes das telas.
import './lib/localizacaoTarefa';

import App from './App';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
