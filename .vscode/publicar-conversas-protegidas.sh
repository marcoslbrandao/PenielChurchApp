#!/bin/bash
# Conversas protegidas guardadas sem prazo (31/12/2026). Site, banco, app.
cd "$(dirname "$0")/.." || exit 1
LOG=".vscode/publicar-conversas-protegidas.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
limpar_locks() { for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done; true; }

echo "== 1/4 site: politica de privacidade"
( cd ../peniel-site && limpar_locks \
  && git add src/pages/politica-de-privacidade.astro \
  && { git commit -m "docs(privacidade): conversas protegidas guardadas" || echo "(nada novo no site)"; } \
  && git push origin main ) || { echo "FALHOU: site"; exit 1; }

echo "== 2/4 git do app"
limpar_locks
git add locales/pt.json locales/en.json locales/es.json locales/fr.json lib/chatFonte.ts lib/conversas.ts screens/ConversasScreen.tsx \
  supabase/migrations/20261231150000_conversas_protegidas_guardadas.sql .vscode/publicar-conversas-protegidas.sh || { echo "FALHOU: git add"; exit 1; }
git commit -m "feat(chats): conversas protegidas guardadas sem prazo

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push"; exit 1; }

echo "== 3/4 banco"
npx --yes supabase@3.8.0 db push --remote --yes || { echo "FALHOU: banco. O app NAO foi publicado."; exit 1; }

echo "== 4/4 app: 1.7.0 e 1.8.0"
trap 'sed -i "" "s/\"runtimeVersion\": \"1.7.0\"/\"runtimeVersion\": \"1.8.0\"/" app.json' EXIT
sed -i '' 's/"runtimeVersion": "1.8.0"/"runtimeVersion": "1.7.0"/' app.json
npx --yes eas update --branch production --environment production --message "Conversas protegidas guardadas" --non-interactive || { echo "FALHOU: eas update 1.7.0"; exit 1; }
sed -i '' 's/"runtimeVersion": "1.7.0"/"runtimeVersion": "1.8.0"/' app.json
npx --yes eas update --branch production --environment production --message "Conversas protegidas guardadas (1.8.0)" --non-interactive || { echo "FALHOU: eas update 1.8.0"; exit 1; }
echo "== TUDO PUBLICADO $(date)"
