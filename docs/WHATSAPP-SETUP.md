# WhatsApp automation – setup guide

GymSales CRM uses the **official WhatsApp Business Platform (Cloud API)** from Meta. No unofficial tools, so your number is safe from bans.

## What you get

| Feature | What happens |
|---|---|
| **Connect with Facebook** | One button opens Facebook; pick your Business Manager and number; the CRM finishes the rest (token, number registration, webhook, templates). Manual token entry is also available. |
| **New-lead sequence** | Every new lead (website, Facebook / Instagram ads, manual, WhatsApp) gets a welcome message at once, then follow-ups on day 1, 3 and 7. It stops when the lead replies, sends STOP, or is marked won / lost. Imported lists are never messaged unless you allow it. |
| **Salesperson alerts** | The assigned salesperson gets the new lead on WhatsApp with a tap-to-call number and a link that opens the lead in the CRM. |
| **Call / demo reminders** | When a follow-up is booked: confirmation to the customer, a reminder to the customer 60 minutes before, and a reminder to the salesperson 15 minutes before (with number + CRM link). Rescheduling moves the reminders; completing or cancelling stops them. |
| **Morning summary** | Each salesperson gets today's follow-ups and overdue count at the time you choose. |
| **Quotations, orders, payments** | Quotation link when a quotation is marked sent, order updates when dispatched / delivered / installed, reminders for overdue invoices (stopped automatically once paid). |
| **Win-back** | Lost leads get one friendly message 30 days later. |
| **Customer self-service** | Customers type MENU (or hi) to see their latest quotation, order status, amount due, your catalogue, ask for a call back (books a follow-up for their salesperson) or talk to a person. |
| **Send from any record** | The WhatsApp button on leads, customers, quotations, orders, invoices and follow-ups sends from your business number: free text within 24 hours of the customer's last message, otherwise an approved template with the details pre-filled. "Open in WhatsApp Web" remains as a fallback. |
| **Shared inbox** | WhatsApp → Inbox shows every conversation, live, with unread counts. Salespeople see their own leads; admins see all. |
| **Your own flows** | WhatsApp → Automations → New automation: choose what starts it, add steps (wait, then send a template to the customer, WhatsApp the team, or notify in the CRM). |

## Before you start

1. A **Meta Business Manager** account (business.facebook.com) – the same one used for your Facebook ads is fine.
2. A **phone number for WhatsApp Business API**. It must not be active in the WhatsApp or WhatsApp Business *app* at the moment you register it (delete the app account on that number first, or use a new number).
3. In WhatsApp Manager → *Payment methods*, add a card. Meta charges per template message (marketing / utility); replies inside 24 hours of the customer's message are free. Check current Indian prices in WhatsApp Manager.
4. The CRM must open on **https** (Hostinger → SSL → Force HTTPS), because Meta only sends messages to https addresses.
5. Cron set up as in [HOSTINGER_CRON_SETUP.md](HOSTINGER_CRON_SETUP.md) (v1.2.0: `crm_app/cron/run-job.php due` every minute; older installs used `reminders.php` every 5 minutes).
   First-call overdue alerts to team leaders and managers: see [WHATSAPP_SETUP.md](WHATSAPP_SETUP.md).

## 1. Install the update

1. Hostinger → File Manager → open the folder that contains `public_html` and `crm_app` (usually `domains/yourdomain.com/`).
2. Upload `GymSalesCRM-v1.1.3-complete-update.zip` there → **Extract** → allow replacing files. Your settings (`crm_app/config/config.php`), uploads and data are not touched.
3. Open the CRM once. The database upgrades itself automatically (no phpMyAdmin step). **WhatsApp** now appears in the menu.

## 2. Connect your number (WhatsApp → Setup → step 1)

### Option A – Connect with Facebook

Needs a Meta app with Embedded Signup. One-time:

