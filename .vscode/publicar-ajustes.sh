#!/bin/bash
# Publica 26/12/2026: lider e membro conseguem enviar a imagem do evento (banco,
# vale na hora) + cartao de evento do chat sem Vou/Talvez/Nao vou (app).
# Sem notificacao.
cd "$(dirname "$0")/.."
LOG=".vscode/publicar.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
limpar_locks() { for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done; true; }

echo "== 1/3 banco"
npx --yes supabase@3.8.0 db push --remote --yes || { echo "FALHOU: db push"; exit 1; }

echo "== 2/3 git"
limpar_locks
git add supabase/migrations/20261226150000_capa_do_evento_lider_e_membro.sql components/ChatCartoes.tsx \
  components/GrupoAdminModal.tsx locales/pt.json locales/en.json locales/es.json locales/fr.json .vscode/publicar-ajustes.sh
git commit -m "fix(eventos): lider e membro enviam a imagem; cartao do chat sem Vou/Talvez/Nao vou

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push"; exit 1; }

echo "== 3/3 eas update: 1.7.0 (lojas) e 1.8.0 (TestFlight)"
trap 'sed -i "" "s/\"runtimeVersion\": \"1.7.0\"/\"runtimeVersion\": \"1.8.0\"/" app.json' EXIT
sed -i '' 's/"runtimeVersion": "1.8.0"/"runtimeVersion": "1.7.0"/' app.json
npx eas update --branch production --environment production --message "Evento do chat sem enquete" --non-interactive || { echo "FALHOU: eas update 1.7.0"; exit 1; }
sed -i '' 's/"runtimeVersion": "1.7.0"/"runtimeVersion": "1.8.0"/' app.json
npx eas update --branch production --environment production --message "Evento do chat sem enquete (1.8.0)" --non-interactive || { echo "FALHOU: eas update 1.8.0"; exit 1; }

echo "== TUDO PUBLICADO $(date)"
