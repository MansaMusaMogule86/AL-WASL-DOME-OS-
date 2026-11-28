#!/usr/bin/env bash
# Runs the DB test project. Uses TEST_DATABASE_ADMIN_URL if set (CI), otherwise
# starts the local throwaway cluster from scripts/test-db.sh.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -z "${TEST_DATABASE_ADMIN_URL:-}" ]; then
  url="$(scripts/test-db.sh start)"
  export TEST_DATABASE_ADMIN_URL="$url"
fi
exec pnpm exec vitest run --project db "$@"
