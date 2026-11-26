# Upload GymSales CRM to Hostinger (complete, from an empty File Manager)

You need **one file**: `dist/GymSalesCRM-v1.1-hostinger-upload.zip` (about 9 MB).
It contains everything: the CRM code, the database file, all security (`.htaccess`) files, the WhatsApp feature and the 396 Avon product photos.

---

## Step 1 – Check your database (hPanel → Databases → Management)

Deleting files in File Manager does **not** delete the database. Look at the list:

- **Your database is listed** (for example `u831538476_Avon`): keep it. Note the **database name** and **user name**. If you don't remember the password, click the three dots → **Change password** and set a new one.
- **No database listed**: click **Create a new MySQL database and user**, choose a name, user and password, and note all three.

## Step 2 – Upload the ZIP (hPanel → Files → File Manager)

1. Open the folder **`domains`** → **your domain** (for example `domains/avonfitnessmaharashtra.in`).
   *You are in the right place when you see (or will see) the `public_html` folder here.*
2. If a `public_html` folder still exists and has Hostinger's `default.php` inside, delete `default.php`.
3. Click **Upload** (top right) → **File** → choose `GymSalesCRM-v1.1-hostinger-upload.zip` → wait until it reaches 100 %.
4. Right-click the ZIP → **Extract** → leave the folder name field **empty / as is** so it extracts *here* → **Extract**. If asked, allow it to replace files.
5. Delete the ZIP file afterwards (right-click → Delete).

### Check the result

Turn on hidden files: File Manager **Settings (gear icon) → Show hidden files**. You must now have:

```
domains/yourdomain/
├── public_html/
│   ├── .htaccess            ← must exist (hidden file)
│   ├── index.php
│   ├── install.php
│   ├── cron.php
│   ├── assets/              (css, js, images)
│   └── uploads/
│       ├── .htaccess        ← must exist (hidden file)
│       └── products/avon/   (396 product photos)
├── crm_app/                 ← NOT inside public_html
│   ├── .htaccess
│   ├── bootstrap.php
│   ├── config/  core/  cron/  modules/  services/  storage/  views/
└── database/
    └── database.sql
```

> **CRM on a subdomain** (for example `crm.yourdomain.com`)? Open the subdomain's folder instead (hPanel shows it under *Domains → Subdomains*, usually `domains/yourdomain/public_html/crm` or `domains/crm.yourdomain.com/public_html`). Put the **contents** of the ZIP's `public_html` folder into that folder, and put `crm_app` and `database` in the domain folder above it. The CRM finds `crm_app` automatically up to two levels up.

## Step 3 – PHP version and SSL

1. hPanel → **Advanced → PHP Configuration** → choose **PHP 8.3** (8.2 also works) → Save. On the *PHP extensions* tab make sure `pdo_mysql`, `mbstring`, `openssl`, `curl`, `gd`, `zip`, `fileinfo` are ticked.
2. hPanel → **Security → SSL** → install the free SSL if not active, and switch on **Force HTTPS**.

## Step 4 – Run the installer

Open **`https://yourdomain/install.php`** in your browser.

1. **Server check** – everything should show ✓. A ✗ means a PHP extension or folder permission is missing (see Troubleshooting).
2. **Database** – Host `localhost`, Port `3306`, then the database name, user and password from Step 1.
3. **Company** – the CRM address is filled in automatically (it must start with `https://`). Company name and state are only needed for a brand-new database.
4. **Super Admin** – depends on your database:

| Your database | What to enter in step 4 | Result |
|---|---|---|
| **Still has your CRM data** (users, leads…) | The **e-mail and password you already log in with** (an existing Super Admin). Name can stay empty. | "Reconnected to your existing CRM data. Nothing was deleted or changed." |
| **Empty / newly created** | Your name, e-mail and a new password (10+ characters, letters and numbers) | "Database ready, configuration written, Super Admin created." |

Click **Install / reconnect CRM**. The installer writes `crm_app/config/config.php`, locks itself and deletes `install.php`. If it says it could not delete itself, delete `public_html/install.php` in File Manager.

Then click **Sign in**. On the first page load the CRM upgrades the database by itself (WhatsApp tables) – no phpMyAdmin needed.

## Step 5 – Cron job (reminders and WhatsApp automation)

hPanel → **Advanced → Cron Jobs** → *Custom* → paste the command the installer showed you, set it to **every 5 minutes**:

```
/usr/bin/php /home/uXXXXXXXXX/domains/yourdomain/crm_app/cron/reminders.php
```

(Replace `uXXXXXXXXX` and `yourdomain` with yours; the installer's success page shows the exact line.)

## Step 6 – Put your data back

- **Products**: CRM → Products & Equipment → **Import** → choose `imports/avon-fitness-products.xlsx` → keep "Add product images" on → **Import products**. All 396 products come back with photos (already uploaded in Step 2), prices and stock 50. If the products still exist in your database, choose **Update the product** and switch on **Also set stock**.
- **Company logo**: Settings → Company → upload the logo again (uploaded files were deleted with File Manager).
- **Reconnected?** Re-enter saved keys under **Settings → Integrations** (Meta Lead Ads, SMTP password) and **WhatsApp → Setup**, because they were protected by the old configuration file.
- **WhatsApp automation**: follow `docs/WHATSAPP-SETUP.md` (also shown on the WhatsApp → Setup page).

---

## Troubleshooting

| You see | Fix |
|---|---|
| "Redirected you too many times" on install.php, or "The CRM cannot find its settings file" | `crm_app/config/config.php` is missing (for example after deleting files). Upload this ZIP again (it contains `install.php`), open `/install.php` and reconnect with your existing Super Admin e-mail and password. Your data is kept. |
| Hostinger default page or "Index of /" | `public_html/index.php` or `.htaccess` missing – extract again in the domain folder (Step 2) and check hidden files are shown. |
| "Application folder not found" | `crm_app` is in the wrong place – it must be next to `public_html` (or inside it). |
| Every page except the dashboard shows 404 | `public_html/.htaccess` is missing – re-upload it. |
| "Could not connect to the database" | Wrong name / user / password – Step 1; host must be `localhost`. |
| "This database already holds your CRM data…" | Enter the e-mail and password of an existing Super Admin. Forgot it? In phpMyAdmin you can empty the database (drop all tables) and install fresh – this deletes all CRM data. |
| Server check ✗ "Writable: crm_app/storage…" | File Manager → right-click `crm_app/storage` and `crm_app/config` → Permissions → **755**. |
| 500 error after installing | PHP version below 8.2 – Step 3. Details are in `crm_app/storage/logs/php-error.log`. |
| Product photos missing | Make sure `public_html/uploads/products/avon/` has 396 `.webp` files, then re-import the Excel file with "Update the product". |
