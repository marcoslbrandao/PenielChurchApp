#!/bin/bash
# 03/12/2026: Calendário anual com os meses em maiúscula (Janeiro, Fevereiro...).
cd "$(dirname "$0")/.."
LOG="scripts/publicar-03-dez-meses.log"
exec > >(tee "$LOG") 2>&1
for f in .git/index.lock .git/HEAD.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done
git add components/CalendarioAnual.tsx scripts/publicar-03-dez-meses.sh
git commit -m "fix(calendario): nomes dos meses com inicial maiuscula

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_015Hcwi8gDPSh5o9wGXdZ8wt" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push"; exit 1; }
npx eas update --branch production --environment production --message "Calendario: meses com inicial maiuscula" --non-interactive || { echo "FALHOU: eas update"; exit 1; }
echo "== TUDO PUBLICADO $(date)"
