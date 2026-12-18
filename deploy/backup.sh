#!/usr/bin/env bash
# Encrypted, rotated, off-box backup of the AgentPit database.
#
#   agentpit-backup                  # one backup now (what cron runs)
#   agentpit-backup --check          # verify the tools and settings, write nothing
#
# Cron runs an INSTALLED copy (/usr/local/sbin/agentpit-backup), not this
# file in the checkout: rolling the checkout back must never roll the backup
# back to an older version. Reinstall after changing this file; setup and
# upgrade steps are in deploy/README.md.
#
# What a run does:
#   1. pg_dump inside the running Postgres container, streamed through
#      gzip and age: no plaintext byte of the dump ever touches a disk. The
#      dump holds every custodial wallet key and API key in the clear, so
#      that is the point, not a nicety.
#   2. A manifest beside it: rows per table counted from the dump stream
#      itself (so the counts are the dump's own snapshot, not a second read
#      of a live database), plus the encrypted file's sha256. The manifest
#      holds table names and counts only, nothing secret.
#   3. deployments/local.json, encrypted too: the address book tying the
#      database to its contracts. The chain itself cannot be backed up -- a
#      restored dump is behind it by whatever settled after the backup.
#   4. rclone copies the set to BACKUP_RCLONE_REMOTE, then local and remote
#      copies older than their retention are deleted.
#   5. On success, the finish time is written for the monitor (below) and
#      BACKUP_HEARTBEAT_URL (if set) is pinged, so someone notices when
#      backups STOP -- the failure nobody sees otherwise.
#
# Only the age RECIPIENT (public key) lives on the box. The identity that
# decrypts is kept off it; deploy/restore-test.sh takes it as an argument.
#
# Settings (environment, or the file BACKUP_ENV_FILE, default
# /etc/agentpit/backup.env):
#   BACKUP_AGE_RECIPIENTS   required. age public key(s), space separated
#                           (age1...). Two is better than one: a second,
#                           offline-held key survives losing the first.
#   BACKUP_RCLONE_REMOTE    required unless BACKUP_LOCAL_ONLY=1. rclone
#                           destination, e.g. `b2:agentpit-backups/prod`.
#   BACKUP_DIR              local staging and short-term copies
#                           (default /var/backups/agentpit)
#   BACKUP_KEEP_LOCAL_DAYS  default 3
#   BACKUP_KEEP_REMOTE_DAYS default 30; 0 leaves remote pruning to the
#                           bucket's own lifecycle rules (recommended with a
#                           write-only key, see deploy/README.md)
#   BACKUP_PG_CONTAINER     default agentpit-db
#   BACKUP_PG_USER / BACKUP_PG_DB   default agentpit / agentpit
#   BACKUP_DEPLOYMENT_JSON  required for the installed copy: the clone's
#                           deployments/local.json (run from a checkout it
#                           defaults to <repo>/deployments/local.json)
#   BACKUP_HEARTBEAT_URL    optional, fetched with GET after success
#   BACKUP_METRICS_DIR      default /var/lib/agentpit-backup, the directory
#                           Alloy reads (deploy/alloy/config.alloy). After
#                           each run that reached the remote, backup.prom
#                           there holds its finish time; the monitor pages
#                           when it grows old (BackupStale).
#   BACKUP_LOCAL_ONLY=1     skip the upload (tests, first setup)
#
# Exit status is non-zero on any failure, and nothing half-written is left
# looking like a finished backup: files are written under a .partial name and
# renamed last.
set -euo pipefail
umask 077

REPO="$(cd "$(dirname "$0")/.." && pwd)"  # meaningful only when run from a checkout
ENV_FILE="${BACKUP_ENV_FILE:-/etc/agentpit/backup.env}"
if [ -f "$ENV_FILE" ]; then
  # shellcheck disable=SC1090
  set -a; . "$ENV_FILE"; set +a
fi

