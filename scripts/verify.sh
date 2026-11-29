#!/usr/bin/env bash
# =============================================================================
# AL WASL DOME OS — local verification gate (D-032).
# Replaces paid hosted CI: runs every check of .github/workflows/ci.yml on any
# machine with Node 22, pnpm, Docker and PostgreSQL client tools — free.
#
#   pnpm verify            full gate (static, unit, build, DB on plain PG,
#                          DB on real Supabase direct + via Supavisor pooler,
#                          demo seed, E2E incl. MFA journey, gitleaks)
#   pnpm verify --quick    static + unit + build + bundle scan + DB on plain PG
#
# Writes docs/verification/LAST_RUN.md (commit, timestamp, per-step result).
# Exit code is non-zero if any step fails. Never touches remote systems:
# Supabase runs locally in Docker; no deploys, no production credentials.
# =============================================================================
set -uo pipefail
cd "$(dirname "$0")/.."

QUICK=0
[ "${1:-}" = "--quick" ] && QUICK=1
SB="npx -y supabase@2.122.1"
export SUPABASE_INTERNAL_IMAGE_REGISTRY="${SUPABASE_INTERNAL_IMAGE_REGISTRY:-docker.io}"
REPORT=docs/verification/LAST_RUN.md
LOGDIR="${TMPDIR:-/tmp}/alwasl-verify"
mkdir -p "$LOGDIR" docs/verification
results=()
failed=0

step() {
  local name="$1"; shift
  local log="$LOGDIR/$(echo "$name" | tr ' /' '__').log"
  local start=$SECONDS
  printf '▶ %-48s' "$name"
  if "$@" >"$log" 2>&1; then
    local summary
    summary=$(grep -hE 'Tests +[0-9]+ passed|[0-9]+ passed \(|i18n OK|bundle secrets OK|No known vulnerabilities|no leaks found|Compiled successfully|DEMO organization' "$log" | tail -1 | sed -E 's/\x1b\[[0-9;]*m//g; s/^ +//')
    printf '✔ %4ss  %s\n' "$((SECONDS - start))" "$summary"
    results+=("| $name | ✔ pass | $((SECONDS - start)) s | ${summary//|/\\|} |")
  else
    printf '✘ %4ss  (log: %s)\n' "$((SECONDS - start))" "$log"
    tail -25 "$log" | sed 's/^/    /'
    results+=("| $name | ✘ **FAIL** | $((SECONDS - start)) s | see local log |")
    failed=1
  fi
}

# ---------------------------------------------------------------- static/unit
step "install (frozen lockfile)" pnpm install --frozen-lockfile
step "lint" pnpm -s lint
step "typecheck" pnpm -s typecheck
step "i18n parity" pnpm -s i18n:check
step "unit tests" pnpm -s test

build_placeholder() {
  rm -rf .next
  NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 \
  NEXT_PUBLIC_SUPABASE_ANON_KEY=verify-placeholder-anon-key-not-a-secret \
    pnpm -s build
}
step "build (placeholder env)" build_placeholder
step "bundle secret scan (canary)" env DATABASE_URL=postgres://app_server:verify-canary-password-1234@db.invalid:5432/postgres pnpm -s check:bundle-secrets
step "dependency audit (prod, high+)" pnpm audit --prod --audit-level high
step "DB tests — plain PostgreSQL + shim" pnpm -s test:db

docker_ready() {
  docker info >/dev/null 2>&1 && return 0
  # Headless sandboxes (no Docker Desktop): start the daemon if we can.
  if [ "$(id -u)" = "0" ] && command -v dockerd >/dev/null 2>&1; then
    (dockerd >"$LOGDIR/dockerd.log" 2>&1 &)
    for _ in $(seq 1 30); do docker info >/dev/null 2>&1 && return 0; sleep 1; done
  fi
  echo "Docker is not running. Start Docker Desktop (or dockerd) and re-run." >&2
  return 1
}

skip_rest() {
  for name in "$@"; do
    printf '▶ %-48s✘ skipped (prerequisite failed)\n' "$name"
    results+=("| $name | ✘ **NOT RUN** (prerequisite failed) | – | |")
  done
  failed=1
}

