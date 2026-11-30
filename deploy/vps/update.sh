#!/usr/bin/env bash
# Updates the CRM to the latest commit of its branch: back up, pull, rebuild, migrate, restart.
#   sudo /opt/avon-crm/deploy/vps/update.sh
set -euo pipefail
cd "$(dirname "$0")"
APP_DIR="$(cd ../.. && pwd)"
BRANCH="$(git -C "$APP_DIR" rev-parse --abbrev-ref HEAD)"

echo "==> Backing up the database first"
./backup.sh

echo "==> Pulling $BRANCH"
git -C "$APP_DIR" pull --ff-only origin "$BRANCH"

echo "==> Rebuilding and restarting (migrations run before the API starts)"
docker compose up -d --build
docker image prune -f >/dev/null

docker compose ps
