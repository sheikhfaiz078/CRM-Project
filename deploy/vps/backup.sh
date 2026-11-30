#!/usr/bin/env bash
# Daily database backup (custom-format pg_dump), kept for 14 days. Restore one with:
#   docker compose exec -T postgres pg_restore -U crm -d crm --clean --if-exists < /var/backups/avon-crm/<file>.dump
set -euo pipefail
cd "$(dirname "$0")"
TARGET=/var/backups/avon-crm
mkdir -p "$TARGET"
chmod 700 "$TARGET"
FILE="$TARGET/crm-$(date +%Y%m%d-%H%M).dump"
umask 077
docker compose exec -T postgres pg_dump -U crm -d crm -Fc > "$FILE"
find "$TARGET" -name 'crm-*.dump' -mtime +14 -delete
echo "$(date -Is) backup written: $FILE ($(du -h "$FILE" | cut -f1))"
