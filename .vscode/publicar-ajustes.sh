#!/bin/bash
# Publica 31/12/2026: ligacao durante a gravacao de video (Shorts e chats).
# So JS. No iPhone, continuar gravando com o telefone tocando precisa da 1.8.1
# (.vscode/build-1-8-1.sh).
cd "$(dirname "$0")/.."
LOG=".vscode/publicar.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
limpar_locks() { for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done; true; }

echo "== 1/2 git"
limpar_locks
git add lib/gravacaoVideo.ts components/GravadorDeVideo.tsx components/CameraDoChat.tsx modules/proximidade/index.ts modules/proximidade/ios/ProximidadeModule.swift app.json ios/PenielChurch.xcodeproj/project.pbxproj android/app/build.gradle .vscode/build-1-8-1.sh .vscode/publicar-ajustes.sh
git commit -m "feat(video): ligacao nao perde a gravacao (Shorts e chats); versao 1.8.1

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push"; exit 1; }

echo "== 2/2 eas update: 1.7.0 (lojas) e 1.8.0"
trap 'sed -i "" "s/\"runtimeVersion\": \"1.7.0\"/\"runtimeVersion\": \"1.8.0\"/" app.json' EXIT
sed -i '' 's/"runtimeVersion": "1.8.0"/"runtimeVersion": "1.7.0"/' app.json
npx eas update --branch production --environment production --message "Video: ligacao nao perde a gravacao" --non-interactive || { echo "FALHOU: eas update 1.7.0"; exit 1; }
sed -i '' 's/"runtimeVersion": "1.7.0"/"runtimeVersion": "1.8.0"/' app.json
npx eas update --branch production --environment production --message "Video: ligacao nao perde a gravacao (1.8.0)" --non-interactive || { echo "FALHOU: eas update 1.8.0"; exit 1; }

echo "== TUDO PUBLICADO $(date)"
