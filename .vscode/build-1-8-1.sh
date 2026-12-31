#!/bin/bash
# Build iPhone 1.8.1 -> TestFlight (NAO envia para a revisao da Apple).
# Rodar DEPOIS do publicar-ajustes.sh, que faz o commit e o push.
# runtimeVersion continua 1.8.0: o mesmo OTA serve a 1.8.0 e a 1.8.1.
cd "$(dirname "$0")/.."
LOG=".vscode/build.log"
exec > >(tee "$LOG") 2>&1
echo "== inicio $(date)"
npx eas build --platform ios --profile production --auto-submit-with-profile interno --non-interactive || { echo "FALHOU: build iPhone"; exit 1; }
echo "== IPHONE 1.8.1 ENVIADO AO TESTFLIGHT $(date)"
