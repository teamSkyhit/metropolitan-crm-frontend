#!/usr/bin/env bash
# Assemble the Next.js standalone runtime bundle for production deploys.
# GitHub Actions runs this after `npm run build`. The droplet never builds.
set -euo pipefail

SHA="${1:?usage: package-standalone.sh <git-sha>}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
STANDALONE="$ROOT/.next/standalone"
STATIC_DIR="$ROOT/.next/static"
PUBLIC_DIR="$ROOT/public"
OUT_DIR="$ROOT/dist"
STAGE="$OUT_DIR/bundle"
TARBALL="$OUT_DIR/metropolitan-crm-${SHA}.tar.gz"

fail() {
  printf 'package-standalone: %s\n' "$*" >&2
  exit 1
}

[[ -f "$STANDALONE/server.js" ]] || fail "missing $STANDALONE/server.js (enable output: 'standalone')"
[[ -d "$STANDALONE/.next" ]] || fail "missing $STANDALONE/.next"
[[ -d "$STANDALONE/node_modules/next" ]] || fail "standalone bundle is missing traced next runtime files"
[[ -d "$STATIC_DIR" ]] || fail "missing $STATIC_DIR"

rm -rf "$STAGE"
mkdir -p "$STAGE/.next/static"
cp -a "$STANDALONE/." "$STAGE/"
cp -a "$STATIC_DIR/." "$STAGE/.next/static/"

if [[ -d "$PUBLIC_DIR" ]]; then
  mkdir -p "$STAGE/public"
  cp -a "$PUBLIC_DIR/." "$STAGE/public/"
fi

cp "$ROOT/ecosystem.config.cjs" "$STAGE/ecosystem.config.cjs"
mkdir -p "$STAGE/scripts"
cp "$ROOT/scripts/deploy-release.sh" "$STAGE/scripts/deploy-release.sh"
cp "$ROOT/scripts/rollback-release.sh" "$STAGE/scripts/rollback-release.sh"
chmod 755 "$STAGE/scripts/"*.sh

[[ -f "$STAGE/server.js" ]] || fail "packaged bundle is missing server.js"
[[ -d "$STAGE/.next/static" ]] || fail "packaged bundle is missing .next/static"
[[ -n "$(ls -A "$STAGE/.next/static")" ]] || fail "packaged .next/static is empty"
if [[ -d "$PUBLIC_DIR" ]]; then
  [[ -d "$STAGE/public" ]] || fail "packaged bundle is missing public/"
fi

mkdir -p "$OUT_DIR"
tar -C "$STAGE" -czf "$TARBALL" .
printf 'Wrote %s\n' "$TARBALL"
