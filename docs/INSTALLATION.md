# Installation (any PHP host)

For Hostinger-specific click-by-click steps see [DEPLOYMENT-HOSTINGER.md](DEPLOYMENT-HOSTINGER.md).

## Requirements

- PHP 8.1+ (8.3 recommended) with `pdo_mysql`, `mbstring`, `openssl`, `fileinfo`; recommended `gd`, `zip`, `curl`.
- MySQL 5.7+ / 8.x or MariaDB 10.4+ with InnoDB and utf8mb4.
- Apache or LiteSpeed with `.htaccess` (mod_rewrite). Nginx works with the rules below.
- HTTPS certificate.

## Layout

Place `public_html/` contents in the web root. Place `crm_app/` and `database/` one level above the web root. `index.php` looks for `crm_app` at `../crm_app`, `../../crm_app` and, as a last resort, `./crm_app` (protected by `.htaccess`).

## Steps

1. Create an empty database and a user with all privileges on it.
2. (Optional) import `database/database.sql` with phpMyAdmin or `mysql -u USER -p DBNAME < database/database.sql`.
3. Browse to `/install.php` and complete the form. It writes `crm_app/config/config.php`, creates the Super Admin and locks itself (`crm_app/storage/installed.lock`).
4. Confirm `install.php` was deleted.
5. Add the cron job: `*/15 * * * * php /path/to/crm_app/cron/reminders.php`.

### Manual configuration (without the installer)

1. Import `database/database.sql`.
2. Copy `crm_app/config/config.sample.php` to `config.php` and fill in every value.
3. Create the Super Admin with SQL (replace the hash with one from `php -r "echo password_hash('YourStrongPass123', PASSWORD_DEFAULT);"`):
   ```sql
   INSERT INTO users (role_id, employee_code, name, email, password_hash, is_active, password_changed_at)
   VALUES (1, 'EMP-001', 'Your Name', 'you@company.com', '$2y$10$...', 1, NOW());
   INSERT INTO number_sequences (seq_key, next_value) VALUES ('employee', 2);
   ```
4. Create `crm_app/storage/installed.lock` (any content) and delete `public_html/install.php`.

## Nginx rules (if not using Apache/LiteSpeed)

```nginx
root /var/www/public_html;
index index.php;
location ~ ^/(crm_app|database|docs)/ { deny all; }
location ~ /\.(?!well-known) { deny all; }
location ~* \.(sql|log|ini|bak|md)$ { deny all; }
location ^~ /uploads/ { location ~ \.php$ { deny all; } }
location / { try_files $uri $uri/ /index.php?$query_string; }
location ~ \.php$ { include fastcgi_params; fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name; fastcgi_pass unix:/run/php/php8.3-fpm.sock; }
```

## Configuration reference (`crm_app/config/config.php`)

| Key | Meaning |
|---|---|
| `db.host/port/name/user/pass` | Database connection |
| `app_key` | 64 hex chars; encrypts stored API credentials. Changing it makes saved SMTP/API secrets unreadable (re-enter them). |
| `app_url` | Public URL without trailing slash; used in e-mails, cron and shared quotation links |
| `public_path` | Absolute path of the web root (for uploads from CLI) |
| `pretty_urls` | `true` with mod_rewrite; `false` uses `index.php?r=` URLs |
| `force_https` | Redirect HTTP → HTTPS and send HSTS |
| `debug` | Show error details. Keep `false` in production. Errors are always logged to `crm_app/storage/logs/` |
| `timezone` | PHP and MySQL session time zone (default Asia/Kolkata) |
| `session_name` | Cookie name |
| `upload_max_mb` | Per-file upload limit enforced by the CRM (PHP limits also apply) |
| `cron_key` | Secret for `cron.php?key=` |
