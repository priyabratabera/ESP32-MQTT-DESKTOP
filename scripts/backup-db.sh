#!/bin/bash
# Export the esp32_sensor database to an external drive: a pg_dump backup (.dump),
# plain SQL (.sql) and one CSV per table, in a new timestamped folder.
# Keeps the newest $KEEP exports and deletes older ones. Skips quietly if the drive is not plugged in.
#
# Usage: scripts/backup-db.sh            (run nightly by ~/Library/LaunchAgents/com.esp32dashboard.db-backup.plist)
# Env:   BACKUP_DIR (default "/Volumes/Crucial X9/data"), KEEP (default 7)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="${BACKUP_DIR:-/Volumes/Crucial X9/data}"
KEEP="${KEEP:-7}"
PG=/Library/PostgreSQL/18/bin

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }

if [ ! -d "$DEST" ]; then
  log "skipped: $DEST is not available (drive not plugged in?)"
  exit 0
fi

# connection settings come from backend/.env; the password is never written anywhere else
env_val() { grep -E "^$1=" "$ROOT/backend/.env" | tail -1 | cut -d= -f2- | sed -E 's/^["'\'']|["'\'']$//g'; }
export PGHOST="$(env_val DB_HOST)" PGPORT="$(env_val DB_PORT)" PGUSER="$(env_val DB_USER)" \
       PGDATABASE="$(env_val DB_NAME)" PGPASSWORD="$(env_val DB_PASSWORD)"

OUT="$DEST/${PGDATABASE}_$(date +%Y-%m-%d_%H%M)"
[ -e "$OUT" ] && OUT="${OUT}$(date +%S)"   # two runs in one minute must not nest
TMP="$OUT.partial"
rm -rf "$TMP"
mkdir -p "$TMP/csv"
trap 'rm -rf "$TMP"; log "FAILED: export removed"' ERR

"$PG/pg_dump" -Fc -f "$TMP/$PGDATABASE.dump"
"$PG/pg_dump" --no-owner -f "$TMP/$PGDATABASE.sql"
for t in $("$PG/psql" -Atc "select tablename from pg_tables where schemaname='public' order by 1"); do
  "$PG/psql" -qc "\\copy (select * from \"$t\") to '$TMP/csv/$t.csv' csv header"
done
"$PG/pg_restore" -l "$TMP/$PGDATABASE.dump" >/dev/null   # the backup must read back
mv "$TMP" "$OUT"
trap - ERR

rows=$(($(wc -l <"$OUT/csv/sensor_readings.csv") - 1))
log "saved $OUT ($(du -sh "$OUT" | cut -f1), $rows readings)"

# keep the newest $KEEP exports (only folders this script names: <db>_YYYY-MM-DD_HHMM)
ls -1d "$DEST/${PGDATABASE}"_[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]_[0-9][0-9][0-9][0-9] 2>/dev/null \
  | sort -r | tail -n +$((KEEP + 1)) | while IFS= read -r old; do
    rm -rf "$old"
    log "removed old export $old"
  done