if [ "$QUICK" = 0 ]; then
  # ------------------------------------------------------------ real Supabase
  SUPABASE_STEPS=("DB tests — real Supabase, direct" "DB tests — real Supabase via Supavisor pooler"
                  "demo seed (local stack)" "E2E — public + full MFA staff journey" "gitleaks (full history)")
  step "Docker available" docker_ready
  start_supabase() {
    # Containers resuming after a Docker restart briefly report "not ready: starting"; retry before failing.
    local attempt
    for attempt in 1 2 3 4 5 6; do
      $SB start -x studio,imgproxy,vector,logflare,edge-runtime,realtime,storage-api,postgres-meta \
        && $SB migration up --local && return 0 # a stack that was already running does not pick up new migrations
      echo "supabase start attempt $attempt failed; retrying in 10 s"
      sleep 10
    done
    return 1
  }
  step "start local Supabase (incl. pooler)" start_supabase
  eval "$($SB status -o env 2>/dev/null | grep -E '^(API_URL|ANON_KEY|SERVICE_ROLE_KEY|DB_URL)=')"
  if [ -z "${DB_URL:-}" ] || [ -z "${API_URL:-}" ]; then
    skip_rest "${SUPABASE_STEPS[@]}"
  else
  APP_PW="$(openssl rand -hex 24)"
  POOLER="supabase_pooler_al-wasl-dome-os"

  step "DB tests — real Supabase, direct" env TEST_DB_MODE=supabase TEST_DATABASE_ADMIN_URL="$DB_URL" pnpm -s test:db

  pooled_db_tests() {
    # Supavisor caches the password verifier: set it, then restart the pooler.
    psql "$DB_URL" -qv ON_ERROR_STOP=1 -c "alter role app_server login password '$APP_PW'" || return 1
    docker restart "$POOLER" >/dev/null || return 1
    until docker inspect -f '{{.State.Health.Status}}' "$POOLER" | grep -q healthy; do sleep 2; done
    local addr
    addr=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$POOLER")
    TEST_DB_MODE=supabase TEST_DATABASE_ADMIN_URL="$DB_URL" TEST_APP_PASSWORD="$APP_PW" \
      TEST_EXPECT_CLIENT_ADDR="$addr" \
      TEST_APP_DATABASE_URL='postgres://app_server.pooler-dev:{password}@127.0.0.1:54329/postgres' \
      pnpm -s test:db
  }
  step "DB tests — real Supabase via Supavisor pooler" pooled_db_tests

  step "demo seed (local stack)" env SUPABASE_URL="$API_URL" SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" ADMIN_DATABASE_URL="$DB_URL" pnpm -s seed:demo

  e2e() {
    psql "$DB_URL" -qv ON_ERROR_STOP=1 -c "alter role app_server login password '$APP_PW'" || return 1
    export NEXT_PUBLIC_SUPABASE_URL="$API_URL" NEXT_PUBLIC_SUPABASE_ANON_KEY="$ANON_KEY" \
      DATABASE_URL="postgres://app_server:$APP_PW@127.0.0.1:54322/postgres" \
      SUPABASE_URL="$API_URL" SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" ADMIN_DATABASE_URL="$DB_URL" \
      E2E_SUPABASE=1
    [ -x /opt/pw-browsers/chromium ] && export PW_CHROMIUM_PATH=/opt/pw-browsers/chromium
    rm -rf .next && pnpm -s build && pnpm -s test:e2e
  }
  step "E2E — public + full MFA staff journey" e2e

  step "gitleaks (full history)" docker run --rm -v "$PWD:/repo" zricethezav/gitleaks:v8.21.2 detect --source /repo --no-banner --redact
  step "stop local Supabase" $SB stop --no-backup
  fi
fi

# -------------------------------------------------------------------- report
# Determine cleanliness BEFORE writing the report (the report file itself is excluded).
DIRTY=""
if [ -n "$(git status --porcelain -- . ':(exclude)docs/verification/LAST_RUN.md')" ]; then DIRTY=" + uncommitted changes"; fi
{
  echo "# Verification run"
  echo
  echo "Generated by \`scripts/verify.sh\`$([ "$QUICK" = 1 ] && echo ' --quick') — local gate replacing hosted CI (D-032)."
  echo
  echo "| Field | Value |"
  echo "|---|---|"
  echo "| Commit | \`$(git rev-parse --short HEAD)\`$DIRTY |"
  echo "| Date (UTC) | $(date -u '+%Y-%m-%d %H:%M') |"
  echo "| Node / pnpm | $(node -v) / $(pnpm -v) |"
  echo "| Overall | $([ "$failed" = 0 ] && echo '**PASS**' || echo '**FAIL**') |"
  echo
  echo "| Step | Result | Time | Summary |"
  echo "|---|---|---|---|"
  printf '%s\n' "${results[@]}"
} > "$REPORT"

echo
echo "Report: $REPORT — overall $([ "$failed" = 0 ] && echo PASS || echo FAIL)"
exit "$failed"
