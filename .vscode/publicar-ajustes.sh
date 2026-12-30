#!/bin/bash
# Publica 30/12/2026: series de devocionais nos grupos + aviso so para os
# voluntarios das escalas.
# ATENCAO: o passo 1 ENVIA a notificacao da escala jan-mar aos voluntarios
# (uma vez so; rodar de novo nao repete).
cd "$(dirname "$0")/.."
LOG=".vscode/publicar.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
limpar_locks() { for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done; true; }

echo "== 1/3 banco (e notificacao da escala)"
npx --yes supabase@3.8.0 db push --remote --yes || { echo "FALHOU: db push"; exit 1; }

echo "== 2/3 git"
limpar_locks
git add supabase/migrations/20261230210000_aviso_so_para_voluntarios.sql supabase/migrations/20261230220000_series_dos_grupos.sql \
  supabase/migrations/20261230230000_notificacao_escala_jan_mar.sql components/DevocionaisAdmin.tsx components/GrupoAdminModal.tsx \
  lib/destinoNotificacao.ts lib/devocionalSeries.ts locales/pt.json locales/en.json locales/es.json locales/fr.json \
  screens/AdminScreen.tsx screens/DevocionaisScreen.tsx screens/GruposScreen.tsx screens/HomeScreen.tsx .vscode/publicar-ajustes.sh
git commit -m "feat(grupos): series de devocionais; aviso so para voluntarios das escalas

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push"; exit 1; }

echo "== 3/3 eas update: 1.7.0 (lojas) e 1.8.0"
trap 'sed -i "" "s/\"runtimeVersion\": \"1.7.0\"/\"runtimeVersion\": \"1.8.0\"/" app.json' EXIT
sed -i '' 's/"runtimeVersion": "1.8.0"/"runtimeVersion": "1.7.0"/' app.json
npx eas update --branch production --environment production --message "Series de devocionais nos grupos; aviso da escala" --non-interactive || { echo "FALHOU: eas update 1.7.0"; exit 1; }
sed -i '' 's/"runtimeVersion": "1.7.0"/"runtimeVersion": "1.8.0"/' app.json
npx eas update --branch production --environment production --message "Series de devocionais nos grupos; aviso da escala (1.8.0)" --non-interactive || { echo "FALHOU: eas update 1.8.0"; exit 1; }

echo "== TUDO PUBLICADO $(date)"
