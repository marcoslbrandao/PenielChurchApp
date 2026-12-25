#!/bin/bash
# Publica 25/12/2026: todos os chats notificam toda mensagem
# (+ botao Compartilhar do evento, de 21/12, que ainda nao tinha saido).
# A ORDEM importa: a funcao sai antes da migracao, senao a mensagem que abre a
# conversa de um grupo chegaria duas vezes.
cd "$(dirname "$0")/.."
LOG=".vscode/publicar.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
MSG="feat(chats): toda mensagem notifica em todos os chats + botao Compartilhar no evento

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
limpar_locks() { for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done; true; }

echo "== 1/4 funcao content-notifications"
npx --yes supabase@2 functions deploy content-notifications --project-ref yudulaqsqhzbbarhxbnr --use-api --no-verify-jwt || { echo "FALHOU: deploy content-notifications (nada mais foi publicado)"; exit 1; }

echo "== 2/4 banco"
npx supabase db push --remote --yes || { echo "FALHOU: db push. Enquanto nao rodar, o chat dos GRUPOS fica sem notificacao: me avise"; exit 1; }

echo "== 3/4 git"
limpar_locks
git add lib/useNotifications.ts supabase/functions/content-notifications/index.ts \
  supabase/migrations/20261225210000_chats_notificam_toda_mensagem.sql \
  lib/compartilharEvento.ts screens/HomeScreen.tsx screens/AgendaScreen.tsx .vscode/publicar-ajustes.sh
git commit -m "$MSG" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push"; exit 1; }

echo "== 4/4 eas update: 1.7.0 (lojas) e 1.8.0 (TestFlight)"
trap 'sed -i "" "s/\"runtimeVersion\": \"1.7.0\"/\"runtimeVersion\": \"1.8.0\"/" app.json' EXIT
sed -i '' 's/"runtimeVersion": "1.8.0"/"runtimeVersion": "1.7.0"/' app.json
npx eas update --branch production --environment production --message "Chats: toda mensagem notifica" --non-interactive || { echo "FALHOU: eas update 1.7.0"; exit 1; }
sed -i '' 's/"runtimeVersion": "1.7.0"/"runtimeVersion": "1.8.0"/' app.json
npx eas update --branch production --environment production --message "Chats: toda mensagem notifica (1.8.0)" --non-interactive || { echo "FALHOU: eas update 1.8.0"; exit 1; }

echo "== TUDO PUBLICADO $(date)"
