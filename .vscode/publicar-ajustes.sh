#!/bin/bash
# Publica 26/12/2026: aviso fixo na Home (nao some ao fechar). Sem notificacao.
# Banco antes do app: o app le a coluna nova.
cd "$(dirname "$0")/.."
APP="$PWD"
LOG="$APP/.vscode/publicar.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
limpar_locks() { for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done; true; }
ASSINA="Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"

echo "== 1/3 banco"
npx --yes supabase@3.8.0 db push --remote --yes || { echo "FALHOU: db push"; exit 1; }

echo "== 2/3 git do app"
limpar_locks
git add screens/HomeScreen.tsx supabase/migrations/20261226140000_aviso_fixo_na_home.sql .vscode/publicar-ajustes.sh
git commit -m "feat(avisos): aviso fixo na Home

$ASSINA" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push do app"; exit 1; }

echo "== 3/3 eas update: 1.7.0 (lojas) e 1.8.0 (TestFlight)"
trap 'sed -i "" "s/\"runtimeVersion\": \"1.7.0\"/\"runtimeVersion\": \"1.8.0\"/" app.json' EXIT
sed -i '' 's/"runtimeVersion": "1.8.0"/"runtimeVersion": "1.7.0"/' app.json
npx eas update --branch production --environment production --message "Aviso fixo na Home" --non-interactive || { echo "FALHOU: eas update 1.7.0"; exit 1; }
sed -i '' 's/"runtimeVersion": "1.7.0"/"runtimeVersion": "1.8.0"/' app.json
npx eas update --branch production --environment production --message "Aviso fixo na Home (1.8.0)" --non-interactive || { echo "FALHOU: eas update 1.8.0"; exit 1; }

echo "== TUDO PUBLICADO $(date)"
