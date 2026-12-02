#!/usr/bin/env bash
# Proves a backup can really be restored: restores it into a scratch database, checks key tables and rules, then drops the scratch database.
# Usage: DATABASE_URL=... [COMPARE_LIVE=1] scripts/restore-check.sh backups/broker-XXXX.dump
# The DB user needs CREATEDB. COMPARE_LIVE=1 also compares row counts with the live database (only meaningful right after a backup).
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL}"; FILE="${1:?Usage: restore-check.sh <backup.dump>}"
BASE=$(echo "$DATABASE_URL" | sed -E 's#/[^/?]+(\?.*)?$##'); QS=$(echo "$DATABASE_URL" | sed -nE 's#^[^?]*(\?.*)$#\1#p')
TMP="restore_check_$(date +%s)"; SCRATCH="$BASE/$TMP$QS"
psql "$DATABASE_URL" -qc "CREATE DATABASE $TMP"
trap 'psql "$DATABASE_URL" -qc "DROP DATABASE IF EXISTS $TMP" >/dev/null' EXIT
pg_restore --no-owner --dbname "$SCRATCH" "$FILE"
for t in users areas sub_areas societies buildings wings properties owners property_owners tenants tenancies property_listings follow_ups notifications activity_logs; do
  n=$(psql "$SCRATCH" -Atc "SELECT count(*) FROM $t"); line="ok    $t: $n rows"
  if [ "${COMPARE_LIVE:-0}" = "1" ]; then l=$(psql "$DATABASE_URL" -Atc "SELECT count(*) FROM $t"); [ "$l" = "$n" ] || { echo "MISMATCH $t: live=$l restored=$n"; exit 1; }; fi
  echo "$line"
done
for i in property_unique_flat tenancy_one_open_per_property listing_one_open_per_type one_primary_owner; do
  psql "$SCRATCH" -Atc "SELECT 1 FROM pg_indexes WHERE indexname = '$i'" | grep -q 1 || { echo "MISSING rule: $i"; exit 1; }
done
psql "$SCRATCH" -Atc "SELECT 1 FROM pg_trigger WHERE tgname = 'activity_logs_append_only'" | grep -q 1 || { echo "MISSING audit-log trigger"; exit 1; }
echo "Restore check passed: data and integrity rules are all present in $FILE"
