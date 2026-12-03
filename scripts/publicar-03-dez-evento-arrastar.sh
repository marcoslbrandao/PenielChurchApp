#!/bin/bash
# 03/12/2026: evento com botao marcado visivel (laranja, nao branco no branco) e arrastar para responder mais facil.
cd "$(dirname "$0")/.."
LOG="scripts/publicar-03-dez-evento-arrastar.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done
git add components/ChatCartoes.tsx components/ChatExtras.tsx scripts/publicar-03-dez-evento-arrastar.sh
git commit -m "fix(chats): botao do evento visivel na propria bolha; arrastar para responder mais facil

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_015Hcwi9u83TXYSMWdeUg1yJ" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push"; exit 1; }
npx eas update --branch production --environment production --message "Chats: evento visivel, arrastar para responder mais facil" --non-interactive || { echo "FALHOU: eas update"; exit 1; }
echo "== TUDO PUBLICADO $(date)"
