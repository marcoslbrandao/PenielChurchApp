#!/bin/bash
# 03/12/2026: Acesso rápido da Home só com Bíblia, Calendário, Oferta e Grupos
# (a Agenda já está na barra de baixo); quadrados mais largos e rótulo numa linha.
# + Oferta no mesmo padrão dos outros cartões; só o ícone (coração branco, maior) em destaque.
cd "$(dirname "$0")/.."
LOG="scripts/publicar-03-dez-acesso.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
for f in .git/index.lock .git/HEAD.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done
git add screens/HomeScreen.tsx scripts/publicar-03-dez-acesso.sh
git commit -m "feat(home): Oferta no mesmo padrao dos atalhos, coracao maior

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_015Hcwi8gDPSh5o9wGXdZ8wt" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push"; exit 1; }
npx eas update --branch production --environment production --message "Home: Oferta no mesmo padrao dos atalhos" --non-interactive || { echo "FALHOU: eas update"; exit 1; }
echo "== TUDO PUBLICADO $(date)"
