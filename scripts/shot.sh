#!/usr/bin/env bash
# Captura una URL a PNG con Chromium headless (WebGL por SwiftShader). Uso:
#   scripts/shot.sh <url> <salida.png> [ancho=1440] [alto=900] [espera_ms=9000]
# Ejemplo: scripts/shot.sh http://localhost:5174 /tmp/vatio.png 1440 900 12000
set -euo pipefail
URL="$1"; OUT="$2"; W="${3:-1440}"; H="${4:-900}"; WAIT="${5:-9000}"
PROFILE="$(mktemp -d)"
# Tope de memoria: en esta máquina systemd-oomd mata TODO el scope de la terminal si memoria+swap pasan del 90 %.
# Chromium con WebGL por software (SwiftShader) puede consumir varios GB; en su propio cgroup, si se desborda
# muere solo él. MemorySwapMax=0 evita que empuje a swap al resto del sistema.
CAP=(); command -v systemd-run >/dev/null && CAP=(systemd-run --user --scope --quiet -p MemoryMax=3G -p MemorySwapMax=0)
"${CAP[@]}" timeout 120 chromium --headless=new --no-sandbox --disable-gpu-sandbox --use-angle=swiftshader --use-gl=angle \
  --enable-unsafe-swiftshader --ignore-gpu-blocklist --hide-scrollbars --force-device-scale-factor=1 \
  --user-data-dir="$PROFILE" --window-size="$W,$H" --virtual-time-budget="$WAIT" \
  --screenshot="$OUT" "$URL" >/dev/null 2>&1 || true
rm -rf "$PROFILE"
[ -s "$OUT" ] && echo "OK $OUT" || { echo "FALLÓ la captura"; exit 1; }
