# Hostinger cron setup (Avon Fitness CRM v1.2.0)

Hostinger shared hosting has no permanent background worker, so everything that must happen "later" waits in MySQL tables and is done by one scheduled PHP script:

| Job | Runs every | What it does |
|---|---|---|
| `lead-queue` | 1 min | imports Facebook / Instagram leads waiting in the queue |
| `notifications` | 1 min | sends queued WhatsApp alerts (retries after 1, 5, 15, 60 min) |
| `sla` | 5 min | marks leads whose first call is overdue and alerts team leader + manager |
| `reminders` | 5 min | follow-up reminders, quotation expiry, overdue invoices, WhatsApp automations |
| `retry` | 5 min | gives Meta leads that failed to import another chance (every 6 h, up to 10 tries) |
| `meta-reconcile` | 30 min | asks Meta for leads the webhook may have missed |
| `daily` | daily | health check (tells admins about failures) and clean-up of old logs |

`run-job.php due` checks the clock and runs only the jobs that are due, so **one cron line every minute** is all you need.

## 1. Add the cron job

1. hPanel → **Advanced → Cron Jobs**.
2. **Type**: *Custom*. **Command to run**:
   ```
   /usr/bin/php /home/u123456789/domains/crm.avonfitnessmaharashtra.in/crm_app/cron/run-job.php due
   ```
   Replace `u123456789`. **CRM → Settings → System status → Scheduled jobs** shows this command with the correct path for your account; copy it from there.
3. **Schedule**: every minute — minute `*`, hour `*`, day `*`, month `*`, weekday `*` (`* * * * *`).
4. **Save**.
5. Wait two minutes, then open **Settings → System status**: every job should show a recent *Last run* with result `ok`.

If hPanel shows a different PHP path in its own example (for example `/usr/bin/php8.3`), use that.

## 2. If one-minute scheduling is not allowed

Use the same command every 5 minutes (`*/5 * * * *`). Everything still runs; the only effect is latency:

- new Meta leads appear up to 5 minutes after submission (unless the server allows the instant import right after the webhook — Settings → System status → *Instant Meta import after webhook*);
- WhatsApp alerts go out up to 5 minutes after they are queued.

The first-call deadline itself is unaffected (it is checked every 5 minutes either way).

## 3. If only URL cron is possible (last resort)

```
https://crm.avonfitnessmaharashtra.in/cron.php?key=YOUR_CRON_KEY
```

`cron_key` is in `crm_app/config/config.php` (at least 16 characters). Call it every minute or every 5 minutes from hPanel or an external cron service. Prefer the command-line cron: a URL with a key can leak through logs.

## 4. Running one job by hand (SSH, if your plan has it)

```
php ~/domains/crm.avonfitnessmaharashtra.in/crm_app/cron/run-job.php list      # list the jobs
php ~/domains/crm.avonfitnessmaharashtra.in/crm_app/cron/run-job.php sla       # run one now
```

Named shortcuts exist for the same jobs: `process-lead-queue.php`, `process-notifications.php`, `monitor-first-call-sla.php`, `retry-failed-messages.php`, `reconcile-meta-leads.php`. Use them only if you prefer separate cron lines; do not combine them with `run-job.php due` (double runs are harmless but pointless).

## 5. Safety built in

- **Command line only**: every script in `crm_app/cron/` refuses web requests (HTTP 403), and `crm_app/` is outside `public_html`.
- **No double runs**: each job takes its own lock file in `crm_app/storage/locks/`; a second copy started while the first is still busy exits and is logged as `skipped`.
- **Run log**: every run is a row in `cron_execution_logs` (start, end, result, summary, error), visible in Settings → System status.
- **Nothing is lost**: leads and alerts stay in their queue tables until processed successfully; a server restart mid-run only means the next run picks them up again (an event stuck in "processing" for 15 minutes goes back to the queue).
- **Idempotent**: a Meta lead is imported once (primary key on Meta's lead id); an alert is sent once (unique dedupe key); an overdue lead is escalated once.
- **Failures are visible**: failed runs are logged to `crm_app/storage/logs/app-YYYY-MM.log`, and the daily job notifies admins in the CRM when something needs attention.

## 6. Old cron line

Installations before v1.2.0 used `crm_app/cron/reminders.php` every 5 minutes. It still works, but `run-job.php due` already includes it: replace the old line with the new one.
