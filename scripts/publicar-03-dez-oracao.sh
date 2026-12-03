#!/bin/bash
# 03/12/2026: pedido de oracao em amarelo (o lilas sumia na bolha verde) + aviso ao Supabase no SQL dos cartoes.
cd "$(dirname "$0")/.."
LOG="scripts/publicar-03-dez-oracao.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done
git add components/ChatCartoes.tsx components/ChatGeralModal.tsx supabase/migrations/20261203200000_chat_cartoes_favoritas.sql scripts/publicar-03-dez-oracao.sh
git commit -m "fix(chats): pedido de oracao em amarelo, legivel na bolha verde

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_015Hcwi9u83TXYSMWdeUg1yJ" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push"; exit 1; }
npx eas update --branch production --environment production --message "Chats: pedido de oracao em amarelo" --non-interactive || { echo "FALHOU: eas update"; exit 1; }
echo "== TUDO PUBLICADO $(date)"
