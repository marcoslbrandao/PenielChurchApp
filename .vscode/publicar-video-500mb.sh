#!/bin/bash
# Camera do chat grava video ao segurar; video de ate 500 MB compactado no
# celular (01/01/2027). Ordem: git, banco (buckets 150 MB), app.
cd "$(dirname "$0")/.." || exit 1
LOG=".vscode/publicar-video-500mb.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
for f in .git/index.lock .git/HEAD.lock .git/objects/maintenance.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done

echo "== 1/3 git"
ARQS="components/CameraDoChat.tsx components/ChatGeralModal.tsx components/RecebeCompartilhamento.tsx lib/chatAnexos.ts lib/chatGeral.ts lib/videoDoChat.ts locales/pt.json locales/en.json locales/es.json locales/fr.json supabase/migrations/20270101130000_chat_video_150mb.sql .vscode/publicar-video-500mb.sh"
git add $ARQS || { echo "FALHOU: git add"; exit 1; }
git commit -m "feat(chats): video de ate 500 MB compactado no celular; camera grava ao segurar

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>" -- $ARQS || echo "(nada novo para commitar)"
git show --stat --oneline HEAD
git push origin main || { echo "FALHOU: git push"; exit 1; }

echo "== 2/3 banco"
npx --yes supabase@3.8.0 db push --remote --yes || { echo "FALHOU: banco. O app NAO foi publicado."; exit 1; }

echo "== 3/3 app: 1.7.0 e 1.8.0"
trap 'sed -i "" "s/\"runtimeVersion\": \"1.7.0\"/\"runtimeVersion\": \"1.8.0\"/" app.json' EXIT
sed -i '' 's/"runtimeVersion": "1.8.0"/"runtimeVersion": "1.7.0"/' app.json
npx --yes eas update --branch production --environment production --message "Video ate 500 MB e camera" --non-interactive || { echo "FALHOU: eas update 1.7.0"; exit 1; }
sed -i '' 's/"runtimeVersion": "1.7.0"/"runtimeVersion": "1.8.0"/' app.json
npx --yes eas update --branch production --environment production --message "Video ate 500 MB e camera (1.8.0)" --non-interactive || { echo "FALHOU: eas update 1.8.0"; exit 1; }
echo "== TUDO PUBLICADO $(date)"
