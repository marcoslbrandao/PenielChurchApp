#!/bin/bash
# Chats: guardar tudo + limpeza so do meu lado (31/12/2026).
# Ordem de proposito: 1) politica no site  2) banco  3) app.
# Vai junto o "ligacao durante a gravacao de video" (31/12), que ainda nao
# tinha sido publicado: o eas update leva o codigo que esta na pasta.
cd "$(dirname "$0")/.." || exit 1
LOG=".vscode/publicar-chats-guardar.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
limpar_locks() { for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done; true; }

echo "== 1/4 site: politica de privacidade"
( cd ../peniel-site && limpar_locks \
  && git add src/pages/politica-de-privacidade.astro \
  && { git commit -m "docs(privacidade): mensagens dos chats guardadas no arquivo da igreja" || echo "(nada novo no site)"; } \
  && git push origin main ) || { echo "FALHOU: site"; exit 1; }

echo "== 2/4 git do app"
limpar_locks
git add lib/limpezaDosChats.ts lib/chatFonte.ts lib/chatGeral.ts lib/chatCartoes.ts lib/conversas.ts \
  components/ChatGeralModal.tsx components/ChatCartoes.tsx screens/PerfilScreen.tsx screens/ConversasScreen.tsx \
  locales/pt.json locales/en.json locales/es.json locales/fr.json \
  supabase/migrations/20261231140000_chats_guardar_tudo.sql .vscode/publicar-chats-guardar.sh \
  lib/gravacaoVideo.ts components/GravadorDeVideo.tsx components/CameraDoChat.tsx modules/proximidade/index.ts \
  modules/proximidade/ios/ProximidadeModule.swift app.json ios/PenielChurch.xcodeproj/project.pbxproj \
  android/app/build.gradle .vscode/build-1-8-1.sh .vscode/publicar-ajustes.sh || { echo "FALHOU: git add"; exit 1; }
git commit -m "feat(chats): guarda tudo, historico completo e limpeza individual; ligacao na gravacao de video

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push"; exit 1; }

echo "== 3/4 banco"
npx --yes supabase@3.8.0 db push --remote --yes || { echo "FALHOU: banco. O app NAO foi publicado."; exit 1; }

echo "== 4/4 app: 1.7.0 e 1.8.0"
trap 'sed -i "" "s/\"runtimeVersion\": \"1.7.0\"/\"runtimeVersion\": \"1.8.0\"/" app.json' EXIT
sed -i '' 's/"runtimeVersion": "1.8.0"/"runtimeVersion": "1.7.0"/' app.json
npx --yes eas update --branch production --environment production --message "Chats: guarda tudo e limpeza individual" --non-interactive || { echo "FALHOU: eas update 1.7.0"; exit 1; }
sed -i '' 's/"runtimeVersion": "1.7.0"/"runtimeVersion": "1.8.0"/' app.json
npx --yes eas update --branch production --environment production --message "Chats: guarda tudo e limpeza individual (1.8.0)" --non-interactive || { echo "FALHOU: eas update 1.8.0"; exit 1; }
echo "== TUDO PUBLICADO $(date)"
