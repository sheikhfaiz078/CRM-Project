# Meta Lead Ads (Facebook + Instagram) setup

The CRM uses only Meta's official **Graph API** and **Webhooks**. No scraping, no browser automation, no third-party connectors.

**How it works**

1. Someone submits your Instant Form on Facebook or Instagram.
2. Meta calls `https://crm.avonfitnessmaharashtra.in/hooks/meta`. The CRM checks the `X-Hub-Signature-256` signature with your App Secret (unsigned or wrongly signed calls are refused), stores the lead id in a queue and answers Meta immediately.
3. Right after that (or within a minute, by cron) the CRM fetches the full lead from the Graph API with the Page access token, maps the form answers to CRM fields, and creates the lead through the same rules as every other source: duplicate check, round-robin assignment to the right team, 24-hour first-call deadline.
4. If Meta is unreachable or refuses, the lead stays in the queue and is retried after 1, 5, 15, 60 and 240 minutes, then every 6 hours (up to 10 tries). Failures are listed on **Meta Lead Ads** with the reason and a *Retry* button.
5. Every 30 minutes the CRM also asks Meta for each active form's recent leads and queues any the webhook missed.

The same Meta lead can never be imported twice (it is keyed on Meta's lead id). The same person enquiring again through a new form submission becomes a separate enquiry linked to the earlier lead (or is added to the existing lead when duplicate handling is set to *Block*).

---

## What you need

- Admin access to the **Facebook Page** that runs the ads, linked to your **Instagram** account (Instagram lead ads are delivered through the Page).
- A **Meta Business** account (business.facebook.com) owning the Page and the ad account.
- A **Meta app** at developers.facebook.com (type *Business*), in your business.

## Step 1 – Create the Meta app

1. developers.facebook.com → **My Apps → Create app** → *Business* → name it (e.g. "Avon CRM") → connect it to your business portfolio.
2. **App settings → Basic**: copy the **App ID** and **App Secret** (click *Show*). Fill in *Privacy policy URL* and *App domain* (`crm.avonfitnessmaharashtra.in`).
3. Add the product **Webhooks** (and *Facebook Login for Business* if Meta asks for it to issue tokens).

## Step 2 – Get a Page access token

Recommended: a **system user** token, which does not expire.

1. business.facebook.com → **Settings → Users → System users** → *Add* (role *Admin*).
2. **Assign assets**: your Facebook Page (full control) and the app.
3. **Generate new token** → choose the app → tick at least:
   `leads_retrieval`, `pages_show_list`, `pages_read_engagement`, `pages_manage_metadata`, `pages_manage_ads` (and `ads_read` if you want campaign / ad set / ad **names**; ids are always stored).
4. Copy the token once and paste it straight into the CRM (step 4). Do not e-mail or chat it.

Depending on your app's status, Meta may ask for **Business Verification** and **App Review / Advanced Access** for `leads_retrieval` before real (non-test) leads can be read. The CRM's *Test connection* lists the permissions the token actually has.

Also check **Meta Business Suite → Settings → Integrations → Leads access** (Lead Access Manager): the app / CRM must be allowed to access leads for the Page.

## Step 3 – Choose a verify token

Any long random text you make up (e.g. 32 letters and digits). It only proves to Meta that the callback URL is yours.

## Step 4 – Fill in the CRM

**CRM → Meta Lead Ads → Setup** (admins with *integrations.manage*):

| Field | Value |
|---|---|
| App ID | from step 1 |
| App Secret | from step 1 |
| Facebook Page ID | Page → About → Page transparency, or Business settings → Pages |
| Page access token | from step 2 |
| Graph API version | leave the default (v23.0) unless Meta deprecates it |
| Webhook verify token | from step 3 |
| Lead source for Facebook / Instagram leads | normally *Facebook Ads* / *Instagram Ads* |
| Safety net | keep *fetch leads the webhook missed* on |

Tick **Accept leads from Meta** → **Save**. Secrets are stored encrypted with the CRM's `app_key` and are never shown again in full.

Then, in order:

1. **Test connection** – must say *Connected to Meta* and list the permissions. Only then does the CRM show "Connected". If it says *Not connected*, the reason from Meta is shown (expired token, missing permission, wrong App Secret…).
2. **Fetch Pages** – stores the Page(s) the token manages, each with its own Page token.
3. **Sync lead forms** – lists your Instant Forms with their questions.
4. **Subscribe to lead webhooks** – subscribes the app to `leadgen` for each Page (status *Subscribed*).

## Step 5 – Configure the webhook in the Meta app

developers.facebook.com → your app → **Webhooks** → select **Page** → **Subscribe to this object**:

- Callback URL: `https://crm.avonfitnessmaharashtra.in/hooks/meta` (copy it from the CRM Setup page)
- Verify token: the same text as in the CRM
- **Verify and save** (Meta calls the CRM; it answers only when the verify token matches and *Accept leads from Meta* is on)
- Find the field **leadgen** → **Subscribe**.

## Step 6 – Field mapping

Default mapping (all forms): `full_name`, `first_name` + `last_name`, `phone_number`, `email`, `city`, `state`, `zip_code` / `post_code`, `company_name`, `street_address`, `job_title`.

For each form: **Setup → Lead forms → Map fields**. Every question of the form is listed; choose the CRM field, e.g. *Which product are you interested in?* → **Product interest (matched to the catalogue)**, *Your gym name* → **Company / gym name**, *Budget* → **Budget**. Questions not mapped are added to the lead's requirement text, so no answer is lost. A product answer is matched to the catalogue by exact name or SKU, or a single partial match; quotations then start from that product's configured price.

## Step 7 – Test with a real (test) lead

1. Open Meta's **Lead Ads Testing Tool** (developers.facebook.com/tools/lead-ads-testing), choose the Page and form, **Delete lead** if one exists, then **Create lead**.
2. Within a minute the lead appears on **Meta Lead Ads** (status *Imported*) and in **Leads**, assigned by round-robin, with *First call due by …*, source *Facebook Ads*, and a *Meta lead ad* section on its Overview tab (Meta lead id, form, page, campaign / ad set / ad ids).
3. Click **Create lead** again for the same form (Meta creates a new test lead): a second, separate lead linked as a possible duplicate.
4. Setup → form → **Test lead retrieval** fetches the newest lead of a form directly (useful if the webhook is not configured yet).

Instagram: run an Instagram placement test or wait for a real Instagram lead; it arrives with source *Instagram Ads* (Meta marks the lead's platform as `ig`).

## Dashboard

**Meta Lead Ads** shows total Meta leads (today), Facebook vs Instagram, waiting, repeat enquiries, failed; filters by status, platform, form, date and how it arrived (webhook / missed-lead check / test); each row opens the Meta details and the error; failed rows have *Retry*. The integration log lists every webhook call, import and error.

## Disconnect

Setup → **Disconnect** switches the integration off and deletes the saved App Secret and tokens (including per-Page tokens). Imported leads, history and field mappings are kept. In Meta, also remove the app from the Page (Business settings) and revoke the system-user token if you are retiring the app.

## What has and has not been verified

Verified on the local test copy: webhook verification handshake, signature checking (valid / wrong / missing), queueing and Meta resends, import with field mapping, Facebook vs Instagram source, round-robin and first-call deadline for Meta leads, idempotency, linked repeat enquiries, retries with back-off and logging (including a real refusal from Meta's API for an invalid token), reconciliation of a missed lead — using a simulated Graph API for the lead content.

**Not yet verified**: a live connection with your real Meta app, Page, token and forms. Mark Meta as working only after steps 4–7 succeed on the live site.
