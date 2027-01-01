#!/bin/bash
# Area do Pastor: 'Com quem' avisa, convidado confirma (01/01/2027).
# Ordem: git, banco (resposta do convidado), app.
cd "$(dirname "$0")/.." || exit 1
LOG=".vscode/publicar-pastor-confirmacao.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done

echo "== 1/3 git"
ARQS="components/CalendarioAnual.tsx lib/calendario.ts lib/convites.ts lib/pastor.ts lib/destinoNotificacao.ts screens/AgendaScreen.tsx screens/ConviteScreen.tsx screens/PastorScreen.tsx locales/pt.json locales/en.json locales/es.json locales/fr.json supabase/migrations/20270101160000_pastor_convites_confirmacao.sql .vscode/publicar-pastor-confirmacao.sh"
git add $ARQS || { echo "FALHOU: git add"; exit 1; }
git commit -m "feat(pastor): 'Com quem' avisa a pessoa e o convidado confirma

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>" -- $ARQS || echo "(nada novo para commitar)"
git show --stat --oneline HEAD
git push origin main || { echo "FALHOU: git push"; exit 1; }

echo "== 2/3 banco"
npx --yes supabase@3.8.0 db push --remote --yes || { echo "FALHOU: banco. O app NAO foi publicado."; exit 1; }

echo "== 3/3 app: 1.7.0 e 1.8.0"
trap 'sed -i "" "s/\"runtimeVersion\": \"1.7.0\"/\"runtimeVersion\": \"1.8.0\"/" app.json' EXIT
sed -i '' 's/"runtimeVersion": "1.8.0"/"runtimeVersion": "1.7.0"/' app.json
npx --yes eas update --branch production --environment production --message "Pastor: convidado confirma" --non-interactive || { echo "FALHOU: eas update 1.7.0"; exit 1; }
sed -i '' 's/"runtimeVersion": "1.7.0"/"runtimeVersion": "1.8.0"/' app.json
npx --yes eas update --branch production --environment production --message "Pastor: convidado confirma (1.8.0)" --non-interactive || { echo "FALHOU: eas update 1.8.0"; exit 1; }
echo "== TUDO PUBLICADO $(date)"
