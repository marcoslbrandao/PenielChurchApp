#!/bin/bash
# Publica 01/12/2026 (tarde): recursos do WhatsApp nos chats — enquete, fixar,
# @menção, encaminhar, silenciar conversa, grupo só de avisos e admins, foto e
# descrição do grupo, digitando/online, tiques, áudio 1,5x/2x, buscar, arrastar
# para responder, editar (15 min) e copiar.
# + 03/12: banner de aniversário da Home fechado no X não volta até o dia seguinte.
# ANTES: supabase/migrations/20261201150000_chat_recursos_whatsapp.sql no SQL Editor
# (o Claude roda pelo Chrome).
cd "$(dirname "$0")/.."
LOG="scripts/publicar-01-dez-chat.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
MSG="feat(chat): recursos do WhatsApp - enquete, fixar, mencao, encaminhar, silenciar, grupo de avisos, digitando/online, tiques, audio 2x, busca, arrastar p/ responder, editar; banner de aniversario fechado nao volta no mesmo dia

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_015Hcwi9QzNwa4MiBQPGuEtb"
limpar_locks() { for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done; true; }

echo "== 1/3 git"
limpar_locks
git add App.tsx components/AudioMensagem.tsx components/ChatGeralModal.tsx components/GrupoConversa.tsx \
  components/ChatExtras.tsx lib/chatFonte.ts lib/chatGeral.ts lib/conversas.ts lib/chatRecursos.ts \
  lib/encaminhar.ts lib/presenca.ts locales/en.json locales/es.json locales/fr.json locales/pt.json \
  screens/ConversasScreen.tsx components/BirthdayBanner.tsx supabase/functions/banda-notifications/index.ts \
  supabase/functions/content-notifications/index.ts \
  supabase/migrations/20261201150000_chat_recursos_whatsapp.sql scripts/publicar-01-dez-chat.sh
git commit -m "$MSG" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push"; exit 1; }

echo "== 2/3 deploy das funcoes de push (silenciar conversa)"
npx --yes supabase@2 functions deploy content-notifications --project-ref yudulaqsqhzbbarhxbnr --use-api --no-verify-jwt || echo "AVISO: deploy content-notifications falhou"
npx --yes supabase@2 functions deploy banda-notifications --project-ref yudulaqsqhzbbarhxbnr --use-api --no-verify-jwt || echo "AVISO: deploy banda-notifications falhou"

echo "== 3/3 eas update"
npx eas update --branch production --environment production --message "Chat: enquete, fixar, mencao, encaminhar, silenciar, digitando/online, tiques, audio 2x, busca, editar; banner de aniversario fica fechado" --non-interactive || { echo "FALHOU: eas update"; exit 1; }

echo "== TUDO PUBLICADO $(date)"
