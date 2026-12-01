# Database rollback guide (v1.2.0 → v1.1.x)

The v1.2.0 upgrade (schema versions 8 and 9) only **adds** tables, columns and rows. It deletes nothing except six "view all" permissions of the Sales Manager role (so managers see their own team). That makes rollback simple and safe.

Always start by downloading a fresh backup of the current state (files + database), even when rolling back.

## Option A – Roll back the code only (recommended)

Keeps every lead, call log and Meta import received since the upgrade.

1. Restore the previous `public_html/` and `crm_app/` from the file backup taken before the upgrade. Keep the current `crm_app/config/config.php` (same keys), `crm_app/storage/` and `public_html/uploads/`.
2. Put back the old cron line (`crm_app/cron/reminders.php` every 5 minutes) and remove `run-job.php due`.
3. The old code ignores the new tables and columns. Two behaviours return to the old way automatically: assignment uses the old global round-robin, and nothing creates first-call deadlines.
4. Give managers back their "see everything" access, if you want the old behaviour (phpMyAdmin → SQL):

```sql
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
  ON p.slug IN ('leads.view_all','customers.view_all','quotations.view_all','orders.view_all','followups.view_all','tasks.view_all')
WHERE r.slug = 'sales_manager';
```

5. Team Leader users: the old code does not know this role's dashboard. Change those users to *Sales Executive* or *Sales Manager* in Sales Team (their leads stay assigned to them).
6. Meta Lead Ads: the old code imports Meta leads only if you re-enter the old-style credentials in Settings → Integrations. Leads already imported stay in Leads.

Do **not** set `schema_version` back to 7: if v1.2.0 is uploaded again later, the CRM would re-run the (harmless, idempotent) upgrade steps, but there is no need.

## Option B – Restore the full database backup

Only if the upgrade damaged data (it is not expected to). **Everything entered after the backup is lost** (new leads, calls, quotations, invoices, payments), so export the current database first and compare.

1. Put the site in maintenance: rename `public_html/index.php` to `index.php.off` (or switch off the website in hPanel).
2. phpMyAdmin → current database → **Export** everything (keep this file).
3. phpMyAdmin → **Import** the pre-upgrade backup into a **new, empty** database first and check it.
4. Point `crm_app/config/config.php` (`db.name`, `db.user`) to that database, restore the old files (Option A, steps 1–2), rename `index.php.off` back.
5. Re-enter any records created after the backup from the export in step 2 (manually; do not import the whole export over the restored database).

## Optional clean-up after a permanent rollback

Not required: the new tables are unused by the old code and take little space. Remove them only after you are certain you will not return to v1.2.0, and only after a backup. These statements delete the data in them (call logs, deadlines, alert history, Meta import history):

```sql
-- PERMANENT. Back up first. Run only if you are abandoning v1.2.0 for good.
-- DROP TABLE lead_escalations, lead_first_call_sla, lead_call_logs, whatsapp_notification_queue,
--            meta_webhook_events, meta_lead_imports, meta_pages, meta_lead_forms, meta_field_mappings,
--            round_robin_counters, cron_execution_logs;
-- ALTER TABLE leads DROP FOREIGN KEY fk_leads_product_interest, DROP COLUMN product_interest_id;
-- ALTER TABLE users DROP COLUMN lead_paused, DROP COLUMN daily_lead_limit;
```

They are commented out on purpose: never run them as part of an ordinary upgrade or rollback.
