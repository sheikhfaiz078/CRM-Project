# Development status – Avon Fitness CRM v1.2.0 (Hostinger PHP + MySQL)

Date: 2026-12-01 · Branch: `release/avon-crm` · **Not committed and not deployed yet** (waiting for approval).
Plan and gap analysis: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

The existing PHP CRM was upgraded, not rebuilt: same framework-free PHP 8, PDO, Bootstrap; existing modules, data and documents untouched. Database schema 7 → 9, additive only.

## What was built

| Area | Status | Notes |
|---|---|---|
| Hierarchy Admin → Manager → Team Leader → Executive | Done, tested | New *Team Leader* role. Visibility follows **Reports to** at any depth, enforced in SQL for leads, customers, quotations, orders, follow-ups, tasks, team pages, WhatsApp alerts. Managers no longer see other teams. Assignment only within your team (single, bulk, edit, create). |
| One round-robin engine for every source | Done, tested | Website, QR, Facebook, Instagram, WhatsApp, manual, CSV import, API all call `Distribution::next()`. Fixed order, skips inactive / paused / at daily limit, optional per-source team pool, counter row locked in MySQL, deadlock retry, history in `lead_assignments`, manual override. |
| Call outcomes (attempt vs conversation) | Done, tested | Lead → Activity → *Call* + outcome. Stored in `lead_call_logs`; status moves to Contact Attempted / Contacted. The CRM records what the executive logs; it does not verify phone calls. |
| 24-hour first-call SLA + escalation | Done, tested | Starts on every assignment; any recorded attempt stops it; overdue → marked, team leader + manager alerted in CRM and WhatsApp (admins optional), timeline + `lead_escalations`, once per assignment. Reassignment: new deadline (policy *restart* / *keep*). Hours configurable. |
| WhatsApp overdue alerts | Done, tested locally; **live send not verified** | Template `avon_first_call_overdue` (exact text, 9 variables) in the ready-made set; queue with dedupe, back-off retries, failure reasons, delivery status from the webhook, Team alerts page, retry buttons. |
| Meta Lead Ads | Done, tested locally with a simulated Graph API; **live connection not verified** | Signed webhook → queue → fast reply → Graph API fetch → per-form mapping → product match → FB / IG source → same duplicate rules and round-robin → idempotent import. Retries, reconciliation, dashboard with filters / errors / retry, setup page with Test connection, Fetch Pages, Sync forms, Subscribe, Test lead retrieval, logs, Disconnect. |
| Background jobs for shared hosting | Done, tested (Docker PHP CLI) | One cron line `run-job.php due`; per-job locks, run log, health check, named scripts for each job. |
| Role dashboards | Done, tested | Admin (lead totals by source, unassigned, executives, overdue first calls, WhatsApp / Meta / cron status), Manager, Team Leader, Executive (only the three action cards + call list). |
| Settings | Done | Lead distribution (pool, pause, daily limit, source → team), first-call hours / reassignment policy / global alerts, Meta setup, WhatsApp Graph version, System status with extensions and job health. |
| Docs | Done | HOSTINGER_DEPLOYMENT_GUIDE, DATABASE_MIGRATION.sql, DATABASE_ROLLBACK_GUIDE, META_LEAD_ADS_SETUP, WHATSAPP_SETUP, HOSTINGER_CRON_SETUP, SECURITY_CHECKLIST, TROUBLESHOOTING, this file. |

## Tests (local Hostinger-like copy: Docker `php:8.3-apache` + MariaDB 10.11)

Automated: `php crm_app/tests/run.php --confirm-test-db` → **107 passed, 0 failed** (all inside one transaction, rolled back) and `--concurrency` → **4 passed, 0 failed**.

| # | Required test | Result | How |
|---|---|---|---|
| 1 | Existing login | Pass | Signed in / out as admin, manager, team leader, executive in the browser |
| 2 | Existing lead management | Pass | Crawl of 45 pages × 4 roles: no PHP errors; lead view, call log, assign, bulk assign, transfers |
| 3 | Website enquiry | Pass | 4 real HTTP posts to `/hooks/lead` → round-robin Arun → Pooja → Ravi → Arun, deadline started; wrong API key → 401 |
| 4 | QR enquiry | Pass | Real form GET + POST on `/q/CODE` → lead with source QR Code, assigned, deadline started |
| 5 | Facebook Lead Ads import | Pass (simulated Graph API) | mapping, source, ids, campaign, round-robin, SLA |
| 6 | Instagram Lead Ads import | Pass (simulated Graph API) | platform `ig` → Instagram Ads, first + last name |
| 7 | Meta webhook verification | Pass | real HTTP: right token → challenge echoed; wrong token → 403 |
| 8 | Meta webhook signature | Pass | real HTTP: unsigned → 401, wrong secret → 401, valid → 200 |
| 9 | Duplicate Meta webhook | Pass | real HTTP resend → `queued: 0`; import keyed on Meta lead id; repeat enquiry linked |
| 10 | Automatic round-robin | Pass | strict rotation, skips paused / inactive / daily limit, team pools |
| 11 | Simultaneous assignment | Pass | 2 processes × 60 assignments → exactly 40 / 40 / 40, counter = 120 (found and fixed a first-use deadlock) |
| 12 | Manager / Team Leader permissions | Pass | SQL scope tests + browser: other team's lead / customer / quotation / profile → 404, assigning outside team → refused |
| 13 | 24-hour SLA monitoring | Pass | overdue marking, escalation once, reassignment policies, late call closes it; cron job run on real data |
| 14 | WhatsApp manager notification | Pass up to the send (queued for team leader + manager with 9 variables); **real send not verified** (no connected number / approved template) |
| 15 | WhatsApp delivery status updates | Pass | signed status webhook sent → delivered → read shown on Team alerts; unsigned → 401 |
| 16 | Failed notification retry | Pass | back-off 1 / 5 / 15 / 60 min, failed after 5, Retry, exceptions caught |
| 17 | Hostinger cron execution | Pass on PHP CLI in Docker (`run-job.php due` runs all 7 jobs, locks, log, no double run); **not yet run on Hostinger** |
| 18 | Existing quotations | Pass | new quotation as executive: 2 × ₹1,85,000 + 18 % GST = ₹4,36,600; visible to owner, team leader, manager only |
| 19 | Existing invoices | Pass | invoices, proformas, credit notes, orders, quotations, customers, products byte-identical (CHECKSUM) to the pre-upgrade backup |
| 20 | Mobile | Pass | 375 px: dashboard, Meta pages, Team alerts, settings, lead page, leads list, team – no sideways scrolling |

