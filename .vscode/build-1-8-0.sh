#!/bin/bash
# Build 1.8.0 - 2a tentativa (18/12/2026)
#   Android: corrige o conflito do ML Kit no AndroidManifest e refaz o build -> teste interno
#   iPhone : o build fe05f26a ja esta pronto/compilando -> envia para o TestFlight
cd "$(dirname "$0")/.."
LOG=".vscode/build.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
for f in .git/index.lock .git/HEAD.lock; do [ -e "$f" ] && mv "$f" "$f.old-$(date +%s)"; done

echo "== 1/3 git"
git add android/app/src/main/AndroidManifest.xml .vscode/build-1-8-0.sh
git commit -m "android: junta as dependencias do ML Kit (barcode_ui + subject_segment) no manifest

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" || echo "(nada novo para commitar)"
git push origin main || { echo "FALHOU: git push"; exit 1; }

echo "== 2/3 iPhone -> TestFlight (espera o build terminar)"
npx eas submit -p ios --id fe05f26a-f73c-4889-b84f-df1fae186cd6 --profile interno --non-interactive || echo "FALHOU: envio do iPhone (continuando com o Android)"

echo "== 3/3 Android -> build novo + teste interno"
npx eas build --platform android --profile production --auto-submit-with-profile interno --non-interactive || { echo "FALHOU: build Android"; exit 1; }

echo "== FIM $(date)"
