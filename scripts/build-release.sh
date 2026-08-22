#!/usr/bin/env bash
#
# Build the release tarball: the one artefact the installer downloads.
#
# It carries the backend source, the built frontend, the installer and the
# management CLI, and a VERSION file. The name deliberately has no version in
# it, because GitHub serves the moving latest pointer at
# .../releases/latest/download/<file> and a filename with the tag in it could
# not be fetched from there. The tag lives inside, in VERSION.
#
# Usage:
#   bash scripts/build-release.sh --version v0.1.0 --output dist/release/v0.1.0
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION=""
OUTPUT="$ROOT/dist/release"
SKIP_FRONTEND=0

readonly NAME="pasarguard-manager"

usage() {
  cat >&2 <<'USAGE'
Build the PasarGuard Manager release tarball.

  --version <tag>    Version to stamp into VERSION (default: git describe)
  --output <dir>     Where to write the tarball (default: dist/release)
  --skip-frontend    Use the existing frontend/dist instead of rebuilding
  -h, --help         Show this message
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --version) VERSION="${2:-}"; shift 2 ;;
    --output) OUTPUT="${2:-}"; shift 2 ;;
    --skip-frontend) SKIP_FRONTEND=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) usage; printf 'error: unknown argument %s\n' "$1" >&2; exit 2 ;;
  esac
done

step() { printf '\033[1;34m==>\033[0m %s\n' "$*" >&2; }

if [[ -z "$VERSION" ]]; then
  # The same rule CI uses: the exact tag on HEAD, or an unversioned build that
  # is deliberately not installable.
  VERSION="$(git -C "$ROOT" describe --tags --exact-match 2>/dev/null || true)"
  if [[ -z "$VERSION" ]]; then
    VERSION="0.0.0-$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo unknown)"
  fi
fi

# The frontend is part of the app package now: app/web, building into
# app/web/dist. That built directory ships inside the app tree.
if (( SKIP_FRONTEND == 0 )); then
  step "Building the frontend"
  (cd "$ROOT/app/web" && (npm ci || npm install) && npm run build)
fi
[[ -f "$ROOT/app/web/dist/index.html" ]] ||
  { printf 'error: app/web/dist/index.html is missing; build the frontend first\n' >&2; exit 1; }

STAGING="$(mktemp -d)"
trap 'rm -rf "$STAGING"' EXIT
TREE="$STAGING/$NAME"

step "Assembling $VERSION"
mkdir -p "$TREE/scripts"
printf '%s\n' "$VERSION" > "$TREE/VERSION"

# The whole application is one package: app/ (Python) with app/web/dist (the
# built frontend) inside it. Sources and the built frontend only -- no
# virtualenv, no node_modules, no __pycache__, no data. The installer builds the
# Python environment on the target host, and the panel creates its own database.
#
# cp into $TREE (not $TREE/app): copying a directory into an existing directory
# of the same name would nest it as app/app.
cp -a "$ROOT/app" "$TREE/app"
cp -a "$ROOT/requirements.txt" "$TREE/requirements.txt"
# Only the frontend *build* ships. The TypeScript sources, node_modules and the
# build config are dev-time artefacts the server never reads — and shipping
# app/web/src would put a second, unused copy of the vendored fonts in the
# tarball. The sources live in git; the release carries what runs.
find "$TREE/app/web" -mindepth 1 -maxdepth 1 ! -name dist -exec rm -rf {} + 2>/dev/null || true
find "$TREE/app" -name '__pycache__' -type d -prune -exec rm -rf {} + 2>/dev/null || true
find "$TREE/app" -name '*.pyc' -delete 2>/dev/null || true
find "$TREE/app" -name '*.tsbuildinfo' -delete 2>/dev/null || true

cp -a "$ROOT/scripts/install.sh" "$TREE/scripts/install.sh"
cp -a "$ROOT/scripts/pgm" "$TREE/scripts/pgm"
chmod 0755 "$TREE/scripts/install.sh" "$TREE/scripts/pgm"
[[ -f "$ROOT/README.md" ]] && cp -a "$ROOT/README.md" "$TREE/README.md"

mkdir -p "$OUTPUT"
ARCHIVE="$OUTPUT/$NAME.tar.gz"
step "Writing $ARCHIVE"
tar -czf "$ARCHIVE" -C "$STAGING" "$NAME"

( cd "$OUTPUT" && sha256sum "$NAME.tar.gz" > "$NAME.tar.gz.sha256" )

step "Done."
printf '%s\n' "$ARCHIVE"
printf '%s\n' "$ARCHIVE.sha256"
