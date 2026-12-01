#!/bin/bash
# Publica 01/12/2026: versiculos de Natal/gratidao/janeiro por data, Chat da Igreja
# verde (WhatsApp), grupos de conversa criados por membros, GIFs e figurinhas.
# ANTES: rodar no SQL Editor (nesta ordem):
#   supabase/migrations/20261201110000_versiculos_por_data.sql
#   supabase/migrations/20261201120000_grupos_de_conversa.sql
cd "$(dirname "$0")/.."
LOG="scripts/publicar-01-dez.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
MSG="feat: versiculos por data (Natal/gratidao/janeiro), Chat da Igreja verde, grupos de conversa, GIFs e figurinhas

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_015Hcwi9QzNwa4MiBQPGuEtb"
limpar_locks() { for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done; true; }

echo "== 1/3 git"
limpar_locks
git add components/ChatGeralCard.tsx components/ChatGeralModal.tsx components/MemesModal.tsx \
  components/RecebeCompartilhamento.tsx components/GrupoConversa.tsx \
  lib/chatFonte.ts lib/conversas.ts lib/versiculoDoDia.ts lib/gifs.ts \
  locales/en.json locales/es.json locales/fr.json locales/pt.json \
  screens/BibleScreen.tsx screens/ConversasScreen.tsx screens/HomeScreen.tsx screens/PerfilScreen.tsx \
  supabase/functions/gifs/index.ts \
  supabase/migrations/20261201110000_versiculos_por_data.sql \
  supabase/migrations/20261201120000_grupos_de_conversa.sql \
  scripts/publicar-01-dez.sh
git commit -m "$MSG" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push"; exit 1; }

[ "$1" = "git" ] && { echo "== so git: ok $(date)"; exit 0; }

echo "== 2/3 deploy gifs"
npx --yes supabase@2 functions deploy gifs --project-ref yudulaqsqhzbbarhxbnr --use-api || echo "AVISO: deploy gifs falhou (o resto continua; a aba GIFs mostra 'sendo ligada')"

echo "== 3/3 eas update"
npx eas update --branch production --environment production --message "Versiculos de Natal; Chat da Igreja verde; grupos de conversa; GIFs e figurinhas" --non-interactive || { echo "FALHOU: eas update"; exit 1; }

echo "== TUDO PUBLICADO $(date)"
