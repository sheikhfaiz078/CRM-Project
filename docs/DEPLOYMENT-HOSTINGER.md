> **v1.2.0 and later:** use [HOSTINGER_DEPLOYMENT_GUIDE.md](HOSTINGER_DEPLOYMENT_GUIDE.md) and [HOSTINGER_CRON_SETUP.md](HOSTINGER_CRON_SETUP.md). The cron line below (`reminders.php`) is replaced by `run-job.php due` every minute.

# Deploying GymSales CRM on Hostinger

> **Reinstalling after deleting files?** Use `dist/GymSalesCRM-v1.1-hostinger-upload.zip` and `docs/HOSTINGER-UPLOAD-GUIDE.md`. The installer reconnects to a database that still holds your data when you sign in with an existing Super Admin; nothing is deleted.

These steps follow Hostinger's hPanel. Replace `u123456789` with your account username and `yourdomain.com` with your domain. Your account folder looks like:

```
/home/u123456789/domains/yourdomain.com/
├── public_html/        ← web root (what visitors can reach)
├── crm_app/            ← you will upload this here (private)
└── database/           ← and this (private, used by the installer)
```

**Using a subdomain such as `crm.yourdomain.com`?** hPanel usually creates its web root at `/home/u123456789/domains/yourdomain.com/public_html/crm/`. In that case upload the contents of our `public_html` into that `crm` folder and put `crm_app/` and `database/` in `/home/u123456789/domains/yourdomain.com/` (two levels up). The CRM finds `crm_app` automatically in either place.

---

## Step 1 – Create the database and user

1. hPanel → **Databases → MySQL Databases**.
2. Under *Create a new MySQL database and database user*, enter a database name (e.g. `gymcrm`) and a user name (e.g. `gymcrm`), and generate a strong password. Click **Create**.
3. Write down the three values hPanel shows: **database name** (`u123456789_gymcrm`), **user** (`u123456789_gymcrm`) and the **password**. The host is `localhost`.

## Step 2 – Import database.sql (optional but recommended)

The installer imports the schema automatically if the database is empty. If you prefer to do it yourself, or the installer reports it cannot find the file:

1. hPanel → **Databases → phpMyAdmin** → **Enter phpMyAdmin** next to your new database.
2. Select the database in the left panel → **Import** tab.
3. **Choose file** → `database/database.sql` from this package → leave the format as SQL → **Import**.
4. You should see 48 tables (`attachments` … `whatsapp_templates`). The file is safe to import twice; it never deletes data.

## Step 3 – Upload the files with File Manager

1. hPanel → **Files → File Manager** → open `domains/yourdomain.com/`.
2. Compress this package on your computer as a `.zip` (or use the provided zip). Upload it into `domains/yourdomain.com/` and **Extract**.
3. Arrange the folders so you end up with:
   - everything that was inside our `public_html/` (index.php, install.php, cron.php, `.htaccess`, `assets/`, `uploads/`) **inside** your `public_html/`;
   - `crm_app/` and `database/` **next to** `public_html` (not inside it).
4. Delete Hostinger's default `public_html/default.php` or `index.html` if present.
5. Enable **Show hidden files** in File Manager settings and confirm `public_html/.htaccess`, `public_html/uploads/.htaccess` and `crm_app/.htaccess` were uploaded (they start with a dot and are easy to miss).

## Step 4 – Configure database credentials

The installer writes `crm_app/config/config.php` for you in Step 7. To configure by hand instead:

1. In File Manager, copy `crm_app/config/config.sample.php` to `crm_app/config/config.php`.
2. Edit it: set `db.name`, `db.user`, `db.pass`, `app_url` (`https://yourdomain.com`), `public_path` (`/home/u123456789/domains/yourdomain.com/public_html`).
3. Generate `app_key` (64 hex characters) and `cron_key` (any long random string). On any computer with PHP: `php -r "echo bin2hex(random_bytes(32));"`. Never reuse keys from another site.
4. Keep `debug => false` in production.

## Step 5 – Set the PHP version and limits

1. hPanel → **Advanced → PHP Configuration → PHP versions** → choose **PHP 8.3** → **Update**.
2. **PHP extensions** tab: make sure these are ticked: `pdo_mysql`, `mysqli`, `mbstring`, `openssl`, `fileinfo`, `gd`, `zip`, `curl`, `intl` (most are on by default).
3. **PHP options** tab (recommended):
   - `upload_max_filesize` = 16M
   - `post_max_size` = 20M
   - `memory_limit` = 256M
   - `max_execution_time` = 120
   - `display_errors` = Off

## Step 6 – HTTPS and .htaccess

