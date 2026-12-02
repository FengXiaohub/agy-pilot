#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js (>= 22.5.0) is required to install AGY Pilot." >&2
  exit 1
fi

exec node "${SCRIPT_DIR}/install.mjs" "$@"
