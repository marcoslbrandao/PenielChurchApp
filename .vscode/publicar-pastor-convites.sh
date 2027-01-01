#!/bin/bash
# Area do Pastor: convidar, avisar, calendario e lembrete de cada um (01/01/2027).
# Ordem: git, banco, funcao do calendario, app.
cd "$(dirname "$0")/.." || exit 1
LOG=".vscode/publicar-pastor-convites.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done

echo "== 1/4 git"
ARQS="App.tsx screens/ConviteScreen.tsx screens/PastorScreen.tsx components/CalendarioAnual.tsx lib/calendario.ts lib/convites.ts lib/destinoNotificacao.ts lib/pastor.ts locales/pt.json locales/en.json locales/es.json locales/fr.json supabase/functions/calendario/index.ts supabase/migrations/20270101150000_pastor_convites.sql .vscode/publicar-pastor-convites.sh"
git add $ARQS || { echo "FALHOU: git add"; exit 1; }
git commit -m "feat(pastor): convidar lideres, notificar, calendario e lembrete de cada um

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>" -- $ARQS || echo "(nada novo para commitar)"
git show --stat --oneline HEAD
git push origin main || { echo "FALHOU: git push"; exit 1; }

echo "== 2/4 banco"
npx --yes supabase@3.8.0 db push --remote --yes || { echo "FALHOU: banco. O app NAO foi publicado."; exit 1; }

echo "== 3/4 funcao do calendario"
npx --yes supabase@2 functions deploy calendario --project-ref yudulaqsqhzbbarhxbnr --use-api --no-verify-jwt || { echo "FALHOU: funcao calendario. O app NAO foi publicado."; exit 1; }

echo "== 4/4 app: 1.7.0 e 1.8.0"
trap 'sed -i "" "s/\"runtimeVersion\": \"1.7.0\"/\"runtimeVersion\": \"1.8.0\"/" app.json' EXIT
sed -i '' 's/"runtimeVersion": "1.8.0"/"runtimeVersion": "1.7.0"/' app.json
npx --yes eas update --branch production --environment production --message "Area do Pastor: convites e lembretes" --non-interactive || { echo "FALHOU: eas update 1.7.0"; exit 1; }
sed -i '' 's/"runtimeVersion": "1.7.0"/"runtimeVersion": "1.8.0"/' app.json
npx --yes eas update --branch production --environment production --message "Area do Pastor: convites e lembretes (1.8.0)" --non-interactive || { echo "FALHOU: eas update 1.8.0"; exit 1; }
echo "== TUDO PUBLICADO $(date)"
