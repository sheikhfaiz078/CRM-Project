# Security checklist (Avon Fitness CRM v1.2.0, Hostinger)

Tick each item on the live site. "Built in" items are enforced by the code; "Check" items depend on the server or on people.

## Secrets

| | Item | How |
|---|---|---|
| Built in | Database password only in `crm_app/config/config.php`, outside `public_html` | installer; `crm_app/.htaccess` denies web access |
| Built in | Meta App Secret, Page tokens, WhatsApp token, webhook verify tokens stored **encrypted** (AES-256-GCM with `app_key`) in the database | `encrypt_secret()` |
| Built in | Secrets never sent to the browser in full (masked `abcd••••••••wxyz`), never in JavaScript | Setup pages |
| Built in | No credentials in Git (`config.php`, `.env` ignored) | `.gitignore` |
| Check | `config.php` permission 600/640; `debug => false` | File Manager; Settings → System status |
| Check | `app_key` backed up offline; never changed after go-live | password manager |
| Check | Meta / WhatsApp tokens are system-user tokens with only the permissions listed in the setup guides | Meta Business settings |

## Access control

| | Item |
|---|---|
| Built in | Roles Admin → Manager → Team Leader → Executive; every list, page, export and API filters records in SQL by the reporting tree (`Scope`), so changing an id in the URL shows "not found" |
| Built in | Assignment only to people in your own team (single, bulk, edit), checked on the server |
| Built in | Settings, Meta setup, WhatsApp setup and retries need admin permissions |
| Built in | Passwords hashed with `password_hash()`; login lock after 5 failures (15 min) and per-IP limit; session fixation protection; idle sign-out |
| Built in | CSRF token on every form and AJAX POST |
| Check | Remove users who leave (Sales Team → deactivate), review roles quarterly |

## Input, output, database

| | Item |
|---|---|
| Built in | All SQL through PDO prepared statements; transactions for lead creation, duplicate check, assignment, transfer, queueing |
| Built in | Validation of every input (`Validator`), output escaping in every view (`e()`) |
| Built in | File uploads: type, size and extension checks, stored outside executable paths, `uploads/.htaccess` blocks scripts |
| Built in | Public forms (website, QR): API key or signed form time, honeypot, rate limit per IP |

## Webhooks and jobs

| | Item |
|---|---|
| Built in | Meta and WhatsApp webhooks require a valid `X-Hub-Signature-256` made with the App Secret; without a saved App Secret all webhook calls are refused |
| Built in | Webhook verification (GET) answers only with the right verify token |
| Built in | Webhook bodies over 1 MB refused; lead ids validated; quick reply, processing afterwards |
| Built in | Graph API calls send `appsecret_proof` with the token |
| Built in | Cron scripts run only from the command line (`PHP_SAPI` check), live outside the web root, take a lock per job and log every run |
| Built in | URL cron fallback requires a 16+ character key |
| Check | Prefer the CLI cron over the URL cron |

## Server

| | Item |
|---|---|
| Check | SSL active, *Force HTTPS* on (Settings → System status: HTTPS = Yes) |
| Check | `public_html/install.php` deleted; `crm_app/storage/installed.lock` present |
| Check | PHP 8.1+ (8.3 recommended); extensions per HOSTINGER_DEPLOYMENT_GUIDE.md §2 |
| Check | `display_errors` Off; logs in `crm_app/storage/logs/` (not web-reachable) |
| Check | Backups: own file + database export before every change; Hostinger automatic backups on |
| Check | hPanel account has 2-factor authentication; only people who need it have access |

## Audit

| | Item |
|---|---|
| Built in | Audit log for settings, lead distribution, integration changes, Meta connect / test / disconnect, field mapping, retries, exports, deletions, price-exception approvals (Settings → Audit log) |
| Built in | Login history with failed attempts (Settings → Login history) |
| Built in | Lead timeline records every assignment, call, status change and escalation; records are never deleted (soft delete only) |
