# Deploying GymSales CRM on AWS (Lightsail, Sydney)

This guide puts the CRM **and its MySQL database** on one AWS Lightsail server in
**Asia Pacific (Sydney) `ap-southeast-2`**. The code comes from this GitHub repository,
and the scripts in [`deploy/aws-lightsail/`](../deploy/aws-lightsail/) do the server work.

```
Your PC (Claude Code) ──git push──► GitHub (CRM-Project, main) ──git pull──► Lightsail server (Sydney)
                                                                            ├─ Apache 2.4 + PHP 8.3   (the CRM)
                                                                            └─ MySQL 8                (the database, local only)
```

Total time: about 30 minutes, most of it waiting for the server to install itself.

---

## Why Lightsail, with the database on the same server

- The CRM is plain PHP 8.3 + MySQL + Apache `.htaccess`. It needs one Linux server, not
  Lambda, API Gateway or Amplify (those would mean rewriting the CRM).
- The database sits **next to** the CRM, so every page loads quickly and MySQL is never
  open to the internet. Keeping the CRM on Hostinger and only the database on AWS would make
  every page slow (each of a page's dozens of queries crosses the ocean) and would force the
  database to be publicly reachable.
- Lightsail has a fixed monthly price that includes the server, disk, static IP and data
  transfer. You can move the database to a managed Lightsail/RDS database later.

## What it costs (on-demand estimates, Sydney, USD; the console shows the exact price)

| Item | Approx. per month |
|---|---|
| Lightsail Linux instance, 2 GB RAM / 2 vCPU / 60 GB SSD (includes static IP while attached and data transfer allowance) | **$12** |
| Automatic daily snapshots (optional, only the used disk space is billed) | ~$1–3 |
| Nightly MySQL dumps kept on the server | $0 |
| Let's Encrypt HTTPS certificate | $0 |
| **Total** | **~$13–15** |

Not included: a domain name (bought from any registrar) and Amazon SES e-mail (cents per 1,000 e-mails).

---

## Part 0 – Protect the AWS account first (5 minutes, free)

1. Sign in to the AWS console as the account owner.
2. **MFA on the root user:** top-right account menu → **Security credentials** → **Assign MFA device**
   → authenticator app.
3. On the same page, make sure there are **no root access keys**. Never create them.
4. **Budget alert:** search **Budgets** → **Create budget** → *Use a template* → **Monthly cost budget**
   → amount **20 USD** → your e-mail → Create. AWS e-mails you if spending heads past it.
5. Recommended: create an everyday admin login so you stop using root
   (**IAM Identity Center** → Enable → add a user → assign *AdministratorAccess* to this account).

## Part 1 – Create the server (10 minutes of clicks, then it installs itself)

1. Open **Lightsail**: <https://lightsail.aws.amazon.com/> → **Create instance**.
2. **Instance location:** *Change AWS Region and Availability Zone* → **Sydney (ap-southeast-2)**, zone A.
3. **Platform:** **Linux/Unix**.
4. **Blueprint:** **Operating System (OS) only** → **Ubuntu 24.04 LTS**.
5. **Launch script:** click **+ Add launch script** and paste the whole contents of
   [`deploy/aws-lightsail/launch-script.sh`](../deploy/aws-lightsail/launch-script.sh).
6. **SSH key pair:** keep the default.
7. **Automatic snapshots:** enable (recommended) and pick a time such as 03:00.
8. **Instance plan:** **Dual-stack**, the **2 GB RAM** plan (about $12/month).
   Do not choose the 512 MB or 1 GB plans: PHP and MySQL together need 2 GB.
9. **Name:** `gymcrm-sydney` → **Create instance**.

## Part 2 – Static IP and firewall (5 minutes)

1. Open the instance → **Networking** tab.
2. **Attach static IP** → create one called `gymcrm-ip`. Write the IP down. (Free while attached
   to a running instance. It is charged if left unattached, so delete it if you delete the server.)
3. **IPv4 Firewall** → **Add rule** → **HTTPS** (TCP 443) → Create.
4. Edit the **SSH** rule → **Restrict to IP address** → add your own IP and tick
   **Allow Lightsail browser SSH/RDP** → Save. Leave HTTP (80) open for everyone.
5. Repeat 3–4 under **IPv6 Firewall**.
6. Never add a rule for MySQL (3306). The database only listens inside the server.

## Part 3 – Check that the installation finished (10–15 minutes after Part 1)

1. Instance page → **Connect using SSH** (a terminal opens in the browser).
2. Run:

   ```bash
   sudo tail -n 25 /var/log/crm-setup.log
   ```

3. Wait until it ends with **`CRM SERVER SETUP COMPLETE`**. If it shows
   **`CRM SETUP FAILED`**, read the lines above it, then run the setup again (it is safe to repeat):

   ```bash
   sudo bash /var/www/crm/deploy/aws-lightsail/setup-server.sh
   ```

4. Show the database details the installer will ask for:

   ```bash
   sudo cat /root/crm-db-credentials.txt
   ```

## Part 4 – Run the CRM installer (5 minutes)

1. In your browser open `https://YOUR-STATIC-IP/install.php`.
2. The browser warns that the connection is not private. That is the **temporary** self-signed
   certificate (Part 5 replaces it). Click **Advanced → Proceed**.
3. All server checks should be green ✓.
4. Fill in:
   - **Database host** `localhost`, **port** `3306`, **name** `gymcrm`, **user** `gymcrm`,
     **password** from `/root/crm-db-credentials.txt`
   - **CRM address** `https://YOUR-STATIC-IP` (changed automatically in Part 5)
   - Company name and state, and the first **Super Admin** name, e-mail and a strong password
5. Install. The installer creates the 48 tables, writes `crm_app/config/config.php` **on the server
   only** (never in GitHub), and creates the Super Admin.
6. It may say it could not delete `install.php`. That is expected: the server blocks
   `install.php` automatically once the CRM is installed, and the file stays in Git.
7. Sign in and complete **Settings → Company**.

The reminder cron job, session cleanup and nightly database backup were already set up
by the script. Nothing to add in any control panel.

## Part 5 – Your domain and real HTTPS (when you have a domain)

1. At your domain's DNS provider, add an **A record**: name `crm` (or whatever you like),
   value = the static IP. Wait 5–30 minutes.
2. In the browser SSH terminal:

   ```bash
   sudo bash /var/www/crm/deploy/aws-lightsail/enable-https.sh crm.yourdomain.com you@yourdomain.com
   ```

   It checks the DNS, gets a free Let's Encrypt certificate (running it means you accept the
   Let's Encrypt Subscriber Agreement), turns on the HTTP→HTTPS redirect and updates the CRM
   address in `config.php`. Renewal is automatic.
3. Open `https://crm.yourdomain.com`.

## Part 6 – E-mail (quotations, invoices, password resets)

AWS blocks outgoing port 25, so PHP `mail()` will not deliver. Use SMTP:

1. **Amazon SES** (Sydney) → **Identities** → verify your domain (add the DNS records it shows).
2. Request **production access** (new SES accounts can only send to verified addresses).
3. **SMTP settings** → **Create SMTP credentials**.
4. In the CRM: **Settings → E-mail** → SMTP host `email-smtp.ap-southeast-2.amazonaws.com`,
   port `587`, TLS, and the SMTP username/password. Type them into the CRM only, never into a file in Git.

## Part 7 – WhatsApp and Meta Lead Ads

These need the public HTTPS address from Part 5. Follow
[WHATSAPP-SETUP.md](WHATSAPP-SETUP.md) and use `https://crm.yourdomain.com` wherever it asks
for your CRM URL or webhook URL.

---

## Everyday: shipping changes to the server

1. On your PC (see [GIT-WORKFLOW.md](GIT-WORKFLOW.md)): commit and `git push origin main`.
2. In the Lightsail browser SSH terminal:

   ```bash
   sudo gymcrm-update
   ```

   It shows what changed and fast-forwards the server to GitHub. If anyone edited files directly
   on the server it stops without changing anything. Your data (database, uploads, `config.php`,
   logs) is never touched.

Never edit code directly on the server; it would block the next update.

## Backups and restore

| What | Where | Kept |
|---|---|---|
| Whole server (code, uploads, database) | Lightsail automatic snapshots | 7 days (Lightsail default) |
| Database only | `/var/backups/gymcrm/gymcrm-YYYY-MM-DD.sql.gz` (02:30 every night) | 14 days |
| Code | GitHub | Forever |

Restore the database from a nightly dump (this **replaces** the current data, so take a fresh
backup first):

```bash
sudo gymcrm-db-backup
gunzip -c /var/backups/gymcrm/gymcrm-YYYY-MM-DD.sql.gz | sudo mysql gymcrm
```

To restore everything, create a new instance from a snapshot (instance → **Snapshots** tab).

## Where things are on the server

| Path | What |
|---|---|
| `/var/www/crm` | Git clone of this repository (owner `ubuntu`, group `www-data`) |
| `/var/www/crm/public_html` | Web root |
| `/var/www/crm/crm_app/config/config.php` | Real configuration with secrets, created by the installer (not in Git) |
| `/var/www/crm/crm_app/storage/` | Logs, sessions, private uploads, CRM backups |
| `/root/crm-db-credentials.txt` | MySQL password for the CRM (root only) |
| `/var/backups/gymcrm/` | Nightly database dumps |
| `/var/log/crm-setup.log` | Output of the setup script |
| `/etc/cron.d/gymcrm` | Reminder cron (every 5 min), session cleanup, nightly backup |
| `/etc/apache2/sites-available/gymcrm.conf` | Web site (HTTP + HTTPS) |
| `/var/log/apache2/gymcrm-error.log` | Web server errors |

## Troubleshooting

| Problem | Check |
|---|---|
| Page does not open at all | Lightsail firewall has HTTP 80 and HTTPS 443; `systemctl status apache2` |
| "Application folder crm_app not found" | Setup did not finish: `sudo tail -n 50 /var/log/crm-setup.log` |
| 500 error | `sudo tail -n 50 /var/log/apache2/gymcrm-error.log` and `crm_app/storage/logs/` |
| Reminders not sent | `sudo tail /var/www/crm/crm_app/storage/logs/cron.log`; CRM **Settings → System status** |
| `gymcrm-update` refuses to run | Files were edited on the server: it lists them. Ask before discarding them. |
| Certificate step fails | DNS A record must point to the static IP: `getent hosts crm.yourdomain.com` |
| Server feels slow | Lightsail **Metrics** tab; consider the 4 GB plan |

## Later, if the CRM grows

- **Managed database:** move MySQL to a Lightsail managed database or Amazon RDS (automatic
  backups, patching). The CRM only needs new database details in `config.php`.
- **Automatic deployments:** a GitHub Actions workflow using AWS OIDC (no stored AWS keys)
  can run the update for you on every push.
- **More than one server:** sessions and uploads are stored on the server's disk, so running
  several servers behind a load balancer needs code changes first.
