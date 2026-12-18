#!/bin/bash
# APK 1.8.0 para o emulador (gravar o video das declaracoes do Google Play)
cd "$(dirname "$0")/.."
LOG=".vscode/build.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
for f in .git/index.lock .git/HEAD.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done
git add eas.json .vscode/build-1-8-0.sh
git commit -m "build: perfil apk-teste (APK para o emulador)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" || echo "(nada novo)"
git push origin main || { echo "FALHOU: git push"; exit 1; }
npx eas build --platform android --profile apk-teste --non-interactive || { echo "FALHOU: build APK"; exit 1; }
echo "== APK PRONTO $(date)"