1. hPanel → **Security → SSL** → install the free SSL certificate for the domain (and subdomain, if used). Wait until it shows *Active*.
2. Turn on **Force HTTPS** in the same screen. The CRM's `.htaccess` also redirects HTTP to HTTPS, sets security headers, blocks direct access to private folders and `.sql` / `.log` files, and routes every page through `index.php`.
3. If pages show "404 Not Found" after installation, mod_rewrite is not being applied: confirm `public_html/.htaccess` exists. As a last resort set `'pretty_urls' => false` in `config.php` (URLs then look like `index.php?r=leads`).

## Step 7 – Create the first Super Admin securely

1. Visit `https://yourdomain.com/install.php`.
2. All server checks should show ✓. Fix any ✗ (Step 5 for extensions, File Manager → Permissions for folders).
3. Enter the database details from Step 1, the CRM address, company name and **company state** (this decides CGST + SGST vs IGST), and the Super Admin name, e-mail and a strong password (10+ characters, letters and numbers).
4. Click **Install CRM**. The installer imports the schema if needed, writes `config.php` with fresh random keys, creates the Super Admin, writes `crm_app/storage/installed.lock` and deletes itself.
5. Copy the cron command and URL it shows (needed in Step 11).

No default or demo password exists anywhere in the system.

## Step 8 – File permissions

Hostinger runs PHP as your account user, so standard permissions work:

| Path | Permission |
|---|---|
| All folders | 755 |
| All files | 644 |
| `crm_app/config/config.php` | 640 (or 600) |
| `crm_app/storage/` and sub-folders | 755 (must be writable by PHP) |
| `public_html/uploads/` and sub-folders | 755 (must be writable by PHP) |

In File Manager, right-click → **Permissions** to change them. Never use 777.

## Step 9 – Test login and all modules

1. Sign in at `https://yourdomain.com/login`.
2. **Settings → Company**: enter GSTIN, PAN, address, phone, bank details; upload the logo.
3. **Settings → E-mail**: configure SMTP (Hostinger: `smtp.hostinger.com`, port 465, SSL, full mailbox address and password) and click **Send test e-mail to me**.
4. **Sales Team → Add user**: create a Sales Executive and a Sales Manager; sign in as each in a private window and confirm they only see what they should.
5. Work through [TESTING-CHECKLIST.md](TESTING-CHECKLIST.md): create a lead, schedule a follow-up, build a quotation, approve it, convert it to an order, record an advance, generate an invoice, dispatch, deliver, install, record the balance.
6. **Settings → System status** must show HTTPS = Yes, Debug mode = Off, install.php present = No.

## Step 10 – Remove or disable installation scripts

- Confirm `public_html/install.php` no longer exists (the installer deletes itself; if it could not, delete it manually).
- `crm_app/storage/installed.lock` must remain – it keeps the installer locked even if the file is re-uploaded by mistake.
- You may delete the `database/` folder after installation (keep a copy offline). It is outside the web root, so leaving it is harmless.

## Step 11 – Cron job for reminders

The scheduled job sends follow-up reminders and overdue alerts, expires old quotations, flags overdue invoices and reminds about due tasks. It never closes a missed follow-up.

1. hPanel → **Advanced → Cron Jobs**.
2. Type: **Custom**. Command:
   ```
   /usr/bin/php /home/u123456789/domains/yourdomain.com/crm_app/cron/reminders.php
   ```
3. Schedule: every 5 minutes (`*/5 * * * *`). This runs reminders, WhatsApp automation steps and the morning WhatsApp summary on time.
4. Save. After 5 minutes, **Settings → System status → Reminder cron last ran** shows the time.

If your plan only supports URL cron jobs, call `https://yourdomain.com/cron.php?key=YOUR_CRON_KEY` (the key is in `config.php` as `cron_key`) every 5 minutes instead.

---

## Optional integrations

- **Website / landing-page forms** – Settings → Integrations → Website: enable, copy the endpoint and API key, and POST `name`, `mobile`, `email`, `message`, `utm_*` fields. Example:
  ```bash
  curl -X POST https://yourdomain.com/hooks/lead -H "X-Api-Key: YOUR_KEY" -d "name=Rahul&mobile=9876543210&message=Need a 2000 sq ft gym"
  ```
- **Meta Lead Ads** – create a Meta app, add the Webhooks product, subscribe your Page to `leadgen` with the callback URL and verify token shown in Settings, and paste a long-lived Page access token with `leads_retrieval`.
- **WhatsApp Cloud API** – in Meta Business Manager create a WhatsApp app, get a permanent system-user token and the phone number ID, and register the webhook URL for `messages`. Business-initiated messages outside the 24-hour window must use templates approved by Meta (enter the approved name on the CRM template).

## Updating the CRM later

1. Download a backup (Settings → Backup & restore) and keep `crm_app/config/config.php`.
2. Upload the new `crm_app/` and `public_html/` files over the old ones (do not overwrite `config/config.php`, `storage/` or `public_html/uploads/`).
3. Apply any SQL update file shipped with the release in phpMyAdmin.
