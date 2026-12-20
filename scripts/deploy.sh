#!/bin/sh
# Build zones and copy the output into the local zbCAD checkout's zones/ folder.
# Stops short of committing/pushing: review `git status` in zbCAD, then commit and push there.
set -e
cd "$(dirname "$0")/.."
SITE="${ZBCAD_DIR:-../zbCAD}"
[ -d "$SITE/.git" ] || { echo "zbCAD checkout not found at $SITE (set ZBCAD_DIR)"; exit 1; }
npm run build --workspace=packages/engine
npm run build --workspace=apps/web
# index.js keeps a fixed name, so a tab opened before this deploy, or a copy
# cached for a few minutes, still imports the previous build's hashed chunks.
# Keep those one release longer; anything older goes. The list of what a
# release shipped lives in .chunks (missing on the first run: keep all present).
DEST="$SITE/zones"
NEW=$(cd apps/web/dist && find assets -name '*-*.js' | sort)
if [ -f "$DEST/.chunks" ]; then PREV=$(cat "$DEST/.chunks")
else PREV=$( [ -d "$DEST/assets" ] && cd "$DEST" && find assets -name '*-*.js' | sort || true ); fi
# --delete drops everything else a build no longer produces; P protects hashed chunks from it.
rsync -a --delete --filter='P assets/*-*.js' --filter='P .chunks' apps/web/dist/ "$DEST/"
KEEP=$(printf '%s\n%s\n' "$NEW" "$PREV")
( cd "$DEST" && find assets -name '*-*.js' | sort ) | while read -r f; do
  printf '%s\n' "$KEEP" | grep -qxF "$f" || rm -f "${DEST:?}/${f:?}"
done
printf '%s\n' "$NEW" > "$DEST/.chunks"
git -C "$SITE" status --short zones
echo "Review, then: cd $SITE && git add zones && git commit -m 'Deploy zones' && git push"
