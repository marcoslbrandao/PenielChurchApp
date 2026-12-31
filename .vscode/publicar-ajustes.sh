#!/bin/bash
# Publica 31/12/2026: audio dos chats - tela acesa ao gravar, gravacao salva se
# for interrompida (ligacao) e trilha para voltar/adiantar com o dedo.
# So JS: sem banco e sem build nova.
cd "$(dirname "$0")/.."
LOG=".vscode/publicar.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
limpar_locks() { for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done; true; }

echo "== 1/2 git"
limpar_locks
git add components/TrilhaAudio.tsx components/AudioMensagem.tsx components/GravadorAudio.tsx lib/chatAudio.ts .vscode/publicar-ajustes.sh
git commit -m "feat(chats): audio com tela acesa, gravacao salva ao interromper e trilha arrastavel

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push"; exit 1; }

echo "== 2/2 eas update: 1.7.0 (lojas) e 1.8.0"
trap 'sed -i "" "s/\"runtimeVersion\": \"1.7.0\"/\"runtimeVersion\": \"1.8.0\"/" app.json' EXIT
sed -i '' 's/"runtimeVersion": "1.8.0"/"runtimeVersion": "1.7.0"/' app.json
npx eas update --branch production --environment production --message "Chats: audio com tela acesa e trilha" --non-interactive || { echo "FALHOU: eas update 1.7.0"; exit 1; }
sed -i '' 's/"runtimeVersion": "1.7.0"/"runtimeVersion": "1.8.0"/' app.json
npx eas update --branch production --environment production --message "Chats: audio com tela acesa e trilha (1.8.0)" --non-interactive || { echo "FALHOU: eas update 1.8.0"; exit 1; }

echo "== TUDO PUBLICADO $(date)"
