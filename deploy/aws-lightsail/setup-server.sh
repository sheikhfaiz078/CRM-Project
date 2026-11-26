#!/usr/bin/env bash
# =============================================================================
# GymSales CRM - one-time server setup for AWS Lightsail (Ubuntu 24.04 LTS)
#
# Puts the whole CRM on ONE server:
#   Apache 2.4 + PHP 8.3 (web)  +  MySQL 8 (database, reachable only locally)
# then deploys the code from GitHub, creates the CRM database, and sets up
# cron jobs, nightly database backups and a temporary HTTPS certificate.
#
# It is started automatically by launch-script.sh. To run it by hand:
#   sudo bash /var/www/crm/deploy/aws-lightsail/setup-server.sh
#
# Safe to run again: finished steps are skipped, nothing is deleted.
#   Progress log      : /var/log/crm-setup.log
#   Database password : /root/crm-db-credentials.txt  (root only)
# =============================================================================
set -Eeuo pipefail

REPO_URL="${REPO_URL:-https://github.com/sheikhfaiz078/CRM-Project.git}"
BRANCH="${BRANCH:-main}"
APP_DIR="${APP_DIR:-/var/www/crm}"
DEPLOY_USER="${DEPLOY_USER:-ubuntu}"
DB_NAME="${DB_NAME:-gymcrm}"
DB_USER="${DB_USER:-gymcrm}"
TIMEZONE="${TIMEZONE:-Asia/Kolkata}"
CREDS_FILE=/root/crm-db-credentials.txt
LOG_FILE=/var/log/crm-setup.log

if [[ $EUID -ne 0 ]]; then
  echo "Please run as root:  sudo bash $0" >&2
  exit 1
fi

exec > >(tee -a "$LOG_FILE") 2>&1
trap 'echo "!! CRM SETUP FAILED at line $LINENO. Read $LOG_FILE, fix the cause, then run this script again."' ERR
step() { echo; echo "== $(date '+%F %T')  $* =="; }

export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
APT=(apt-get -y -o DPkg::Lock::Timeout=900 -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold)

# -----------------------------------------------------------------------------
step "1/10 Check the operating system"
. /etc/os-release
echo "Detected: ${PRETTY_NAME:-unknown}"
if [[ "${VERSION_ID:-}" != "24.04" ]]; then
  echo "WARNING: this script is written for Ubuntu 24.04 LTS (which ships PHP 8.3). Continuing anyway."
fi
id "$DEPLOY_USER" >/dev/null 2>&1 || { echo "User '$DEPLOY_USER' does not exist on this server."; exit 1; }

# -----------------------------------------------------------------------------
step "2/10 Swap file (2 GB) so MySQL and PHP never run out of memory"
if swapon --show=NAME --noheadings | grep -qx /swapfile; then
  echo "Swap already active."
else
  if [[ ! -f /swapfile ]]; then
    fallocate -l 2G /swapfile
    chmod 600 /swapfile
    mkswap /swapfile
  fi
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# -----------------------------------------------------------------------------
step "3/10 Time zone: $TIMEZONE"
timedatectl set-timezone "$TIMEZONE" || echo "Could not set the time zone (continuing)."

# -----------------------------------------------------------------------------
step "4/10 Install Apache, PHP 8.3, MySQL 8 and Certbot"
"${APT[@]}" update
"${APT[@]}" upgrade
"${APT[@]}" install \
  apache2 mysql-server \
  php8.3 libapache2-mod-php8.3 php8.3-cli php8.3-mysql php8.3-mbstring php8.3-gd \
  php8.3-zip php8.3-curl php8.3-intl php8.3-xml \
  git unzip ssl-cert certbot python3-certbot-apache

# -----------------------------------------------------------------------------
step "5/10 PHP settings (limits from docs/DEPLOYMENT-HOSTINGER.md)"
for sapi in apache2 cli; do
  cat > "/etc/php/8.3/$sapi/conf.d/99-gymcrm.ini" <<INI
; GymSales CRM - written by deploy/aws-lightsail/setup-server.sh
upload_max_filesize = 16M
post_max_size = 20M
memory_limit = 256M
max_execution_time = 120
expose_php = Off
date.timezone = $TIMEZONE
INI
done

