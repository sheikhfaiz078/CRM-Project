# Avon Fitness CRM: Hostinger upgrade plan (2026-12-01)

> **Status 2026-12-01:** implemented and tested locally; see [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md).

Scope: the PHP CRM in `crm_app/` + `public_html/` (the Hostinger edition). The Node.js platform in
`apps/` is not deployed and is not changed.

## 1. What exists (inspected)

| Area | State | Where |
|---|---|---|
| Stack | Core PHP 8.1+ (8.3 recommended), MySQL/MariaDB with PDO and prepared statements, Bootstrap 5, no framework, no Composer | `crm_app/core`, `crm_app/services` |
| Layout | `public_html/` is the web root; `crm_app/` sits next to it (outside the web root); `database/database.sql` schema with 48 tables; automatic versioned upgrades (`Migrator`, now v7) | `services/Migrator.php` |
| Login | Own login, `password_hash`, lockout after 5 failures, session fixation and user-agent binding, CSRF on every POST, idle timeout | `core/Auth.php` |
| Roles | Super Admin, Admin, Sales Manager, Sales Executive, Operations Manager, Accounts Manager; permission matrix; `users.reports_to` | `roles`, `permissions` |
| Record visibility | Two levels only: `*.view_all` or "assigned to / created by me". No team level | `services/Scope.php` |
| Leads | Full module, sources, statuses, duplicates, import/export, assignment history, bulk transfer with reason, transfer register | `modules/leads`, `services/LeadService.php` |
| Lead creation | One function for every source (manual, import, website API, QR, Meta, WhatsApp) | `LeadService::create` |
| Round-robin | One global pool (`users.in_round_robin`), last user kept in a setting; no team pools, pause or daily limit; not locked against simultaneous leads | `LeadService::nextRoundRobin` |
| Meta Lead Ads | Webhook with verify token and `X-Hub-Signature-256`; calls the Graph API inside the webhook (slow, no retry); fixed field names; dedupe by `external_ref = meta:<leadgen_id>` | `modules/hooks/controller.php` |
| WhatsApp | Official Cloud API: templates (synced to Meta, 14 presets), inbox, automations, team alerts to staff phones (`users.phone`, `users.wa_alerts`), delivery receipts by webhook, message log | `services/WhatsApp.php`, `WaAutomation.php`, `WaPresets.php` |
| Secrets | Integration settings encrypted (AES-256-GCM with `app_key`) in the `integrations` table; `config.php` outside the web root | `core/helpers.php` |
| Products, pricing, quotations, orders, invoices, proforma, credit/debit notes, payments, inventory, QR codes, reports | Built and tested (previous step) | |
| Cron | One runner every 5 minutes (follow-up reminders, overdue follow-ups, quote expiry, invoice overdue, WhatsApp steps); one lock; CLI script or keyed URL | `services/CronRunner.php`, `cron/reminders.php` |
| AWS | Only Lightsail deploy scripts (`deploy/aws-lightsail`) and the separate Node.js platform; the PHP app has no AWS dependency | |

## 2. Gaps and Hostinger incompatibilities

| # | Issue | Fix |
|---|---|---|
| G1 | Meta webhook calls the Graph API before answering; slow or failed calls make Meta retry and leads can be lost | Store the event, answer at once, process from a database queue by cron, retry with back-off |
| G2 | Graph API version fixed in code | Setting per integration |
| G3 | Fixed Meta field names (`full_name`, `phone_number`...) | Field mapping table per form, with sensible defaults |
| G4 | No Team Leader role; managers see everything (`leads.view_all`) | Team Leader role; visibility = own + everyone reporting to you (any depth) via `reports_to` |
| G5 | Round-robin not locked, global only | Counter rows in MySQL locked with `SELECT ... FOR UPDATE`; team pools; pause; daily limit; skip inactive |
| G6 | No first-call SLA or escalation | SLA row per assignment, cron checks every 5 minutes, escalation history, WhatsApp template `avon_first_call_overdue` |
| G7 | One 5-minute cron with one lock | Separate jobs with their own locks and a run log; 1-minute queue job where the plan allows |
| G8 | No persistent workers on shared hosting | Everything runs from database queues + cron; nothing needs a long-running process |
| G9 | Times are stored in India time (PHP and MySQL session set to the configured zone), not UTC | Kept as is: converting existing records is risky and every screen assumes it. Documented deviation. Meta times (UTC) are converted on import |
| G10 | Hostinger facts (PHP version, extensions, cron interval, SSH) can only be confirmed on the server | Settings → System status shows them; the deployment guide lists what to check |

Not needed on Hostinger: Node.js, Redis, Supervisor, Composer (no third-party PHP packages are used).

## 3. Plan (database upgrade v8, module by module)

1. **Hierarchy**: Team Leader role; Admin → Manager → Team Leader → Executive through `reports_to`; team visibility for leads, follow-ups, customers, quotations; managers lose `view_all`.
2. **One assignment engine**: `round_robin_counters` (per team pool), `users.lead_paused`, `users.daily_lead_limit`; every source goes through `LeadService::create`; assignment history kept; manual override by managers.
3. **Meta Lead Ads**: `meta_webhook_events` queue, `meta_lead_imports` (one row per Meta lead id, unique), `meta_field_mappings`; Graph API retrieval with retries; Settings page fields and buttons (test connection, fetch pages, sync forms, subscribe, test retrieval, logs); Meta dashboard; reconciliation job.
4. **First-call SLA**: `lead_call_logs` (attempted vs connected), `lead_first_call_sla`, `lead_escalations`; 24 hours default; first valid attempt stops it; reassignment starts a new SLA for the new owner.
5. **WhatsApp alerts**: template `avon_first_call_overdue`; `whatsapp_notification_queue` with retries; delivery status from the existing webhook; failures never stop escalation.
6. **Dashboards**: Admin, Manager, Team Leader, Executive (three cards).
7. **Cron**: `crm_app/cron/run-job.php <job>` with per-job locks and `cron_execution_logs`.
8. **Tests**: CLI test suite against a test database; browser checks; Hostinger guides.

Existing customers, leads, products, quotations and invoices are never deleted or rewritten; upgrades only add tables and columns.
