#!/usr/bin/env bash
# Prove a backup restores: decrypt it, load it into a throwaway Postgres
# container, and check every table's row count against the manifest the
# backup wrote from the same dump stream.
#
#   deploy/restore-test.sh --identity KEYFILE BACKUP.sql.gz.age
#   deploy/restore-test.sh --identity KEYFILE --remote b2:agentpit-backups/prod [--name agentpit-<stamp>]
#   deploy/restore-test.sh --identity KEYFILE --keep BACKUP.sql.gz.age   # leave the container up to poke at
#
# BACKUP's manifest (<name>.manifest.tsv) must sit beside it. With --remote
# the newest backup there (or --name) is fetched with rclone into a private
# temporary directory first, which also proves the off-box copy is usable.
#
# Run it where the age IDENTITY is (an operator machine, not the server: the
# server holds only the public key). The decrypted dump is streamed straight
# into the container and never written to disk. The container has no
# published port and its data lives in memory (tmpfs), so nothing survives
# it but the report.
#
# Passes (exit 0) only when: the file's sha256 matches the manifest, the
# restore runs with ON_ERROR_STOP, and every table in the manifest has
# exactly the counted rows.
set -euo pipefail
umask 077

IDENTITY=""
REMOTE=""
NAME=""
KEEP=0
FILE=""
PG_IMAGE="${RESTORE_PG_IMAGE:-postgres:16.14}"  # the version production runs

usage() { sed -n '2,24p' "$0" >&2; exit 2; }
while [ $# -gt 0 ]; do
  case "$1" in
    --identity) IDENTITY="$2"; shift 2 ;;
    --remote) REMOTE="$2"; shift 2 ;;
    --name) NAME="$2"; shift 2 ;;
    --keep) KEEP=1; shift ;;
    -h|--help) usage ;;
    *) FILE="$1"; shift ;;
  esac
done

log() { printf 'restore-test: %s\n' "$*" >&2; }
die() { log "FAILED: $*"; exit 1; }

[ -n "$IDENTITY" ] && [ -f "$IDENTITY" ] || die "--identity KEYFILE is required (the age identity, AGE-SECRET-KEY-...)"
for bin in docker age gzip; do command -v "$bin" >/dev/null || die "$bin is not installed"; done
if command -v sha256sum >/dev/null; then SHA=(sha256sum); else SHA=(shasum -a 256); fi

WORK="$(mktemp -d)"
CONTAINER="agentpit-restore-test-$$"
cleanup() {
  if [ "$KEEP" = 1 ]; then
    log "kept container $CONTAINER (docker rm -f $CONTAINER when done)"
  else
    docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  fi
  rm -rf "$WORK"
}
trap cleanup EXIT

if [ -n "$REMOTE" ]; then
  command -v rclone >/dev/null || die "rclone is not installed"
  if [ -z "$NAME" ]; then
    NAME="$(rclone lsf --include 'agentpit-*.manifest.tsv' "$REMOTE" | sort | tail -1)"
    NAME="${NAME%.manifest.tsv}"
    [ -n "$NAME" ] || die "no backup found at $REMOTE"
  fi
  log "fetching $NAME from $REMOTE"
  rclone copy --include "$NAME.*" "$REMOTE" "$WORK"
  FILE="$WORK/$NAME.sql.gz.age"
fi
[ -n "$FILE" ] && [ -f "$FILE" ] || die "no backup file given (BACKUP.sql.gz.age or --remote)"
MANIFEST="${FILE%.sql.gz.age}.manifest.tsv"
[ -f "$MANIFEST" ] || die "manifest $MANIFEST not found beside the backup"

want_sum="$(awk -F'\t' '$1 == "# sha256" {print $2}' "$MANIFEST")"
have_sum="$("${SHA[@]}" "$FILE" | cut -d' ' -f1)"
[ "$want_sum" = "$have_sum" ] || die "sha256 mismatch: manifest $want_sum, file $have_sum"
log "checksum ok ($have_sum)"

log "starting throwaway $PG_IMAGE"
docker run -d --name "$CONTAINER" --tmpfs /var/lib/postgresql/data:rw \
  -e POSTGRES_USER=restore -e POSTGRES_PASSWORD="$(head -c 18 /dev/urandom | base64 | tr -dc A-Za-z0-9)" \
  -e POSTGRES_DB=restore "$PG_IMAGE" >/dev/null
for _ in $(seq 1 60); do
  # pg_isready over TCP: the image's init phase answers on the socket only,
  # and a restore started then is cut off when init restarts the server.
  docker exec "$CONTAINER" pg_isready -h 127.0.0.1 -U restore -d restore >/dev/null 2>&1 && break
  sleep 1
done
docker exec "$CONTAINER" pg_isready -h 127.0.0.1 -U restore -d restore >/dev/null || die "postgres did not start"

log "restoring"
started=$(date +%s)
age -d -i "$IDENTITY" "$FILE" | gzip -dc \
  | docker exec -i "$CONTAINER" psql -q -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U restore -d restore >/dev/null \
  || die "the restore failed"
log "restored in $(( $(date +%s) - started ))s"

fail=0
tables=0
while IFS=$'\t' read -r table want; do
  case "$table" in ''|'#'*) continue ;; esac
  tables=$((tables + 1))
  have="$(docker exec "$CONTAINER" psql -X -tA -h 127.0.0.1 -U restore -d restore \
          -c "SELECT count(*) FROM $table")" || { log "cannot count $table"; fail=1; continue; }
  if [ "$have" != "$want" ]; then
    log "MISMATCH $table: manifest $want, restored $have"
    fail=1
  fi
done < "$MANIFEST"
[ "$tables" -gt 0 ] || die "the manifest lists no tables"
[ "$fail" = 0 ] || die "row counts differ"

log "PASS: $(basename "$FILE"): $tables tables, every row count matches"
docker exec "$CONTAINER" psql -X -h 127.0.0.1 -U restore -d restore -c \
  "SELECT relname AS table, n_live_tup AS rows FROM pg_stat_user_tables ORDER BY n_live_tup DESC LIMIT 10" >&2 || true
