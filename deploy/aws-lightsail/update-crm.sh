#!/usr/bin/env bash
# =============================================================================
# GymSales CRM - install the latest version from GitHub on the server.
#
# setup-server.sh installs this as a command. On the server run:
#   sudo gymcrm-update
#
# It only fast-forwards to what is on GitHub "main". If someone edited
# tracked files directly on the server, it stops and changes nothing.
# Runtime data (config.php, uploads, logs, sessions, database) is never touched.
# =============================================================================
set -Eeuo pipefail

APP_DIR="${APP_DIR:-/var/www/crm}"
DEPLOY_USER="${DEPLOY_USER:-ubuntu}"
BRANCH="${BRANCH:-main}"

if [[ $EUID -ne 0 ]]; then
  echo "Please run with sudo:  sudo gymcrm-update" >&2
  exit 1
fi

git_as_deploy() { sudo -u "$DEPLOY_USER" -H git -C "$APP_DIR" "$@"; }

echo "Server version : $(git_as_deploy log -1 --format='%h  %s  (%cr)')"

if [[ -n "$(git_as_deploy status --porcelain --untracked-files=no)" ]]; then
  echo
  echo "These CRM files were changed directly on the server:"
  git_as_deploy status --short --untracked-files=no
  echo
  echo "Nothing was updated. Make changes on your computer and push them to GitHub instead."
  echo "Ask before discarding the server-side changes."
  exit 1
fi

git_as_deploy fetch --quiet origin "$BRANCH"
LOCAL="$(git_as_deploy rev-parse HEAD)"
REMOTE="$(git_as_deploy rev-parse "origin/$BRANCH")"
if [[ "$LOCAL" == "$REMOTE" ]]; then
  echo "Already up to date with GitHub."
  exit 0
fi

echo
echo "Installing these changes:"
git_as_deploy log --oneline "HEAD..origin/$BRANCH"
git_as_deploy merge --ff-only "origin/$BRANCH"

# Keep permissions right for files that arrived with the update.
chgrp -R www-data "$APP_DIR"
chmod -R g+rX,o-rwx "$APP_DIR"
for d in crm_app/config crm_app/storage public_html/uploads; do
  chmod -R g+rwX "$APP_DIR/$d"
done

apache2ctl configtest
systemctl reload apache2

echo
echo "Updated to     : $(git_as_deploy log -1 --format='%h  %s')"
echo "If this release changes the database, follow its release notes before using the CRM."
