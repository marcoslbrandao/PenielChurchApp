#!/bin/bash
# 03/12/2026: "Compartilhar -> Peniel" mostra tambem os grupos de conversa e as conversas privadas.
cd "$(dirname "$0")/.."
LOG="scripts/publicar-03-dez-compartilhar.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done
git add components/RecebeCompartilhamento.tsx scripts/publicar-03-dez-compartilhar.sh
git commit -m "feat(compartilhar): grupos de conversa e conversas privadas no Compartilhar para o Peniel

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_015Hcwi9u83TXYSMWdeUg1yJ" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push"; exit 1; }
npx eas update --branch production --environment production --message "Compartilhar: grupos de conversa e conversas privadas" --non-interactive || { echo "FALHOU: eas update"; exit 1; }
echo "== TUDO PUBLICADO $(date)"
