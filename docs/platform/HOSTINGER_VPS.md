# Going live on a Hostinger VPS (crm.avonfitnessmaharashtra.in)

The CRM needs PostgreSQL and two Node.js services (API and web app). Hostinger's shared, cloud and
"Web App" hosting offer neither PostgreSQL nor more than one process, so the CRM runs on a **VPS**
with Docker. Everything lives in `deploy/vps/`:

| File | Purpose |
|---|---|
| `docker-compose.yml` | PostgreSQL 16 (TLS, private network), migrations, API, web app, Caddy (HTTPS) |
| `Caddyfile` | HTTPS for the domain (free Let's Encrypt certificate, renewed automatically); `/api/*` to the API, the rest to the web app; API docs hidden |
| `setup-server.sh` | One-time server setup: packages, Docker, firewall, swap, code, random secrets, database certificates, start, first organisation, daily backup |
| `update.sh` | Back up, pull the latest commit, rebuild, migrate, restart |
| `backup.sh` | Daily `pg_dump` to `/var/backups/avon-crm`, kept 14 days |
| `postgres-tls.sh` | Starts PostgreSQL with its TLS certificate |

Secrets (`.env`, `secrets/`) are created on the server, readable by root only, and never committed.

## 1. Buy the VPS (you)

hPanel, VPS: **KVM 2** (2 vCPU, 8 GB RAM, 100 GB disk) is enough; KVM 1 (4 GB) works but builds slowly.
Choose **Ubuntu 24.04** (plain OS, no control panel) and a data centre in **India** if offered (lowest
delay for Maharashtra). Set a strong root password in hPanel or add an SSH key; never share it in chat.

## 2. Point the domain at the VPS (DNS)

hPanel, Domains, `avonfitnessmaharashtra.in`, DNS / Nameservers, add:

| Type | Name | Points to | TTL |
|---|---|---|---|
| A | `crm` | the VPS IPv4 address | 300 |

Check with `nslookup crm.avonfitnessmaharashtra.in` until it shows the VPS address.

## 3. Allow the domain in Amazon Cognito

Cognito console (Sydney), user pool `ap-southeast-2_OSBoh1X8Y`, App client, Login pages, Edit:

- Allowed callback URLs: add `https://crm.avonfitnessmaharashtra.in/auth/callback`
- Allowed sign-out URLs: add `https://crm.avonfitnessmaharashtra.in/sign-in`

Keep the `http://localhost:3000` entries for local development.

## 4. Install the CRM on the VPS

hPanel, VPS, **Browser terminal** (or SSH as root), run one command (one line):

```sh
curl -fsSL https://raw.githubusercontent.com/sheikhfaiz078/CRM-Project/release/avon-crm/deploy/vps/setup-server.sh | COGNITO_USER_POOL_ID=ap-southeast-2_OSBoh1X8Y COGNITO_CLIENT_ID=<app client id> COGNITO_DOMAIN=https://ap-southeast-2osboh1x8y.auth.ap-southeast-2.amazoncognito.com ORG_NAME="Avon Fitness Maharashtra" ORG_SLUG=avon-fitness ADMIN_EMAIL=<owner e-mail> ADMIN_NAME="<owner name>" bash -s crm.avonfitnessmaharashtra.in
```

The first build takes 5 to 15 minutes. When it ends, open https://crm.avonfitnessmaharashtra.in and sign
in with the administrator e-mail (Cognito account). The first sign-in links it to the CRM.

## 5. Day to day

| Task | Command (as root on the VPS) |
|---|---|
| Update to the latest code | `/opt/avon-crm/deploy/vps/update.sh` |
| Status | `cd /opt/avon-crm/deploy/vps && docker compose ps` |
| Logs | `docker compose logs -f api` (or `web`, `caddy`, `postgres`) |
| Backup now | `/opt/avon-crm/deploy/vps/backup.sh` |
| Restore a backup | see the top of `backup.sh` |

Also turn on Hostinger's weekly VPS snapshots in hPanel, and copy a backup off the server now and then.

## Before real customer data

The production readiness report (`PRODUCTION_READINESS.md`) still lists open items that apply here too:
real WhatsApp and e-mail delivery are not connected (B3), and the GST documents have not been reviewed
by a GST practitioner (B4). Uploaded files are stored in PostgreSQL on this server (no S3), so the daily
backup covers them.
