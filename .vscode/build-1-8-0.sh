#!/bin/bash
# Build 1.8.0 (18/12/2026): iPhone e Android, versao de TESTE.
#   iPhone  -> TestFlight (nao vai para a revisao da Apple)
#   Android -> faixa de teste interno do Google Play (nao vai para producao)
# Depois de testar, a gente envia para a revisao/producao.
cd "$(dirname "$0")/.."
LOG=".vscode/build.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
limpar_locks() { for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done; true; }

echo "== 1/2 git"
limpar_locks
git add eas.json .vscode/build-1-8-0.sh
git commit -m "build: perfil de envio interno (TestFlight / teste interno) para a 1.8.0

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push"; exit 1; }

grep -q '"runtimeVersion": "1.8.0"' app.json || { echo "FALHOU: app.json nao esta em 1.8.0"; exit 1; }

echo "== 2/2 eas build (iPhone + Android) e envio para teste"
npx eas build --platform all --profile production --auto-submit-with-profile interno || { echo "FALHOU: eas build"; exit 1; }

echo "== BUILDS PRONTOS E ENVIADOS PARA TESTE $(date)"