# -----------------------------------------------------------------------------
step "6/10 MySQL: listen on this server only, create the CRM database"
cat > /etc/mysql/mysql.conf.d/99-gymcrm.cnf <<'CNF'
# GymSales CRM - written by deploy/aws-lightsail/setup-server.sh
# The database is never reachable from the internet.
[mysqld]
bind-address = 127.0.0.1
mysqlx-bind-address = 127.0.0.1
# Sized for a 2 GB server running Apache and MySQL together
performance_schema = OFF
innodb_buffer_pool_size = 256M
max_connections = 80
CNF
systemctl restart mysql

if [[ -f "$CREDS_FILE" ]]; then
  echo "Database credentials already exist in $CREDS_FILE - keeping them."
else
  DB_PASS="$(openssl rand -hex 24)"
  mysql --protocol=socket -uroot <<SQL
CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASS}';
ALTER USER '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASS}';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'localhost';
FLUSH PRIVILEGES;
SQL
  (
    umask 077
    cat > "$CREDS_FILE" <<TXT
GymSales CRM database - created $(date '+%F %T')
Enter these in the CRM installer (https://YOUR-SERVER/install.php):

  Database host : localhost
  Port          : 3306
  Database name : ${DB_NAME}
  Database user : ${DB_USER}
  Password      : ${DB_PASS}

Keep this private. It is stored only on this server.
TXT
  )
  unset DB_PASS
  echo "Database '${DB_NAME}' and user '${DB_USER}' created. Password saved to $CREDS_FILE (root only)."
fi

# -----------------------------------------------------------------------------
step "7/10 Download the CRM from GitHub into $APP_DIR"
if [[ -d "$APP_DIR/.git" ]]; then
  echo "Repository already present."
else
  mkdir -p "$(dirname "$APP_DIR")"
  git clone --branch "$BRANCH" "$REPO_URL" "$APP_DIR"
fi
git config --system --get-all safe.directory 2>/dev/null | grep -qx "$APP_DIR" \
  || git config --system --add safe.directory "$APP_DIR"

# Code: owned by the deploy user (so "git pull" works), readable by Apache (group www-data).
# Only root-owned files change owner, so files the CRM already wrote (owned by www-data) are left alone.
find "$APP_DIR" -user root -exec chown "$DEPLOY_USER" {} +
chgrp -R www-data "$APP_DIR"
chmod -R g+rX,o-rwx "$APP_DIR"
# Folders the CRM writes to: group-writable for Apache, new files inherit the www-data group.
for d in crm_app/config crm_app/storage public_html/uploads; do
  mkdir -p "$APP_DIR/$d"
  chmod -R g+rwX "$APP_DIR/$d"
  find "$APP_DIR/$d" -type d -exec chmod g+s {} +
done

# -----------------------------------------------------------------------------
step "8/10 Apache web server (document root: $APP_DIR/public_html)"
a2enmod rewrite headers ssl deflate expires >/dev/null
a2dissite 000-default default-ssl >/dev/null 2>&1 || true
sed -i -E 's/^ServerTokens .*/ServerTokens Prod/; s/^ServerSignature .*/ServerSignature Off/' \
  /etc/apache2/conf-available/security.conf

[[ -f /etc/ssl/certs/ssl-cert-snakeoil.pem ]] || make-ssl-cert generate-default-snakeoil --force-overwrite

cat > /etc/apache2/gymcrm-common.conf <<CONF
# GymSales CRM - shared by the HTTP and HTTPS sites (written by setup-server.sh)
DocumentRoot ${APP_DIR}/public_html
<Directory ${APP_DIR}/public_html>
    Options -Indexes +FollowSymLinks
    AllowOverride All
    Require all granted
</Directory>

# Lock the one-time installer as soon as the CRM is installed.
RewriteEngine On
RewriteCond ${APP_DIR}/crm_app/storage/installed.lock -f
RewriteRule ^/install\.php$ - [F,L]

ErrorLog \${APACHE_LOG_DIR}/gymcrm-error.log
CustomLog \${APACHE_LOG_DIR}/gymcrm-access.log combined
CONF

if [[ -f /etc/apache2/sites-available/gymcrm.conf ]]; then
  echo "Site file already exists - kept as is (it may already hold a Let's Encrypt certificate)."
else
  cat > /etc/apache2/sites-available/gymcrm.conf <<'CONF'
# GymSales CRM - written by deploy/aws-lightsail/setup-server.sh
<VirtualHost *:80>
    # ServerName is set by enable-https.sh
    Include /etc/apache2/gymcrm-common.conf
</VirtualHost>

<VirtualHost *:443>
    # ServerName is set by enable-https.sh
    Include /etc/apache2/gymcrm-common.conf
    SSLEngine on
    # Temporary self-signed certificate. enable-https.sh replaces it with a
    # free Let's Encrypt certificate once a domain points to this server.
    SSLCertificateFile    /etc/ssl/certs/ssl-cert-snakeoil.pem
    SSLCertificateKeyFile /etc/ssl/private/ssl-cert-snakeoil.key
</VirtualHost>
CONF
fi
a2ensite gymcrm >/dev/null
apache2ctl configtest
systemctl restart apache2

# -----------------------------------------------------------------------------
step "9/10 Scheduled jobs, nightly database backup, update command"
install -d -m 0750 /var/backups/gymcrm
cat > /usr/local/sbin/gymcrm-db-backup <<SH
#!/usr/bin/env bash
# Nightly MySQL dump of the CRM database, kept for 14 days in /var/backups/gymcrm.
set -euo pipefail
DEST=/var/backups/gymcrm
FILE="\$DEST/${DB_NAME}-\$(date +%F).sql.gz"
mysqldump --single-transaction --quick --routines --triggers --no-tablespaces ${DB_NAME} | gzip -9 > "\$FILE.part"
mv "\$FILE.part" "\$FILE"
find "\$DEST" -name '${DB_NAME}-*.sql.gz' -mtime +14 -delete
SH
chmod 0750 /usr/local/sbin/gymcrm-db-backup

cat > /etc/cron.d/gymcrm <<CRON
# GymSales CRM - written by deploy/aws-lightsail/setup-server.sh
SHELL=/bin/sh
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
# Reminders, follow-up alerts and WhatsApp automations, every 5 minutes (once the CRM is installed)
*/5 * * * * www-data test -f ${APP_DIR}/crm_app/config/config.php && php ${APP_DIR}/crm_app/cron/reminders.php >> ${APP_DIR}/crm_app/storage/logs/cron.log 2>&1
# Remove expired login sessions (the CRM keeps sessions for 8 hours)
15 * * * * www-data find ${APP_DIR}/crm_app/storage/sessions -name 'sess_*' -mmin +600 -delete
# Nightly database backup at 02:30
30 2 * * * root /usr/local/sbin/gymcrm-db-backup
CRON
chmod 0644 /etc/cron.d/gymcrm

cat > /etc/logrotate.d/gymcrm <<ROT
${APP_DIR}/crm_app/storage/logs/cron.log {
    su www-data www-data
    weekly
    rotate 4
    compress
    missingok
    notifempty
}
ROT

install -m 0755 "$APP_DIR/deploy/aws-lightsail/update-crm.sh" /usr/local/sbin/gymcrm-update

# -----------------------------------------------------------------------------
step "10/10 Start services and check"
systemctl enable --now apache2 mysql cron >/dev/null
echo "Apache : $(systemctl is-active apache2)"
echo "MySQL  : $(systemctl is-active mysql) (listening on: $(ss -ltn | awk '$4 ~ /:3306$/ {print $4}' | tr '\n' ' '))"
echo "PHP    : $(php -r 'echo PHP_VERSION;')"
echo "CRM    : $(sudo -u "$DEPLOY_USER" git -C "$APP_DIR" log -1 --format='%h %s')"

PUBLIC_IP="$(curl -fsS --max-time 5 https://checkip.amazonaws.com || echo YOUR-SERVER-IP)"
cat <<DONE

==============================================================================
 CRM SERVER SETUP COMPLETE  ($(date '+%F %T'))

 1. Database details for the installer:
      sudo cat $CREDS_FILE
 2. Open the installer in your browser (accept the temporary certificate warning):
      https://${PUBLIC_IP}/install.php
    (If you attached a Lightsail static IP after this ran, use that IP instead.)
 3. When a domain points to this server, switch on real HTTPS:
      sudo bash ${APP_DIR}/deploy/aws-lightsail/enable-https.sh crm.yourdomain.com you@yourdomain.com
 4. To install new CRM versions pushed to GitHub later:
      sudo gymcrm-update
==============================================================================
DONE