1. developers.facebook.com/apps → **Create app** → type *Business* → linked to your Business Manager → add the **WhatsApp** product.
2. App settings → Basic: copy **App ID** and **App secret**; add your CRM domain under *App domains*.
3. Add **Facebook Login for Business** → Configurations → *Create configuration* → variation **WhatsApp Embedded Signup** → copy the **Configuration ID**. Add your CRM setup page as an allowed domain / redirect URI.
4. In the CRM, save App ID, Configuration ID and App secret, then click **Connect with Facebook** and follow the window.

> Meta shows the Embedded Signup window only for apps that have completed business verification and app review (Tech Provider). If the window says the feature is unavailable, use Option B – it gives exactly the same features.

### Option B – Enter details manually (works for every account)

1. In your Meta app → WhatsApp → **API Setup**: add your business number, verify it by SMS, copy the **Phone number ID** and **WhatsApp Business Account ID**.
2. business.facebook.com → Settings → **System users** → add an *Admin* system user → *Assign assets*: your app (full control) and your WhatsApp account (full control) → **Generate token** with `whatsapp_business_messaging` and `whatsapp_business_management`, expiry **Never**.
3. In the CRM, paste the token, phone number ID, account ID (plus App ID and App secret, so the webhook is set up automatically and incoming messages are signature-checked) → **Save and test connection**.

## 3. Webhook (step 2)

If you entered the App ID and secret, click **Set up automatically**. Otherwise, in your Meta app → WhatsApp → **Configuration** → Webhook: paste the *Callback URL* and *Verify token* shown in the CRM, click *Verify and save*, then subscribe to the **messages** field.

Check: send "hi" to your business number from your phone. It appears in WhatsApp → Inbox and the menu replies.

## 4. Templates (WhatsApp → Templates)

Business-started messages need Meta-approved templates. Click **Submit ready-made templates** – 14 templates written for gym-equipment sales are sent for approval (usually minutes, at most 24 hours). Click **Sync from Meta** to refresh their status. A rejected template shows Meta's reason; you can create your own with **New template**.

## 5. Automations (WhatsApp → Automations)

Click **Welcome every new lead**: every new lead (manual, quick lead, website, Facebook / Instagram ads, WhatsApp, import, bulk) gets a short welcome, and it switches on by itself once Meta approves the template. Then click **Add ready-made automations** (they start switched off) and switch on the others you want. An automation can only be switched on once all its templates are approved. Open one to change timings, templates or which CRM detail fills each `{{1}}`, `{{2}}`.

## 6. Team alerts and behaviour (Setup, right column)

- Tick each team member who should receive WhatsApp alerts and enter their mobile.
- Self-service menu, "new numbers become leads", catalogue link, quiet hours (customers are never messaged between, by default, 21:00 and 09:00) and the morning summary time.
- Step 4 sends Meta's test template to your phone to prove the connection.

## Rules the CRM follows

- Free text only within 24 hours of the customer's last message (WhatsApp rule); after that, the inbox asks for a template.
- Customers who reply **STOP** get no more automatic messages (START re-subscribes). Admins can also stop automations per contact from the inbox.
- Sequences stop on reply, STOP, won / lost, or when their follow-up, order or invoice changes.
- Switching an automation off cancels its scheduled messages. Disconnecting WhatsApp switches all automations off.

## Troubleshooting

| Problem | Fix |
|---|---|
| "Meta did not accept these details" | Token expired or missing permissions – generate a new system-user token with both WhatsApp permissions. |
| Messages not arriving in the inbox | Webhook not verified or `messages` not subscribed (step 3); site not on https. |
| Automation won't switch on | A template is still pending or rejected – Templates → Sync from Meta. |
| Reminders late | Cron runs every 15+ minutes – set it to every 5 minutes. |
| "Template … does not exist" | The template was deleted in WhatsApp Manager – Sync from Meta and pick another in the automation. |
| Recent errors | WhatsApp → Setup → *Recent connection log*. |
