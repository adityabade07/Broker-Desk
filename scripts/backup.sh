#!/usr/bin/env bash
# Logical backup of the whole database. Usage: DATABASE_URL=... [BACKUP_DIR=./backups] [BACKUP_KEEP_DAYS=30] scripts/backup.sh
# Copy the result OFF the server too (another provider or bucket): a backup on the same machine is not a backup.
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL}"
DIR="${BACKUP_DIR:-./backups}"; KEEP="${BACKUP_KEEP_DAYS:-30}"
umask 077; mkdir -p "$DIR"
FILE="$DIR/broker-$(date -u +%Y%m%dT%H%M%SZ).dump"
pg_dump --format=custom --no-owner --no-privileges --file "$FILE" "$DATABASE_URL"
pg_restore --list "$FILE" > /dev/null          # proves the archive is readable
find "$DIR" -name 'broker-*.dump' -mtime +"$KEEP" -delete
echo "$FILE"
