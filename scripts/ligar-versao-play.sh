#!/bin/bash
# 05/12/2026: aviso automatico de versao nova do Android (funcao versao-play).
# A migracao (cron + versao 1.7.0) ja foi rodada no SQL Editor.
set -e
cd "$(dirname "$0")/.."

echo "== Chave do Google Play como segredo do Supabase =="
npx supabase@2 secrets set GOOGLE_PLAY_SA="$(cat google-play-service-account.json)" --project-ref yudulaqsqhzbbarhxbnr

echo "== Publicar a funcao =="
npx supabase@2 functions deploy versao-play --project-ref yudulaqsqhzbbarhxbnr

echo "== Testar (deve mostrar noPlay: 1.7.0) =="
ANON=$(grep -o "EXPO_PUBLIC_SUPABASE_ANON_KEY=.*" .env | cut -d= -f2-)
curl -s -X POST "https://yudulaqsqhzbbarhxbnr.supabase.co/functions/v1/versao-play" \
  -H "Authorization: Bearer $ANON" -H "Content-Type: application/json" -d '{}'
echo ""

echo "== Commit =="
git add supabase/functions/versao-play/index.ts supabase/migrations/20261205210000_versao_play.sql scripts/ligar-versao-play.sh
git commit -m "feat(versao): aviso automatico de versao nova do Android pelo Google Play"
git push
