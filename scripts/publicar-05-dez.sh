#!/bin/bash
# Rodada de 05/12/2026
# 1) Material dos grupos enviado pelo proprio app (so JS -> atualizacao rapida/OTA)
# 2) Figurinhas animadas no Android (1.7.1, so Android -> build da loja)
set -e
cd "$(dirname "$0")/.."

echo "== Commit =="
git add lib/materiaisDrive.ts components/GrupoAdminModal.tsx android/gradle.properties android/app/build.gradle app.json scripts/publicar-05-dez.sh
git add components/TextoComLinks.tsx components/ChatGeralModal.tsx locales/pt.json locales/en.json locales/es.json locales/fr.json
git commit -m "feat(materiais): lider envia o material do grupo pelo app; figurinhas animadas no Android (1.7.1); chats com Ler mais"
git push

echo "== Atualizacao rapida (OTA) para quem tem a 1.7.0 =="
eas update --branch production --environment production --message "Material dos grupos pelo app; Ler mais nos chats; tela acesa nos Shorts"

echo ""
echo "Pronto. O build Android 1.7.1 (figurinhas animadas) fica para depois que a"
echo "Google Play aprovar a 1.7.0:"
echo "  eas build --platform android --profile production"
echo "  eas submit --platform android --latest"
