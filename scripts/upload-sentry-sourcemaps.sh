#!/usr/bin/env bash
# Upload Vite/Electron Forge build artifacts as Sentry source maps.
# Skips gracefully when SENTRY_AUTH_TOKEN is unset (does not fail the release).
set -euo pipefail

if [ -z "${SENTRY_AUTH_TOKEN:-}" ]; then
  echo "SENTRY_AUTH_TOKEN not set — skipping Sentry source map upload."
  exit 0
fi

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

VERSION="$(node -p "require('./package.json').version")"
RELEASE="itracksy@${VERSION}"

export SENTRY_ORG="${SENTRY_ORG:-hunght}"
export SENTRY_PROJECT="${SENTRY_PROJECT:-itracksy}"
export SENTRY_URL="${SENTRY_URL:-https://de.sentry.io}"

echo "Uploading source maps for release ${RELEASE} (org=${SENTRY_ORG} project=${SENTRY_PROJECT})"

# Create release if needed (idempotent)
npx --yes @sentry/cli releases new "$RELEASE" || true

UPLOAD_DIRS=()
if [ -d ".vite/build" ]; then
  UPLOAD_DIRS+=(".vite/build")
fi
if [ -d ".vite/renderer" ]; then
  UPLOAD_DIRS+=(".vite/renderer")
fi

if [ ${#UPLOAD_DIRS[@]} -eq 0 ]; then
  echo "No .vite build output found — skipping source map upload."
  exit 0
fi

for dir in "${UPLOAD_DIRS[@]}"; do
  echo "Uploading from ${dir}..."
  npx --yes @sentry/cli sourcemaps upload \
    --release "$RELEASE" \
    --url-prefix "~/" \
    "$dir" || {
      echo "Warning: source map upload from ${dir} failed; continuing."
    }
done

npx --yes @sentry/cli releases finalize "$RELEASE" || true
echo "Sentry source map upload finished for ${RELEASE}."
