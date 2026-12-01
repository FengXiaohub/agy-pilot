#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
TARGET_DIR="${HOME}/.gemini/config/plugins/agy-pilot"

mkdir -p "${HOME}/.gemini/config/plugins"
rm -rf "${TARGET_DIR}.tmp"
mkdir -p "${TARGET_DIR}.tmp"

# Copy runtime plugin files without repo-only / OS / workspace artifacts
rsync -a \
  --exclude='.git' \
  --exclude='.gitignore' \
  --exclude='.DS_Store' \
  --exclude='dist' \
  --exclude='AGENTS.md' \
  --exclude='HANDOFF.md' \
  --exclude='assets/preview-*.png' \
  "${REPO_DIR}/" "${TARGET_DIR}.tmp/"

rm -rf "${TARGET_DIR}"
mv "${TARGET_DIR}.tmp" "${TARGET_DIR}"

echo "Installed AGY Pilot to ${TARGET_DIR}"

AGY_BIN=""
if command -v agy >/dev/null 2>&1; then
  AGY_BIN="agy"
elif [ -x "${HOME}/.local/bin/agy" ]; then
  AGY_BIN="${HOME}/.local/bin/agy"
fi

if [ -n "${AGY_BIN}" ]; then
  "${AGY_BIN}" plugin validate "${TARGET_DIR}" --strict --json
fi
