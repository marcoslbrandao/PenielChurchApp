#!/bin/bash
# Publica 18/12/2026: banco + funcao de transcricao + OTA para quem esta na 1.7.0
# (Kids check-in, camera estilo WhatsApp, transcricao de audio, mensagem agendada,
# versiculos de 2027). O codigo da 1.8.0 (figurinha e localizacao) vai junto no
# commit, mas se esconde sozinho no app 1.7.0 (falta o modulo nativo).
cd "$(dirname "$0")/.."
LOG=".vscode/publicar.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
MSG="feat: versao 1.8.0 (figurinha, localizacao) + Kids check-in, camera estilo WhatsApp, transcricao, mensagem agendada, versiculos 2027, arquivar e marcar nao lida nas conversas

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
limpar_locks() { for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done; true; }

echo "== 1/4 banco (Supabase)"
npx supabase db push --remote --yes || { echo "FALHOU: db push"; exit 1; }

echo "== 2/4 funcao transcrever-audio"
npx supabase functions deploy transcrever-audio --yes || { echo "FALHOU: functions deploy"; exit 1; }

echo "== 3/4 git"
limpar_locks
git add app.json index.ts package.json package-lock.json \
  android/app/build.gradle android/app/src/main/AndroidManifest.xml android/app/src/main/res/values/strings.xml \
  ios/PenielChurch.xcodeproj/project.pbxproj ios/PenielChurch/Info.plist ios/PenielChurch/Supporting/Expo.plist \
  components/ChatCartoes.tsx components/ChatGeralModal.tsx components/MemesModal.tsx \
  components/CameraDoChat.tsx components/ChatAgendaETranscricao.tsx components/CriarFigurinhaModal.tsx \
  components/KidsSala.tsx components/LocalizacaoModais.tsx \
  lib/chatCartoes.ts lib/destinoNotificacao.ts lib/localizacao.ts lib/localizacaoTarefa.ts \
  locales/en.json locales/es.json locales/fr.json locales/pt.json \
  screens/PenielKidsScreen.tsx screens/ConversasScreen.tsx lib/conversas.ts modules/recorte supabase/functions/transcrever-audio \
  supabase/migrations/20261218130000_localizacao_nos_chats.sql supabase/migrations/20261218140000_versiculos_2027.sql \
  supabase/migrations/20261218150000_kids_check_in.sql supabase/migrations/20261218160000_chat_transcricao_e_agendadas.sql supabase/migrations/20261218170000_conversas_arquivar_nao_lida.sql \
  .vscode/publicar-ajustes.sh
git commit -m "$MSG" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push"; exit 1; }

echo "== 4/4 eas update para quem tem o app 1.7.0"
# app.json ja esta em runtime 1.8.0 (proxima versao da loja). So para este OTA
# chegar em quem esta na 1.7.0, publica com 1.7.0 e volta para 1.8.0 no fim.
sed -i '' 's/"runtimeVersion": "1.8.0"/"runtimeVersion": "1.7.0"/' app.json
trap 'sed -i "" "s/\"runtimeVersion\": \"1.7.0\"/\"runtimeVersion\": \"1.8.0\"/" app.json' EXIT
npx eas update --branch production --environment production --message "Kids check-in, camera estilo WhatsApp, transcricao, mensagem agendada, arquivar e nao lida" --non-interactive || { echo "FALHOU: eas update"; exit 1; }

echo "== TUDO PUBLICADO $(date)"
