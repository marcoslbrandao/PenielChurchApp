#!/bin/bash
# Rolagem suave, "Reacoes e quem viu" e caixa de audio larga (01/01/2027). So JS.
# O eas update leva o codigo que esta na pasta. Se as "conversas protegidas"
# (31/12) ainda nao foram publicadas, chama o script delas, que faz site, banco
# e app na ordem certa e leva esta correcao junto (um OTA so).
cd "$(dirname "$0")/.." || exit 1
LOG=".vscode/publicar-rolagem.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done

echo "== git do app"
ARQS="components/ChatGeralModal.tsx components/AudioMensagem.tsx components/ChatCartoes.tsx components/ChatExtras.tsx components/EscolherEmoji.tsx components/RecebeCompartilhamento.tsx screens/BibleScreen.tsx screens/MembrosScreen.tsx .vscode/publicar-rolagem.sh"
git add $ARQS || { echo "FALHOU: git add"; exit 1; }
git commit -m "fix(chats): rolagem de Reacoes e quem viu, listas mais leves e caixa de audio larga

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>" -- $ARQS || echo "(nada novo para commitar)"
git show --stat --oneline HEAD

if [ -n "$(git status --porcelain -- locales lib/conversas.ts supabase/migrations/20261231150000_conversas_protegidas_guardadas.sql)" ]; then
  echo "== conversas protegidas ainda nao publicadas: vao juntas"
  bash .vscode/publicar-conversas-protegidas.sh
  exit $?
fi

git push origin main || { echo "FALHOU: git push"; exit 1; }
echo "== app: 1.7.0 e 1.8.0"
trap 'sed -i "" "s/\"runtimeVersion\": \"1.7.0\"/\"runtimeVersion\": \"1.8.0\"/" app.json' EXIT
sed -i '' 's/"runtimeVersion": "1.8.0"/"runtimeVersion": "1.7.0"/' app.json
npx --yes eas update --branch production --environment production --message "Rolagem suave e audio largo" --non-interactive || { echo "FALHOU: eas update 1.7.0"; exit 1; }
sed -i '' 's/"runtimeVersion": "1.7.0"/"runtimeVersion": "1.8.0"/' app.json
npx --yes eas update --branch production --environment production --message "Rolagem suave e audio largo (1.8.0)" --non-interactive || { echo "FALHOU: eas update 1.8.0"; exit 1; }
echo "== TUDO PUBLICADO $(date)"
