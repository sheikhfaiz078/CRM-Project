# Troubleshooting (Avon Fitness CRM v1.2.0)

Start with **Settings → System status** (server checks + scheduled jobs) and the logs in `crm_app/storage/logs/` (`php-error.log`, `app-YYYY-MM.log`).

## Leads and assignment

| Symptom | Cause / fix |
|---|---|
| New leads stay **unassigned** | Settings → Leads & assignment: *New lead assignment* must be *Automatic round-robin*, and at least one person ticked *Gets leads*, not *Paused*, under their daily limit. If a source is sent to one team, that team must have ticked people. |
| One executive gets no leads | They are paused, inactive, reached their daily limit, or not ticked *Gets leads*. |
| A manager cannot see a lead | Managers see only their own team. Check the owner's **Reports to** chain (Sales Team). |
| "You can assign leads only to members of your own team" | The chosen person is outside the user's reporting tree. Ask an admin, or fix **Reports to**. |
| Team leader sees nothing | Their executives' **Reports to** must be the team leader. |

## First-call deadline

| Symptom | Cause / fix |
|---|---|
| No "First call due" on a lead | The lead has no owner, is Won / Lost, or was created before the upgrade more than 7 days ago. Assigning it (again) starts a deadline. |
| Lead shows overdue although the executive called | The call was logged as a note, not as **Call** with an outcome. Activity → type *Call* → choose what happened → Add. |
| No escalation after the deadline | The `sla` job is not running (System status → Scheduled jobs). Check the cron line. |
| Escalation but no WhatsApp | The team leader / manager has no number or alerts off (WhatsApp → Setup → Team WhatsApp alerts), WhatsApp is not connected, or the template is not approved. See WhatsApp → Team alerts for the reason on each alert. |

## Meta Lead Ads

| Symptom | Cause / fix |
|---|---|
| Meta says "The URL couldn't be validated" | *Accept leads from Meta* must be on and saved; verify token in Meta must equal the CRM's; SSL must be active; URL exactly `https://crm.avonfitnessmaharashtra.in/hooks/meta`. |
| Test lead never appears | Meta app → Webhooks → Page → `leadgen` subscribed? CRM Setup → **Subscribe to lead webhooks** done (page shows *Subscribed*)? Lead Access Manager allows the app? Check Meta Lead Ads → Integration log for `webhook denied` (wrong App Secret). |
| Integration log: "Bad signature" | The App Secret in the CRM is not the app's current secret (it changes if reset in Meta). Save the new one. |
| Lead stuck *Waiting* with "code 190" | Token expired or revoked. Generate a new system-user token, save, **Test connection**, then **Retry failed**. |
| "code 10" / "code 200" permission errors | Token lacks `leads_retrieval` / `pages_manage_metadata`, or the app needs Advanced Access / Lead Access Manager permission. |
| Failed: "has no phone number" | The form has no phone question, or it is mapped to another field. Map it to *Mobile number* (Setup → Map fields) and **Retry**. |
| Campaign names empty | The token lacks `ads_read`; ids are still stored on the lead. |
| Leads arrive with a delay of minutes | The server cannot finish the reply early, so the cron imports them; make sure the cron runs every minute. |

## WhatsApp alerts

| Symptom | Cause / fix |
|---|---|
| Team alert "WhatsApp Cloud API is not connected" | WhatsApp → Setup: token and phone number id saved and tested. |
| "Template avon_first_call_overdue is not approved by Meta yet" | WhatsApp → Templates → Sync from Meta; wait for approval. Alerts wait in the queue meanwhile. |
| Status stays *Sent*, never *Delivered* | The WhatsApp webhook is not configured, or the App Secret is missing (webhook refused – see Settings → Integrations → Recent events). |
| `(#131026) Message undeliverable` | The recipient's number is not on WhatsApp or the number format is wrong (use the 10-digit Indian mobile). |

## Cron / jobs

| Symptom | Cause / fix |
|---|---|
| System status: "not running on time" | Cron line missing or wrong path. Copy the command from System status into hPanel → Cron Jobs. |
| Job result `skipped` | A previous run was still busy (normal occasionally). If it repeats for a long time, a stale lock: delete files in `crm_app/storage/locks/` (safe; they are recreated). |
| Job result `failed` | The error is shown next to it and in `app-YYYY-MM.log`. |

## General

| Symptom | Cause / fix |
|---|---|
| "Session expired" when saving | The page was open for a long time or you signed in elsewhere. Reload and save again. |
| 404 on every page except the home page | `public_html/.htaccess` missing. |
| Blank page / 500 | `crm_app/storage/logs/php-error.log`; often a missing PHP extension (System status). |
| After uploading new files nothing changed | Browser cache: hard refresh (Ctrl+F5). CSS / JS file names carry their modification time, so a normal reload usually suffices. |