Migration: `DATABASE_MIGRATION.sql` applied twice to a copy of the pre-upgrade backup → schema identical to the automatic upgrade for all 13 affected tables.

## Not verified (needs the real accounts on the live site)

- Meta: a live connection with the real app, Page, token, forms, and a lead from Meta's Lead Ads Testing Tool. The CRM shows "Connected" only after a successful *Test connection*.
- WhatsApp: a real `avon_first_call_overdue` message (template approval by Meta + connected number).
- Hostinger: cron on the real plan (1-minute availability), `fastcgi_finish_request` / `litespeed_finish_request` availability, PHP extensions — visible in Settings → System status after upload.

## Decisions and deviations

1. **Times are stored in India time** (as before), not UTC. Changing every stored date of a live database is risky and gains nothing for a single-time-zone business. The database session uses the app's time zone, so all comparisons are consistent.
2. **"Connect Meta"** is the token-based setup (system-user token + buttons), not a Facebook Login pop-up: the pop-up needs Meta app review as a Tech Provider. Same features.
3. Existing tables were reused where possible: `lead_assignments` (assignment history), `integration_logs` (integration errors), `whatsapp_messages` (delivery log), `company_settings` (distribution settings). New tables: `round_robin_counters`, `lead_call_logs`, `lead_first_call_sla`, `lead_escalations`, `whatsapp_notification_queue`, `meta_webhook_events`, `meta_lead_imports`, `meta_pages`, `meta_lead_forms`, `meta_field_mappings`, `cron_execution_logs`.
4. On upgrade, leads created in the last 7 days that are still *New* and never called get a fresh 24-hour deadline from upgrade time; older leads get none (avoids an alert flood at go-live).
5. The template text says "24 hours"; a different deadline needs a template with matching wording.
6. Also fixed while testing: HTTP status 419 ("session expired") became a 500 on Apache → now 403 with the same message; the dashboard's custom date fields showed even when hidden; the transfers filter listed all staff instead of the user's team.
7. Webhook signatures are now required for WhatsApp too (before, a missing App Secret meant unsigned calls were accepted).

## Files in this upgrade

New PHP:
- `crm_app/services/Distribution.php`, `FirstCallSla.php`, `NotificationQueue.php`, `MetaLeads.php`, `Jobs.php`, `RoleDashboard.php`
- `crm_app/modules/meta/controller.php`, `views/index.php`, `views/setup.php`, `views/_event.php`, `views/_mapping.php`
- `crm_app/modules/dashboard/views/_focus.php`, `views/executive.php`
- `crm_app/modules/whatsapp/views/alerts.php`
- `crm_app/cron/run-job.php`, `process-lead-queue.php`, `process-notifications.php`, `monitor-first-call-sla.php`, `retry-failed-messages.php`, `reconcile-meta-leads.php`
- `crm_app/tests/run.php`, `lib.php`, `concurrency.php`, `test_10_distribution.php`, `test_20_hierarchy.php`, `test_30_sla.php`, `test_40_notification_queue.php`, `test_50_meta.php` (CLI only; leave them out of the production upload)

Modified PHP:
- `crm_app/bootstrap.php` (version 1.2.0), `core/Auth.php` (`cliAs` for CLI), `core/DB.php` (`txRetry`, `inTransaction`), `core/helpers.php` (team-scoped `sales_users`, SLA icon, 419 → 403)
- `crm_app/services/Scope.php`, `LeadService.php`, `Migrator.php` (v8, v9), `WaPresets.php`, `WhatsApp.php`
- `crm_app/modules/leads/controller.php`, `views/view.php`; `hooks/controller.php`; `settings/controller.php`, `views/leads.php`, `views/integrations.php`, `views/system.php`; `team/controller.php`; `whatsapp/controller.php`, `views/_tabs.php`, `views/setup.php`; `dashboard/controller.php`, `views/index.php`
- `crm_app/views/partials/sidebar.php`, `crm_app/cron/reminders.php` (comment only), `public_html/cron.php`

Other: `public_html/assets/css/avon.css`, `public_html/assets/js/app.js`, the docs listed above.

Earlier, still-uncommitted work on the same branch (the Hostinger conversion: pricing rules, QR codes, proforma / credit notes, Avon branding) is unchanged by this upgrade.

## Backups taken before the upgrade

- `D:\CRM-Backups\php-crm-before-v8-20261201-0513.tar.gz` (code, without `config.php`)
- `D:\CRM-Backups\local-test-db-before-v8.sql` (local test database)

## Next steps (each needs your approval)

1. Commit and push this work to `release/avon-crm`.
2. Build the Hostinger upload ZIP (without tests, logs, `config.php`).
3. Back up the live site and database, upload, let it upgrade, set the cron line.
4. Connect Meta and WhatsApp with your accounts and run the production tests in HOSTINGER_DEPLOYMENT_GUIDE.md §19.
