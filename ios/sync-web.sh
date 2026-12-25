#!/bin/sh
# Copy the mobile web app that is shared with the Android shell into the iOS bundle.
set -eu
ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
DEST="$ROOT/ios/DSHPocket/www"
mkdir -p "$DEST"
for name in index.html app.js styles.css markdown.js icon.svg manifest.webmanifest; do
    cp "$ROOT/plugin/public/$name" "$DEST/$name"
done
echo "Synced mobile web assets into ios/DSHPocket/www"
