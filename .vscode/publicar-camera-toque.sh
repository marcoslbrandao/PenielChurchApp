#!/bin/bash
# Camera do chat: segurar comeca o video, outro toque para (01/01/2027). So JS.
cd "$(dirname "$0")/.." || exit 1
LOG=".vscode/publicar-camera-toque.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done
ARQS="components/CameraDoChat.tsx components/PlayerDeVideo.tsx locales/pt.json locales/en.json locales/es.json locales/fr.json .vscode/publicar-camera-toque.sh"
echo "== 1/2 git"
git add $ARQS || { echo "FALHOU: git add"; exit 1; }
git commit -m "feat(chats): camera grava sem segurar o botao; toque para parar. Botoes do video fora da imagem

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>" -- $ARQS || echo "(nada novo para commitar)"
git show --stat --oneline HEAD
git push origin main || { echo "FALHOU: git push"; exit 1; }
echo "== 2/2 app: 1.7.0 e 1.8.0"
trap 'sed -i "" "s/\"runtimeVersion\": \"1.7.0\"/\"runtimeVersion\": \"1.8.0\"/" app.json' EXIT
sed -i '' 's/"runtimeVersion": "1.8.0"/"runtimeVersion": "1.7.0"/' app.json
npx --yes eas update --branch production --environment production --message "Camera do chat: toque para parar" --non-interactive || { echo "FALHOU: eas update 1.7.0"; exit 1; }
sed -i '' 's/"runtimeVersion": "1.7.0"/"runtimeVersion": "1.8.0"/' app.json
npx --yes eas update --branch production --environment production --message "Camera do chat: toque para parar (1.8.0)" --non-interactive || { echo "FALHOU: eas update 1.8.0"; exit 1; }
echo "== TUDO PUBLICADO $(date)"
