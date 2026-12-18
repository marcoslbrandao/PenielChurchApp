#!/bin/bash
# Publica 18/12/2026 (2): botao "Ver leituras" do plano de leitura cabe numa linha.
cd "$(dirname "$0")/.."
LOG=".vscode/publicar.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
MSG="fix(biblia): botao Ver leituras cabe inteiro ao lado de Trocar plano

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
limpar_locks() { for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done; true; }

echo "== 1/2 git"
limpar_locks
git add components/PlanosLeitura.tsx locales/pt.json locales/en.json locales/es.json locales/fr.json .vscode/publicar-ajustes.sh
git commit -m "$MSG" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push"; exit 1; }

echo "== 2/2 eas update para quem tem o app 1.7.0"
sed -i '' 's/"runtimeVersion": "1.8.0"/"runtimeVersion": "1.7.0"/' app.json
trap 'sed -i "" "s/\"runtimeVersion\": \"1.7.0\"/\"runtimeVersion\": \"1.8.0\"/" app.json' EXIT
npx eas update --branch production --environment production --message "Plano de leitura: botao Ver leituras" --non-interactive || { echo "FALHOU: eas update"; exit 1; }

echo "== TUDO PUBLICADO $(date)"
