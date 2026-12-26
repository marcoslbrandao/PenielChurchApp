#!/bin/bash
# Publica 26/12/2026: recesso dos cultos (sem culto 27/12 e 03/01).
# A ORDEM importa: site (as imagens moram nele) -> banco (dispara a
# notificacao para todos) -> app.
cd "$(dirname "$0")/.."
APP="$PWD"
LOG="$APP/.vscode/publicar.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
limpar_locks() { for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done; true; }
ASSINA="Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"

echo "== 1/4 site"
cd "$APP/../peniel-site" || { echo "FALHOU: pasta peniel-site"; exit 1; }
limpar_locks
git add public/img/avisos src/lib/datas.ts src/lib/dados.ts src/lib/encontros.ts src/pages/index.astro src/pages/agenda.astro \
  src/components/home/Destaques.astro src/components/home/Hero.astro
git commit -m "feat: recesso dos cultos (27/12 e 03/01), proximo culto e aviso com banner

$ASSINA" || echo "(nada novo no site)"
git push origin main || { echo "FALHOU: git push do site (nada mais foi publicado)"; exit 1; }
IMG="https://penielchurch.org.uk/img/avisos/recesso-2027-parte"
echo "Esperando o site ficar pronto (ate 10 min)..."
PRONTO=0
for i in $(seq 60); do
  if curl -fsI "$IMG-1.jpg" >/dev/null 2>&1 && curl -fsI "$IMG-2.jpg" >/dev/null 2>&1; then PRONTO=1; break; fi
  sleep 10
done
[ "$PRONTO" = 1 ] || { echo "FALHOU: as imagens nao apareceram no site (aviso NAO enviado)"; exit 1; }

cd "$APP"
echo "== 2/4 banco (o aviso sai com notificacao)"
npx --yes supabase@3.8.0 db push --remote --yes || { echo "FALHOU: db push (aviso NAO enviado)"; exit 1; }

echo "== 3/4 git do app"
limpar_locks
git add screens/HomeScreen.tsx supabase/migrations/20261226110000_recesso_cultos_fim_de_ano.sql .vscode/publicar-ajustes.sh
git commit -m "feat(avisos): banner no aviso em destaque + recesso dos cultos na Home

$ASSINA" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push do app"; exit 1; }

echo "== 4/4 eas update: 1.7.0 (lojas) e 1.8.0 (TestFlight)"
trap 'sed -i "" "s/\"runtimeVersion\": \"1.7.0\"/\"runtimeVersion\": \"1.8.0\"/" app.json' EXIT
sed -i '' 's/"runtimeVersion": "1.8.0"/"runtimeVersion": "1.7.0"/' app.json
npx eas update --branch production --environment production --message "Recesso dos cultos + banner no aviso" --non-interactive || { echo "FALHOU: eas update 1.7.0"; exit 1; }
sed -i '' 's/"runtimeVersion": "1.7.0"/"runtimeVersion": "1.8.0"/' app.json
npx eas update --branch production --environment production --message "Recesso dos cultos + banner no aviso (1.8.0)" --non-interactive || { echo "FALHOU: eas update 1.8.0"; exit 1; }

echo "== TUDO PUBLICADO $(date)"
