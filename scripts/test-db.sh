#!/usr/bin/env bash
# Local throwaway PostgreSQL cluster for DB tests (no Docker needed).
# Usage: scripts/test-db.sh start|stop|url
# CI uses a postgres service container instead and sets TEST_DATABASE_ADMIN_URL.
set -euo pipefail

PG_BIN="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
DIR="${TEST_PG_DIR:-${TMPDIR:-/tmp}/alwasl-test-pg}"
PORT="${TEST_PG_PORT:-54329}"
RUN_AS=()
if [ "$(id -u)" = "0" ]; then
  id postgres >/dev/null 2>&1 || useradd -m postgres
  RUN_AS=(su postgres -c)
fi

run() {
  if [ ${#RUN_AS[@]} -gt 0 ]; then "${RUN_AS[@]}" "$*"; else bash -c "$*"; fi
}

case "${1:-}" in
  start)
    if [ ! -d "$DIR/data" ]; then
      mkdir -p "$DIR"; chmod 755 "$DIR"
      [ ${#RUN_AS[@]} -gt 0 ] && chown postgres "$DIR"
      run "$PG_BIN/initdb -D $DIR/data -U postgres -A trust >/dev/null"
    fi
    if run "$PG_BIN/pg_ctl -D $DIR/data status >/dev/null 2>&1"; then
      echo "postgres://postgres@localhost:$PORT/postgres"; exit 0
    fi
    run "$PG_BIN/pg_ctl -D $DIR/data -o '-p $PORT -k $DIR -c max_connections=200 -c listen_addresses=localhost' -l $DIR/log -w start >/dev/null"
    echo "postgres://postgres@localhost:$PORT/postgres"
    ;;
  stop)
    run "$PG_BIN/pg_ctl -D $DIR/data -m fast stop >/dev/null" || true
    ;;
  url)
    echo "postgres://postgres@localhost:$PORT/postgres"
    ;;
  *)
    echo "usage: $0 start|stop|url" >&2; exit 2;;
esac
