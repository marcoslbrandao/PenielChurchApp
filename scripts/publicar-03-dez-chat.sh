#!/bin/bash
# 03/12/2026: chats com pedido de oracao ("Estou orando"), evento com presenca,
# versiculo da Biblia como cartao, contato, mensagens favoritas, apagar so para mim,
# midia/links/docs da conversa e referencias biblicas clicaveis. Vale para TODOS os chats.
# ANTES: rodar supabase/migrations/20261203200000_chat_cartoes_favoritas.sql no SQL Editor.
cd "$(dirname "$0")/.."
LOG="scripts/publicar-03-dez-chat.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done
git add supabase/migrations/20261203200000_chat_cartoes_favoritas.sql \
  lib/chatCartoes.ts lib/chatGeral.ts lib/chatFonte.ts lib/encaminhar.ts \
  components/ChatCartoes.tsx components/ChatGeralModal.tsx components/TextoComLinks.tsx \
  screens/BibleScreen.tsx locales/pt.json locales/en.json locales/es.json locales/fr.json \
  scripts/publicar-03-dez-chat.sh
git commit -m "feat(chats): pedido de oracao, evento com presenca, versiculo e contato como cartao; favoritas; apagar so para mim; midia/links/docs

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_015Hcwi9u83TXYSMWdeUg1yJ" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push"; exit 1; }
npx eas update --branch production --environment production --message "Chats: oracao, evento, versiculo, favoritas, midia" --non-interactive || { echo "FALHOU: eas update"; exit 1; }
echo "== TUDO PUBLICADO $(date)"
