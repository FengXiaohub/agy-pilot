#!/usr/bin/env bash
# Automated release & GitHub publishing script for AGY Pilot.
# Usage: ./scripts/release.sh <version> [release_notes]
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "Usage: $0 <version> [release_notes]" >&2
  echo "Example: $0 1.2.3 'Improve chart tooltip and quota refresh'" >&2
  exit 1
fi

RAW_VER="$1"
VERSION="${RAW_VER#v}"
TAG="v${VERSION}"
NOTES="${2:-Release ${TAG}}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "${REPO_DIR}"

if ! [[ "${VERSION}" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "Error: version must follow semver X.Y.Z (got '${VERSION}')" >&2
  exit 1
fi

echo "==> [1/6] Syncing version ${VERSION} across manifests and UI assets..."
node -e '
  const fs = require("fs");
  const ver = process.argv[1];
  for (const p of ["plugin.json", "sidecars/pilot/package.json"]) {
    const j = JSON.parse(fs.readFileSync(p, "utf8"));
    j.version = ver;
    fs.writeFileSync(p, JSON.stringify(j, null, 2) + "\n");
  }
  let html = fs.readFileSync("sidecars/pilot/index.html", "utf8");
  html = html.replace(/(\/(?:styles\.css|app\.js)\?v=)[0-9.]+/g, `$1${ver}`);
  fs.writeFileSync("sidecars/pilot/index.html", html);
' "${VERSION}"

echo "==> [2/6] Checking JS/ESM syntax..."
node --check scripts/install.mjs
for f in sidecars/pilot/*.mjs sidecars/pilot/*.js; do
  node --check "$f"
done

echo "==> [3/6] Running privacy & tracked-file guard..."
if git ls-files --cached --others --exclude-standard | grep -E '^(AGENTS\.md|HANDOFF\.md)$'; then
  echo "Error: workspace-private AGENTS.md or HANDOFF.md must remain gitignored!" >&2
  exit 1
fi
if grep -rnE '/Users/[a-zA-Z0-9._-]+/' plugin.json README.md scripts/ sidecars/ skills/ 2>/dev/null; then
  echo "Error: found hardcoded macOS home path in public files!" >&2
  exit 1
fi

echo "==> [4/6] Installing locally & running strict plugin validation..."
./scripts/install.sh

echo "==> [5/6] Building clean release archive dist/agy-pilot-${TAG}.zip..."
mkdir -p dist
STAGE_DIR="$(mktemp -d)"
trap 'rm -rf "${STAGE_DIR}"' EXIT
mkdir -p "${STAGE_DIR}/agy-pilot"
rsync -a \
  --exclude='.git' \
  --exclude='.DS_Store' \
  --exclude='dist' \
  --exclude='AGENTS.md' \
  --exclude='HANDOFF.md' \
  --exclude='assets/preview-*.png' \
  "${REPO_DIR}/" "${STAGE_DIR}/agy-pilot/"

ZIP_PATH="${REPO_DIR}/dist/agy-pilot-${TAG}.zip"
rm -f "${ZIP_PATH}"
(cd "${STAGE_DIR}" && zip -qr "${ZIP_PATH}" agy-pilot)

if command -v agy >/dev/null 2>&1; then
  agy plugin validate "${STAGE_DIR}/agy-pilot" --strict >/dev/null
fi

echo "==> [6/6] Committing, tagging ${TAG}, pushing, and publishing GitHub Release..."
git add -A
if ! git diff --cached --quiet; then
  git commit -m "chore(release): ${TAG}"
fi

git tag -f "${TAG}"
git push origin main --tags

if gh release view "${TAG}" >/dev/null 2>&1; then
  gh release upload "${TAG}" "${ZIP_PATH}" --clobber
  gh release edit "${TAG}" --notes "${NOTES}"
else
  gh release create "${TAG}" "${ZIP_PATH}" --title "AGY Pilot ${TAG}" --notes "${NOTES}"
fi

echo "✓ Released AGY Pilot ${TAG} successfully!"
