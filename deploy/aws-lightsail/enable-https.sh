#!/usr/bin/env bash
# =============================================================================
# GymSales CRM - connect a domain and switch to a free Let's Encrypt certificate.
#
# Before running: in your domain's DNS, create an "A" record for the CRM
# address (e.g. crm.yourdomain.com) pointing to the server's Lightsail static IP.
#
# Usage (on the server):
#   sudo bash /var/www/crm/deploy/aws-lightsail/enable-https.sh crm.yourdomain.com you@yourdomain.com
#
# Running it means you accept the Let's Encrypt Subscriber Agreement
# (https://letsencrypt.org/repository/). The e-mail gets expiry warnings only.
# Certificates renew automatically (certbot systemd timer).
# =============================================================================
set -Eeuo pipefail

DOMAIN="${1:-}"
EMAIL="${2:-}"
APP_DIR="${APP_DIR:-/var/www/crm}"
SITE=/etc/apache2/sites-available/gymcrm.conf
CONFIG="$APP_DIR/crm_app/config/config.php"

if [[ $EUID -ne 0 ]]; then
  echo "Please run with sudo." >&2
  exit 1
fi
if [[ ! "$DOMAIN" =~ ^([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,}$ ]]; then
  echo "Usage: sudo bash $0 crm.yourdomain.com [you@yourdomain.com]" >&2
  exit 1
fi
[[ -f "$SITE" ]] || { echo "$SITE not found. Run setup-server.sh first." >&2; exit 1; }

echo "== 1/4 Check that $DOMAIN points to this server"
SERVER_IP="$(curl -fsS --max-time 5 https://checkip.amazonaws.com)"
DNS_IPS="$(getent ahostsv4 "$DOMAIN" | awk '{print $1}' | sort -u | tr '\n' ' ' || true)"
if ! grep -qwF -- "$SERVER_IP" <<<"$DNS_IPS"; then
  echo "$DOMAIN points to: ${DNS_IPS:-nothing yet}"
  echo "This server is   : $SERVER_IP"
  echo "Create or correct the DNS A record, wait a few minutes, then run this again."
  exit 1
fi
echo "OK: $DOMAIN -> $SERVER_IP"

echo "== 2/4 Set the site name"
cp -p "$SITE" "/root/gymcrm.conf.bak-$(date +%F-%H%M%S)"
sed -i -E "s|^([[:space:]]*)# ServerName is set by enable-https.sh.*$|\1ServerName ${DOMAIN}|" "$SITE"
sed -i -E "s|^([[:space:]]*)ServerName .*$|\1ServerName ${DOMAIN}|" "$SITE"
apache2ctl configtest
systemctl reload apache2

echo "== 3/4 Get the Let's Encrypt certificate"
CERTBOT_ARGS=(--apache -d "$DOMAIN" --non-interactive --agree-tos --redirect --keep-until-expiring)
if [[ -n "$EMAIL" ]]; then
  CERTBOT_ARGS+=(-m "$EMAIL")
else
  CERTBOT_ARGS+=(--register-unsafely-without-email)
fi
certbot "${CERTBOT_ARGS[@]}"

echo "== 4/4 Point the CRM at https://$DOMAIN"
if [[ -f "$CONFIG" ]]; then
  cp -p "$CONFIG" "/root/config.php.bak-$(date +%F-%H%M%S)"
  sed -i -E "s#('app_url' => )'[^']*'#\1'https://${DOMAIN}'#; s#('force_https' => )(true|false)#\1true#" "$CONFIG"
  grep -E "'app_url'|'force_https'" "$CONFIG"
else
  echo "The CRM is not installed yet. In the installer, enter https://$DOMAIN as the CRM address."
fi

echo
echo "Done. Open https://$DOMAIN"
echo "Check renewal any time with: sudo certbot renew --dry-run"
