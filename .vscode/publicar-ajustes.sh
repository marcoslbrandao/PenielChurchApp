#!/bin/bash
# Publica 26/12/2026: botao Compartilhar no aviso da Home. So app, sem banco e sem notificacao.
cd "$(dirname "$0")/.."
APP="$PWD"
LOG="$APP/.vscode/publicar.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
limpar_locks() { for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done; true; }
ASSINA="Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"

echo "== 1/2 git do app"
limpar_locks
git add screens/HomeScreen.tsx lib/compartilharEvento.ts .vscode/publicar-ajustes.sh
git commit -m "feat(avisos): botao Compartilhar no aviso da Home

$ASSINA" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push do app"; exit 1; }

echo "== 2/2 eas update: 1.7.0 (lojas) e 1.8.0 (TestFlight)"
trap 'sed -i "" "s/\"runtimeVersion\": \"1.7.0\"/\"runtimeVersion\": \"1.8.0\"/" app.json' EXIT
sed -i '' 's/"runtimeVersion": "1.8.0"/"runtimeVersion": "1.7.0"/' app.json
npx eas update --branch production --environment production --message "Compartilhar o aviso da Home" --non-interactive || { echo "FALHOU: eas update 1.7.0"; exit 1; }
sed -i '' 's/"runtimeVersion": "1.7.0"/"runtimeVersion": "1.8.0"/' app.json
npx eas update --branch production --environment production --message "Compartilhar o aviso da Home (1.8.0)" --non-interactive || { echo "FALHOU: eas update 1.8.0"; exit 1; }

echo "== TUDO PUBLICADO $(date)"
