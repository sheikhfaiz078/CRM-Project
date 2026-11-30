#!/usr/bin/env bash
# One-time setup of the Avon Fitness CRM on a fresh Ubuntu 22.04/24.04 server (Hostinger VPS).
# Safe to run again: existing secrets, certificates and data are kept.
#
#   curl -fsSL https://raw.githubusercontent.com/sheikhfaiz078/CRM-Project/release/avon-crm/deploy/vps/setup-server.sh \
#     | sudo COGNITO_USER_POOL_ID=... COGNITO_CLIENT_ID=... COGNITO_DOMAIN=https://... bash -s crm.example.com
#
# Optional, to create the first organisation and its administrator (who then signs in with Cognito
# using the same e-mail address; no password is created here):
#   ORG_NAME="Avon Fitness Maharashtra" ORG_SLUG=avon-fitness ADMIN_EMAIL=owner@example.com ADMIN_NAME="Owner Name"
set -euo pipefail

DOMAIN="${1:-${CRM_DOMAIN:-}}"
REPO="${REPO:-https://github.com/sheikhfaiz078/CRM-Project.git}"
BRANCH="${BRANCH:-release/avon-crm}"
APP_DIR="${APP_DIR:-/opt/avon-crm}"

say() { printf '\n==> %s\n' "$*"; }
fail() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || fail "run as root (sudo)"
[ -n "$DOMAIN" ] || fail "give the domain: setup-server.sh crm.example.com"

say "Installing system packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q ca-certificates curl git openssl ufw cron unattended-upgrades
dpkg-reconfigure -f noninteractive unattended-upgrades || true

# A little swap keeps the web app build from running out of memory on small servers.
if ! swapon --show | grep -q .; then
  say "Adding 2 GB swap"
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

if ! command -v docker >/dev/null 2>&1; then
  say "Installing Docker"
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker

say "Firewall: only SSH, HTTP and HTTPS"
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw allow 443/udp >/dev/null
ufw --force enable >/dev/null

say "Getting the code ($BRANCH)"
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" fetch --quiet origin "$BRANCH"
  git -C "$APP_DIR" checkout --quiet "$BRANCH"
  git -C "$APP_DIR" pull --quiet --ff-only origin "$BRANCH"
else
  git clone --quiet --branch "$BRANCH" "$REPO" "$APP_DIR"
fi
cd "$APP_DIR/deploy/vps"

umask 077
if [ ! -f .env ]; then
  say "Creating settings with new random secrets (.env, readable by root only)"
  [ -n "${COGNITO_USER_POOL_ID:-}" ] && [ -n "${COGNITO_CLIENT_ID:-}" ] && [ -n "${COGNITO_DOMAIN:-}" ] ||
    fail "set COGNITO_USER_POOL_ID, COGNITO_CLIENT_ID and COGNITO_DOMAIN for the first run"
  cat > .env <<EOF
CRM_DOMAIN=$DOMAIN
DB_PASSWORD=$(openssl rand -hex 24)
DATA_ENCRYPTION_KEY=$(openssl rand -base64 32)
COGNITO_REGION=${COGNITO_REGION:-ap-southeast-2}
COGNITO_USER_POOL_ID=$COGNITO_USER_POOL_ID
COGNITO_CLIENT_ID=$COGNITO_CLIENT_ID
COGNITO_DOMAIN=$COGNITO_DOMAIN
EMAIL_FROM_ADDRESS=
EMAIL_FROM_NAME=
EOF
else
  say "Keeping existing settings (.env)"
fi

if [ ! -f secrets/db-tls/server.key ]; then
  say "Creating the database TLS certificates"
  mkdir -p secrets/db-tls
  (
    cd secrets/db-tls
    openssl req -x509 -new -nodes -newkey rsa:3072 -days 3650 -subj "/CN=Avon CRM database CA" \
      -keyout ca.key -out ca.crt 2>/dev/null
    openssl req -new -nodes -newkey rsa:3072 -subj "/CN=postgres" -keyout server.key -out server.csr 2>/dev/null
    printf 'subjectAltName=DNS:postgres\nextendedKeyUsage=serverAuth\n' > server.ext
    openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 3650 \
      -extfile server.ext -out server.crt 2>/dev/null
    rm -f server.csr server.ext ca.srl
    chmod 600 ca.key server.key
    chmod 644 ca.crt server.crt
  )
fi

say "Building and starting the CRM (the first build takes several minutes)"
docker compose up -d --build

say "Waiting for the API"
for _ in $(seq 1 90); do
  if docker compose exec -T api node -e "fetch('http://127.0.0.1:4000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then
    echo "API is healthy"
    break
  fi
  sleep 5
done

if [ -n "${ORG_NAME:-}" ] && [ -n "${ADMIN_EMAIL:-}" ]; then
  say "Creating the organisation $ORG_NAME"
  docker compose exec -T api node dist/cli/create-organization.js \
    --name "$ORG_NAME" --slug "${ORG_SLUG:-avon-fitness}" \
    --admin-email "$ADMIN_EMAIL" --admin-name "${ADMIN_NAME:-Administrator}" ||
    echo "Organisation not created (it may already exist)."
fi

say "Daily database backup at 02:30 (kept 14 days in /var/backups/avon-crm)"
chmod 700 "$APP_DIR/deploy/vps/backup.sh" "$APP_DIR/deploy/vps/update.sh"
cat > /etc/cron.d/avon-crm-backup <<EOF
30 2 * * * root $APP_DIR/deploy/vps/backup.sh >> /var/log/avon-crm-backup.log 2>&1
EOF

say "Done"
echo "Open https://$DOMAIN once its DNS A record points to this server's IP address."
echo "Update later with: sudo $APP_DIR/deploy/vps/update.sh"
