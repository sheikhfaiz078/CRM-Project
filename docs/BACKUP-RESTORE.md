# Backup and restore

A complete backup has three parts:

| Part | Where | Contains |
|---|---|---|
| Database | MySQL | All leads, customers, quotations, orders, payments, settings, users, audit log |
| Public uploads | `public_html/uploads/` | Product images, company logo |
| Private files | `crm_app/storage/uploads/` | Attachments (site photos, POs, floor plans, service photos) |
| Configuration | `crm_app/config/config.php` | Database credentials and the application key (needed to read encrypted API/SMTP secrets) |

## Backing up

### 1. Database – from the CRM (recommended weekly)
Settings → **Backup & restore** → **Create backup now** → **Download**. The file (`gymcrm-YYYYMMDD-HHMMSS-xxxxxx.sql.gz`) is stored privately in `crm_app/storage/backups/`; backups older than 30 days are pruned automatically when you keep more than 10. Store the downloaded copy off the server.

### 2. Database – from phpMyAdmin
hPanel → Databases → phpMyAdmin → select the CRM database → **Export** → *Quick*, format *SQL* → **Export**.

### 3. Files
hPanel → Files → File Manager → right-click `public_html/uploads` → **Compress** → download the zip. Repeat for `crm_app/storage/uploads` and download `crm_app/config/config.php`.

### 4. Hostinger automatic backups
hPanel → Files → **Backups** keeps daily/weekly snapshots (depends on plan). Use them as a second safety net, not the only one.

## Restoring

> Restoring replaces the current data. Take a fresh backup first, and restore during a quiet period.

### Database
1. hPanel → Databases → phpMyAdmin → select the CRM database.
2. **Import** → choose the `.sql.gz` (or `.sql`) file → **Go**.
   - CRM backups contain `DROP TABLE IF EXISTS` for each table, so the database is replaced exactly.
   - For files larger than phpMyAdmin's upload limit, extract the `.gz` on your computer and split it, or ask Hostinger support to import it.
3. Sign in and check Dashboard figures, a recent order and its payments.

### Files
1. Upload the uploads zip into `public_html/` and **Extract** (overwrite).
2. Upload the private files zip into `crm_app/storage/` and **Extract**.

### Moving to a new server
1. Upload the code as in DEPLOYMENT-HOSTINGER.md (skip the installer).
2. Restore the database and files as above.
3. Copy the old `config.php`, updating only the database credentials, `app_url` and `public_path`. **Keep the same `app_key`**, otherwise saved SMTP and integration secrets must be re-entered.
4. Create `crm_app/storage/installed.lock` and make sure `public_html/install.php` is absent.
5. Re-create the cron job.
