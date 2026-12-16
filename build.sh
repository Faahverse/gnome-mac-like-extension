#!/usr/bin/env bash
# Compiles the GSettings schema and packages the extension into a zip
# that `gnome-extensions install` accepts.
set -euo pipefail

cd "$(dirname "$0")"

UUID="maclike-shell@local"
OUT_DIR="dist"
ZIP="$OUT_DIR/$UUID.shell-extension.zip"

glib-compile-schemas --strict schemas/

mkdir -p "$OUT_DIR"
rm -f "$ZIP"
zip -qr "$ZIP" \
    metadata.json extension.js prefs.js stylesheet.css \
    lib features prefs schemas icons

echo "Built $ZIP"
