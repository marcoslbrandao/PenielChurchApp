#!/bin/bash
# Publica 28/12/2026: voluntario marca os dias em que nao pode servir ate o fim
# do 3o mes seguinte (em dezembro, 31/03) + fim padrao do gerador igual.
# Sem notificacao.
# + 30/12/2026: devocional do grupo com imagem (lider envia, edita e troca).
cd "$(dirname "$0")/.."
LOG=".vscode/publicar.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
limpar_locks() { for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done; true; }

echo "== 1/3 banco"
npx --yes supabase@3.8.0 db push --remote --yes || { echo "FALHOU: db push"; exit 1; }

echo "== 2/3 git"
limpar_locks
git add supabase/migrations/20261228180000_escala_indisponibilidade_3_meses.sql screens/EscalasScreen.tsx \
  screens/AdminScreen.tsx
git commit -m "feat(escalas): dias indisponiveis e gerador ate o fim do 3o mes seguinte

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>" || echo "(nada novo para commitar)"
git add supabase/migrations/20261230200000_imagem_do_devocional_lider.sql components/GrupoAdminModal.tsx \
  screens/GruposScreen.tsx .vscode/publicar-ajustes.sh
git commit -m "feat(grupos): devocional do grupo com imagem e edicao pelo lider

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push"; exit 1; }

echo "== 3/3 eas update: 1.7.0 (lojas) e 1.8.0"
trap 'sed -i "" "s/\"runtimeVersion\": \"1.7.0\"/\"runtimeVersion\": \"1.8.0\"/" app.json' EXIT
sed -i '' 's/"runtimeVersion": "1.8.0"/"runtimeVersion": "1.7.0"/' app.json
npx eas update --branch production --environment production --message "Devocional do grupo com imagem; escalas ate 3 meses" --non-interactive || { echo "FALHOU: eas update 1.7.0"; exit 1; }
sed -i '' 's/"runtimeVersion": "1.7.0"/"runtimeVersion": "1.8.0"/' app.json
npx eas update --branch production --environment production --message "Devocional do grupo com imagem; escalas ate 3 meses (1.8.0)" --non-interactive || { echo "FALHOU: eas update 1.8.0"; exit 1; }

echo "== TUDO PUBLICADO $(date)"
