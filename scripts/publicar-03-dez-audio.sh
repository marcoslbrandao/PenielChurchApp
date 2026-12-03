#!/bin/bash
# 03/12/2026: audio do chat continua tocando quando chega mensagem nova
# (player fora da bolha) e notificacao sem som enquanto um audio toca.
cd "$(dirname "$0")/.."
LOG="scripts/publicar-03-dez-audio.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done
git add lib/audioDoChat.ts components/AudioMensagem.tsx components/ChatGeralModal.tsx lib/useNotifications.ts scripts/publicar-03-dez-audio.sh
git commit -m "fix(chats): audio continua tocando quando chega mensagem nova

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_015Hcwi9u83TXYSMWdeUg1yJ" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push"; exit 1; }
npx eas update --branch production --environment production --message "Chats: audio nao para quando chega mensagem" --non-interactive || { echo "FALHOU: eas update"; exit 1; }
echo "== TUDO PUBLICADO $(date)"
