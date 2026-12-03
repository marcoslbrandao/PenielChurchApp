#!/bin/bash
# 03/12/2026: respostas do evento (Vou / Talvez / Nao vou) uma por linha, largura toda.
cd "$(dirname "$0")/.."
LOG="scripts/publicar-03-dez-evento-largo.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done
git add components/ChatCartoes.tsx scripts/publicar-03-dez-evento-largo.sh
git commit -m "fix(chats): respostas do evento uma por linha, sem embolar

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_015Hcwi9u83TXYSMWdeUg1yJ" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push"; exit 1; }
npx eas update --branch production --environment production --message "Chats: respostas do evento uma por linha" --non-interactive || { echo "FALHOU: eas update"; exit 1; }
echo "== TUDO PUBLICADO $(date)"
