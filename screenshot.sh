#!/bin/bash
# Take the three dossier screenshots of the built dashboard (1440x900 PNG).
# Usage: ./screenshot.sh  (run from the entry directory; out/ must exist)
set -euo pipefail
CHROME="$HOME/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome"
OUT="$PWD/out"
[ -x "$CHROME" ] || { echo "no chrome at $CHROME"; exit 1; }
[ -f "$OUT/dashboard/index.html" ] || { echo "no out/dashboard/index.html: run main.ts first"; exit 1; }

shot() {
  local url="$1" dest="$2"
  "$CHROME" --headless=new --disable-gpu --no-sandbox --hide-scrollbars \
    --window-size=1440,900 --virtual-time-budget=8000 \
    --screenshot="$dest" "$url" 2>/dev/null
  echo "$dest: $(stat -c%s "$dest") bytes, $(file -b "$dest")"
}

shot "file://$OUT/dashboard/index.html" "$PWD/entry-shots-tmp-1.png"
shot "file://$OUT/dashboard/index.html#p=steakhouse-financial" "$PWD/entry-shots-tmp-2.png"
shot "file://$OUT/dashboard/index.html#category=Dexs" "$PWD/entry-shots-tmp-3.png"
mkdir -p "$PWD/screenshots"
mv "$PWD/entry-shots-tmp-1.png" "$PWD/screenshots/1-board.png"
mv "$PWD/entry-shots-tmp-2.png" "$PWD/screenshots/2-detail.png"
mv "$PWD/entry-shots-tmp-3.png" "$PWD/screenshots/3-filtered.png"
echo "done: screenshots/ refreshed"