BACKUP_DIR="${BACKUP_DIR:-/var/backups/agentpit}"
KEEP_LOCAL="${BACKUP_KEEP_LOCAL_DAYS:-3}"
KEEP_REMOTE="${BACKUP_KEEP_REMOTE_DAYS:-30}"
PG_CONTAINER="${BACKUP_PG_CONTAINER:-agentpit-db}"
PG_USER="${BACKUP_PG_USER:-agentpit}"
PG_DB="${BACKUP_PG_DB:-agentpit}"
DEPLOYMENT_JSON="${BACKUP_DEPLOYMENT_JSON:-$REPO/deployments/local.json}"
REMOTE="${BACKUP_RCLONE_REMOTE:-}"
METRICS_DIR="${BACKUP_METRICS_DIR:-/var/lib/agentpit-backup}"
LOCAL_ONLY="${BACKUP_LOCAL_ONLY:-0}"

log() { printf '%s backup: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }
die() { log "FAILED: $*"; exit 1; }

check() {
  local missing=()
  for bin in docker age gzip awk sha256sum; do
    command -v "$bin" >/dev/null 2>&1 || missing+=("$bin")
  done
  [ "$LOCAL_ONLY" = 1 ] || command -v rclone >/dev/null 2>&1 || missing+=(rclone)
  [ ${#missing[@]} -eq 0 ] || die "missing tools: ${missing[*]} (apt install age rclone)"
  [ -n "${BACKUP_AGE_RECIPIENTS:-}" ] || die "BACKUP_AGE_RECIPIENTS is not set (age public key, age1...)"
  for r in $BACKUP_AGE_RECIPIENTS; do
    case "$r" in
      AGE-SECRET-KEY-*) die "BACKUP_AGE_RECIPIENTS holds a SECRET key; only public keys (age1...) belong on this box" ;;
      age1*) ;;
      *) die "BACKUP_AGE_RECIPIENTS: '$r' is not an age public key" ;;
    esac
  done
  [ "$LOCAL_ONLY" = 1 ] || [ -n "$REMOTE" ] || die "BACKUP_RCLONE_REMOTE is not set (or set BACKUP_LOCAL_ONLY=1)"
  docker inspect -f '{{.State.Running}}' "$PG_CONTAINER" 2>/dev/null | grep -qx true \
    || die "container $PG_CONTAINER is not running"
  [ -f "$DEPLOYMENT_JSON" ] || die "$DEPLOYMENT_JSON not found (set BACKUP_DEPLOYMENT_JSON in $ENV_FILE)"
}

recipients() {
  local args=()
  for r in $BACKUP_AGE_RECIPIENTS; do args+=(-r "$r"); done
  printf '%s\n' "${args[@]}"
}

check
if [ "${1:-}" = "--check" ]; then
  log "settings and tools look right"
  exit 0
fi

mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
NAME="agentpit-$STAMP"
DUMP="$BACKUP_DIR/$NAME.sql.gz.age"
MANIFEST="$BACKUP_DIR/$NAME.manifest.tsv"
DEPLOY="$BACKUP_DIR/$NAME.deployment.json.age"
COUNTS="$BACKUP_DIR/.$NAME.counts.partial"
cleanup() { rm -f "$DUMP.partial" "$MANIFEST.partial" "$DEPLOY.partial" "$COUNTS"; }
trap cleanup EXIT

mapfile -t AGE_ARGS < <(recipients)

log "dumping $PG_DB from $PG_CONTAINER"
# --no-owner/--no-privileges: a restore must not depend on roles existing.
# The awk stage passes every line through untouched and counts the data
# rows of each COPY block (text format escapes newlines, so one row is one
# line), writing the counts once the stream ends.
docker exec "$PG_CONTAINER" pg_dump -U "$PG_USER" -d "$PG_DB" \
    --no-owner --no-privileges --quote-all-identifiers \
  | awk -v out="$COUNTS" '
      in_copy && $0 == "\\." { in_copy = 0 }
      in_copy { n[table]++ }
      !in_copy && /^COPY / { table = $2; in_copy = 1; n[table] += 0 }
      { print }
      END { for (t in n) printf "%s\t%d\n", t, n[t] > out }' \
  | gzip -6 \
  | age "${AGE_ARGS[@]}" > "$DUMP.partial"

