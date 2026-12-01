# WhatsApp setup – first-call overdue alerts (Avon Fitness CRM v1.2.0)

This page covers what v1.2.0 adds: WhatsApp alerts to **team leaders and managers** when a lead has no recorded first call within 24 hours. Connecting the number, the inbox, customer automations and templates in general are described in [WHATSAPP-SETUP.md](WHATSAPP-SETUP.md) (same official **WhatsApp Business Platform Cloud API**, nothing unofficial).

## Settings and where they live

| Required setting | Where in the CRM |
|---|---|
| WhatsApp Business Account ID | WhatsApp → Setup → step 1 |
| Phone Number ID | WhatsApp → Setup → step 1 |
| Access token (system user, never expires) | WhatsApp → Setup → step 1 (stored encrypted, never shown in full) |
| Graph API version | WhatsApp → Setup → Behaviour → *Graph API version* (empty = default v23.0) |
| Webhook verify token | WhatsApp → Setup → step 2 |
| App Secret | WhatsApp → Setup → step 1. **Required**: without it the CRM refuses webhook calls (delivery ticks and replies), because unsigned calls could be forged. |
| Approved message template | WhatsApp → Templates: `avon_first_call_overdue` must show *Approved* |
| Manager and Team Leader WhatsApp numbers | WhatsApp → Setup → **Team WhatsApp alerts**: each person's mobile number and *alerts on* (stored on the user, never hard-coded) |
| Who reports to whom | Sales Team → user → **Reports to** (Executive → Team Leader → Manager) |
| Admins get every alert too | Settings → Leads & assignment → *Also alert admins (global alerts)* |

## The template

Name: `avon_first_call_overdue` · Category: **Utility** · Language: English (`en`)

```
AVON FITNESS CRM – FIRST CALL OVERDUE
Dear {{1}},
A customer enquiry has not received a recorded first-call attempt within 24 hours.
Lead ID: {{2}}
Customer: {{3}}
Customer Number: {{4}}
Product: {{5}}
Executive: {{6}}
Team Leader: {{7}}
Assigned Date: {{8}}
Overdue Duration: {{9}}
Please follow up with the responsible executive immediately.
AVON FITNESS MAHARASHTRA.
```

| Variable | Filled with | Example |
|---|---|---|
| {{1}} | first name of the person receiving the alert | Tara |
| {{2}} | lead code | LD-000125 |
| {{3}} | customer name | Rohit Kale |
| {{4}} | customer mobile | 9812345671 |
| {{5}} | product interest (catalogue), else the requirement, else "Not specified" | Commercial Treadmill T9 |
| {{6}} | executive who owns the lead | Arun Patil |
| {{7}} | that executive's team leader | Tara Shinde |
| {{8}} | when the lead was assigned | 01 Dec 2026, 10:15 AM |
| {{9}} | how late, and since when | 3 hours overdue (assigned 27 hours ago) |

**Submit it to Meta**: WhatsApp → Templates → **Submit ready-made templates** (it is included with example values for Meta's review), or create it in WhatsApp Manager with exactly this name, then **Sync from Meta** in the CRM. Meta reviews templates, usually within minutes to a day. Until it shows *Approved*, alerts wait in the queue (they are not sent with an unapproved template and are not lost).

The text says "within 24 hours". If you change the deadline in Settings → Leads & assignment, create a template with matching wording.

## Who receives an alert

When a lead passes its first-call deadline with no call recorded:

1. The lead is marked **First call overdue** (lead page, dashboards, Leads → filter *first call overdue*).
2. Everyone above the executive in the reporting line who leads people — their **team leader** and **manager** — gets a CRM notification and, if they have a number and alerts on, the WhatsApp template.
3. Admins are added only when *global alerts* is switched on (or if the executive reports to nobody).
4. Managers of other teams are never alerted.
5. Every alert is recorded in the lead's timeline and in `lead_escalations`; a lead is escalated once per assignment.

A failed WhatsApp message never stops the escalation: the CRM notification and the overdue status are recorded first; the WhatsApp message is queued separately.

## Delivery history and retries

**WhatsApp → Team alerts** lists every alert: queued time, recipient, lead, template, status (*Waiting / Sent / Failed*), Meta delivery status (*Sent / Delivered / Read / Failed*, from the webhook), message id, Meta's error message, and the number of tries.

- If sending fails (Meta error, network, WhatsApp not connected, template not approved), it is retried after 1, 5, 15 and 60 minutes; after 5 tries it shows *Failed* with the reason.
- **Retry** (one alert) or **Retry all failed** puts them back in the queue; the every-minute cron sends them.
- Each send attempt is also stored in the WhatsApp message log with Meta's response.

## Test

1. Make sure the template is *Approved* and your own number is set on a test team leader user with alerts on.
2. Settings → Leads & assignment → first call within **1** hour (temporarily).
3. Create a test lead assigned to an executive who reports to that team leader. Do not record a call.
4. After about an hour (plus up to 5 minutes for the cron), the team leader's phone receives the alert; **WhatsApp → Team alerts** shows *Sent* then *Delivered* / *Read*.
5. Set the deadline back to **24** hours.

Verified on the local test copy: alert queueing for team leader and manager only, all 9 variables, retries and back-off, failure recording, *Retry*, delivery-status updates from a signed webhook (sent → delivered → read) and refusal of unsigned webhook calls. **Not yet verified**: a real message through your WhatsApp Business number (needs the live connection and the approved template).
