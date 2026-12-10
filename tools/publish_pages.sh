#!/usr/bin/env bash
# Publishes simulator/web/dist to the gh-pages branch (https://bennyellis.github.io/Infono/).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
node "$ROOT/simulator/web/build.mjs"
TMP="$(mktemp -d)"
cp -r "$ROOT/simulator/web/dist/." "$TMP/" && rm -f "$TMP/infono-simulator.inline.html" && touch "$TMP/.nojekyll"
cd "$TMP" && git init -q -b gh-pages && git add -A && git commit -qm "Publish Infono simulator build"
git push -f "$(git -C "$ROOT" remote get-url origin)" gh-pages:gh-pages
echo "Published. GitHub Pages updates within a minute or two."
