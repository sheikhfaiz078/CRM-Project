# Avon Fitness CRM – Hostinger deployment guide (v1.2.0)

For **Hostinger Premium Web Hosting** (PHP + MySQL, no Node.js, no permanent background workers). The site is the existing website `crm.avonfitnessmaharashtra.in` in hPanel.

Replace `u123456789` with your Hostinger account user (hPanel → Files → File Manager shows it in the path). Your folders will look like this:

```
/home/u123456789/domains/crm.avonfitnessmaharashtra.in/
├── public_html/     ← web root: only this is reachable from the internet
├── crm_app/         ← application code, settings, logs, cron scripts (private)
└── database/        ← database.sql for the installer (private; can be removed after install)
```

`crm_app` must sit **next to** `public_html`, never inside it.

> **Upgrading an existing installation?** Go to [section 18](#18-upgrading-an-existing-installation-to-v120). Do not run the installer again.

---

## 1. PHP version

hPanel → **Advanced → PHP Configuration → PHP versions** → **PHP 8.3** (8.1 or newer works) → **Update**.

## 2. Required PHP extensions

hPanel → **Advanced → PHP Configuration → PHP extensions**. These must be ticked (most are on by default):

| Extension | Used for |
|---|---|
| `pdo_mysql` | database |
| `openssl` | encrypting Meta / WhatsApp tokens, HTTPS calls |
| `curl` | Meta Graph API and WhatsApp Cloud API |
| `json`, `mbstring` | data handling |
| `fileinfo`, `gd` | uploads, logo |
| `zip` | Excel import / export |
| `intl` | number formatting (recommended) |

**PHP options** tab (recommended): `upload_max_filesize` 16M, `post_max_size` 20M, `memory_limit` 256M, `max_execution_time` 120, `display_errors` Off.

After installing, **Settings → System status** lists every extension the CRM needs and shows any that are missing.

## 3. MySQL database creation

hPanel → **Databases → Management** (called *MySQL Databases* on some accounts) → *Create a new MySQL database and database user*:

- Database name: e.g. `avoncrm` → hPanel shows it as `u123456789_avoncrm`.

## 4. Database user creation

In the same form:

- User: e.g. `avoncrm` → `u123456789_avoncrm`
- Password: click **Generate**, copy it into your password manager. Do not send it by e-mail or chat.
- Click **Create**. The host is `localhost`.

The user needs ordinary rights on this one database only (hPanel grants that automatically).

## 5. Database import

The installer (step 9) imports `database/database.sql` automatically into an empty database, then the CRM upgrades the schema to the current version (9) on its first page load. Manual import is only needed if the installer cannot read the file:

hPanel → **Databases → phpMyAdmin** → open the database → **Import** → choose `database/database.sql` → **Import**.

Never import `database.sql` or `DATABASE_MIGRATION.sql` into a database that already holds live data without a backup (section 16).

## 6. Secure configuration setup

The installer writes `crm_app/config/config.php` with fresh random keys. It contains:

| Key | Meaning |
|---|---|
| `db` | database host / name / user / password from steps 3–4 |
| `app_key` | 64 hex characters, encrypts Meta and WhatsApp tokens. **Never change it after go-live** (saved tokens could no longer be read). |
| `app_url` | `https://crm.avonfitnessmaharashtra.in` |
| `public_path` | `/home/u123456789/domains/crm.avonfitnessmaharashtra.in/public_html` |
| `timezone` | `Asia/Kolkata` |
| `cron_key` | secret for the URL cron fallback only |
| `debug` | must be `false` in production |

Meta and WhatsApp credentials are **not** in this file: they are entered in the CRM screens and stored encrypted in the database.

Keep a copy of `config.php` offline (password manager or encrypted drive). It is excluded from Git.

## 7. Upload public_html and crm_app

1. Build or download the upload ZIP (it contains `public_html/`, `crm_app/` and `database/`, without `config.php`, logs or tests).
2. hPanel → **Files → File Manager** → open `domains/crm.avonfitnessmaharashtra.in/`.
3. Upload the ZIP there → right-click → **Extract**.
4. Arrange so that the **contents** of the ZIP's `public_html/` are inside your `public_html/`, and `crm_app/` + `database/` are next to it.
5. Delete Hostinger's placeholder `public_html/default.php` / `index.html` if present.
6. File Manager → Settings → **Show hidden files** → check these exist: `public_html/.htaccess`, `public_html/uploads/.htaccess`, `crm_app/.htaccess`.

## 8. Domain configuration

`crm.avonfitnessmaharashtra.in` already exists as a website in hPanel, so its web root is `domains/crm.avonfitnessmaharashtra.in/public_html`. If you ever create it again:

- hPanel → **Websites → Add website** (or **Domains → Subdomains**) → `crm.avonfitnessmaharashtra.in`.
- If the domain's DNS is not at Hostinger, add an `A` record for `crm` pointing to the IP hPanel shows for the website (hPanel → Website → Dashboard → *DNS / IP*). DNS changes can take up to 24 hours.

## 9. Run the installer (first install only)

1. Open `https://crm.avonfitnessmaharashtra.in/install.php`.
2. All checks must be green. Fix red items (step 2 for extensions, step 14 for folders).
3. Enter the database details, `https://crm.avonfitnessmaharashtra.in`, company name, **company state = Maharashtra (27)** (decides CGST+SGST vs IGST), and the Super Admin's name, e-mail and a strong password.
4. **Install CRM**. It imports the schema, writes `config.php`, creates the Super Admin, writes `crm_app/storage/installed.lock` and deletes `install.php`.
5. Open the CRM once: the schema upgrades itself to version 9 (Settings → System status shows *Records*; no action needed).

## 10. HTTPS / SSL

hPanel → **Security → SSL** → install the free certificate for `crm.avonfitnessmaharashtra.in` → wait for *Active* → enable **Force HTTPS**. Meta and WhatsApp only call HTTPS webhook URLs with a valid certificate.

## 11. .htaccess

The shipped `public_html/.htaccess`:

- sends every request through `index.php` (clean URLs such as `/leads`, `/hooks/meta`);
- redirects HTTP → HTTPS and sets security headers;
- blocks `.sql`, `.log`, `.env`, dot-files and private folders.

`crm_app/.htaccess` denies all web access, as a second safety net. If pages show *404 Not Found* after install, the `.htaccess` file is missing (step 7.6). Last resort: `'pretty_urls' => false` in `config.php` (webhook URLs then become `index.php?r=hooks/meta`).

## 12. Meta webhook URL

```
https://crm.avonfitnessmaharashtra.in/hooks/meta
```

Enter it in your Meta app → **Webhooks → Page → leadgen**, with the verify token you save in **CRM → Meta Lead Ads → Setup**. Full steps: [META_LEAD_ADS_SETUP.md](META_LEAD_ADS_SETUP.md).

## 13. WhatsApp webhook URL

```
https://crm.avonfitnessmaharashtra.in/hooks/whatsapp
```

Meta app → **WhatsApp → Configuration → Webhook**, subscribe to `messages`. The App Secret must be saved in **CRM → WhatsApp → Setup**, otherwise the CRM refuses the calls. Full steps: [WHATSAPP_SETUP.md](WHATSAPP_SETUP.md).

## 14. Cron job configuration

One cron job runs everything (Meta lead queue, WhatsApp alerts, first-call deadlines, reminders, retries, reconciliation, daily health check):

```
/usr/bin/php /home/u123456789/domains/crm.avonfitnessmaharashtra.in/crm_app/cron/run-job.php due
```

Every minute (`* * * * *`). Exact steps, the 5-minute fallback and the URL fallback: [HOSTINGER_CRON_SETUP.md](HOSTINGER_CRON_SETUP.md). **Settings → System status** shows the exact command for your account with the right path.

## 15. File permissions

| Path | Permission |
|---|---|
| folders | 755 |
| files | 644 |
| `crm_app/config/config.php` | 600 (or 640) |
| `crm_app/storage/` (+ `logs`, `locks`, `sessions`, `backups`) | 755, writable by PHP |
| `public_html/uploads/` | 755, writable by PHP |

Never 777. Hostinger runs PHP as your own user, so 755/644 is enough.

## 16. Error logging

- PHP errors: `crm_app/storage/logs/php-error.log` (outside the web root).
- Application log (failed jobs, WhatsApp / Meta failures): `crm_app/storage/logs/app-YYYY-MM.log`.
- Integration events: **Meta Lead Ads → Integration log**, **WhatsApp → Team alerts**, **Settings → Integrations → Recent integration events**.
- Scheduled jobs: **Settings → System status → Scheduled jobs** (last run, result, error).
- Keep `debug => false`: errors are then logged, never shown to visitors.

## 17. Backup process

Before every deployment or upgrade:

1. **Files**: File Manager → select `public_html` and `crm_app` → **Compress** → download the ZIP. (Or hPanel → **Files → Backups → Files backup**.)
2. **Database**: hPanel → **Databases → phpMyAdmin** → database → **Export** → *Custom* → all tables → format SQL → **Export**. (Or **Files → Backups → Database backups**, or **CRM → Settings → Backup & restore**.)
3. Keep both off the server, named with the date, e.g. `avoncrm-files-2026-12-01.zip`, `avoncrm-db-2026-12-01.sql`.
4. Test migrations on a staging copy first: import the SQL export into a second database, point a staging copy at it, open it once (it upgrades itself), and check it. `docs/DATABASE_MIGRATION.sql` is the manual alternative.

Hostinger also keeps its own automatic backups (frequency depends on the plan); they do not replace your own copy before an upgrade.

## 18. Upgrading an existing installation to v1.2.0

1. Take the backups in section 17. Do not skip this.
2. Upload the new `crm_app/` and `public_html/` over the old ones. **Do not overwrite** `crm_app/config/config.php`, `crm_app/storage/` or `public_html/uploads/`. Do not upload `install.php` (the installer is locked by `installed.lock` anyway).
3. Open the CRM and sign in as an admin. The database upgrades itself from version 7/8 to 9 (only adds tables, columns and rows; see `DATABASE_MIGRATION.sql`). If it cannot, `crm_app/storage/logs/app-*.log` says why; apply `DATABASE_MIGRATION.sql` in phpMyAdmin instead.
4. Replace the old cron line (`cron/reminders.php`) with the new one (section 14). Keeping both is harmless but unnecessary.
5. **Sales Team**: create the Team Leader users and set **Reports to** for every person (Executive → Team Leader → Manager). Managers now see only their own team.
6. **Settings → Leads & assignment**: tick who gets leads, set pauses / daily limits, choose *Automatic round-robin*, and confirm the 24-hour first-call deadline.
7. **WhatsApp → Setup → Team WhatsApp alerts**: each team leader's and manager's WhatsApp number and *alerts on*. Then **WhatsApp → Templates → Submit ready-made templates** (includes `avon_first_call_overdue`) and wait for Meta's approval.
8. **Meta Lead Ads → Setup** (section 12).

## 19. Production testing

Run these on the live site after deployment (use your own phone number for test leads, delete nothing):

| # | Test | Expected |
|---|---|---|
| 1 | Sign in as admin, manager, team leader, executive | each sees only their dashboard and team |
| 2 | Executive opens another team's lead URL | "Lead not found" |
| 3 | Submit the website form / scan a QR code | lead appears, assigned by round-robin, "First call due by …" on the lead |
| 4 | Record a call (Activity → Call → Not answered) | deadline stops, lead becomes *Contact Attempted* |
| 5 | Meta → Setup → **Test connection** | "Connected to Meta" with permissions listed |
| 6 | Meta Lead Ads Testing Tool → create a test lead | lead appears within a minute with source Facebook Ads and Meta details |
| 7 | Same test lead sent again | no second lead (shows "Already in CRM") |
| 8 | Settings → System status | HTTPS Yes, Debug Off, install.php No, all jobs "ok" within 5 minutes |
| 9 | Create a quotation and an invoice | totals and numbering as before |
| 10 | Open the CRM on a phone | menu, dashboard and lead page usable without sideways scrolling |

The first-call escalation (WhatsApp to team leader and manager) is verified once `avon_first_call_overdue` is approved: temporarily set the deadline to 1 hour in Settings → Leads & assignment on a test lead, wait, check **WhatsApp → Team alerts**, then set it back to 24.