[ -s "$DUMP.partial" ] || die "the encrypted dump is empty"
[ -s "$COUNTS" ] || die "no tables were counted: the dump is not a database dump"

SUM="$(sha256sum "$DUMP.partial" | cut -d' ' -f1)"
{
  printf '# agentpit backup %s\n' "$STAMP"
  printf '# file\t%s\n# sha256\t%s\n# bytes\t%s\n' \
    "$(basename "$DUMP")" "$SUM" "$(wc -c < "$DUMP.partial" | tr -d ' ')"
  sort "$COUNTS"
} > "$MANIFEST.partial"

age "${AGE_ARGS[@]}" < "$DEPLOYMENT_JSON" > "$DEPLOY.partial"

mv "$DUMP.partial" "$DUMP"
mv "$DEPLOY.partial" "$DEPLOY"
mv "$MANIFEST.partial" "$MANIFEST"
log "written $(basename "$DUMP") ($(du -h "$DUMP" | cut -f1)), $(grep -vc '^#' "$MANIFEST") tables"

if [ "$LOCAL_ONLY" != 1 ]; then
  log "uploading to $REMOTE"
  # --immutable: an existing remote file is never overwritten; names carry
  # a timestamp, so a clash means something is wrong.
  rclone copy --immutable --retries 5 --low-level-retries 10 \
    --include "$NAME.*" "$BACKUP_DIR" "$REMOTE"
  # Check what arrived, by size and hash where the remote supports it.
  rclone check --one-way --include "$NAME.*" "$BACKUP_DIR" "$REMOTE" \
    || die "the uploaded copy does not match the local one"
  if [ "$KEEP_REMOTE" -gt 0 ]; then
    rclone delete --min-age "${KEEP_REMOTE}d" --include "agentpit-*" "$REMOTE" \
      || log "WARNING: pruning the remote failed (a write-only key cannot delete; use bucket lifecycle rules)"
  fi
fi

# Local copies are for fast restores of yesterday's mistake; the remote is
# the backup. Keep a few days, never the newest.
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'agentpit-*' -mtime +"$KEEP_LOCAL" \
  ! -name "$NAME.*" -print -delete | sed 's/^/pruned local: /' >&2 || true

# Only a copy that reached the remote counts. Renamed into place, so a
# scrape never reads half a file (Alloy reads *.prom only).
if [ "$LOCAL_ONLY" != 1 ]; then
  { mkdir -p "$METRICS_DIR" \
    && printf '%s\n' \
      '# HELP agentpit_backup_last_success_timestamp_seconds When the last backup reached off-box storage.' \
      '# TYPE agentpit_backup_last_success_timestamp_seconds gauge' \
      "agentpit_backup_last_success_timestamp_seconds $(date +%s)" > "$METRICS_DIR/.backup.prom.partial" \
    && mv -f "$METRICS_DIR/.backup.prom.partial" "$METRICS_DIR/backup.prom"; } \
    || log "WARNING: could not write $METRICS_DIR/backup.prom; BackupStale will page"
fi

if [ -n "${BACKUP_HEARTBEAT_URL:-}" ]; then
  if command -v curl >/dev/null 2>&1; then
    curl -fsS -m 10 --retry 3 "$BACKUP_HEARTBEAT_URL" >/dev/null || log "WARNING: heartbeat ping failed"
  else
    log "WARNING: BACKUP_HEARTBEAT_URL is set but curl is missing"
  fi
fi
log "done: $NAME"
