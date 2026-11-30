# WhatsApp and e-mail: how it works and how to set it up

Status: written 2026-11-28 with the WhatsApp Business Cloud API and Amazon SES integration (phases 11 and 12).
Everything below is built and tested against local stand-ins for Meta and AWS. **Nothing has been
connected to a real Meta app or AWS account yet**; the steps in parts B and C create real, partly billable
resources and need your approval first.

## A. What the CRM does

### WhatsApp (Meta WhatsApp Business Cloud API)

| Feature | How |
|---|---|
| Account | One WhatsApp Business number per organisation: WABA id, phone number id, permanent access token, app secret and webhook verify token, entered in **Settings, Messaging** (administrators). Token and app secret are AES-256-GCM encrypted with `DATA_ENCRYPTION_KEY`; only a SHA-256 hash of the verify token is kept. None of them is ever returned by the API or shown in the browser |
| Webhook | `GET /api/v1/webhooks/whatsapp/{accountId}` answers Meta's handshake only with the right verify token. `POST` deliveries must carry a valid `X-Hub-Signature-256` (HMAC-SHA256 of the raw body with the app secret), otherwise 401. Each delivery is stored once (hash of the body) and each message once (Meta message id), so Meta's retries never create duplicates |
| Incoming messages | Text, photos, documents, voice notes, videos, stickers, locations, contact cards, button and list replies, reactions. Linked to the lead or customer with that number, assigned to the lead owner (or the customer's latest lead owner or quotation owner). Unknown numbers stay unassigned and notify everyone who may assign conversations. Photos and files are downloaded through the API on demand (the token never leaves the server) |
| Inbox | `/whatsapp`: conversations with unread counts, filters (mine, unassigned, unread), the 24-hour window, consent state, assignment, the thread with delivery ticks, a composer and "Send again" for failed messages. Refreshes every 15 seconds |
| Sending | Free text inside the 24-hour customer-service window; outside it only an approved template. The CRM reads each template's placeholders and asks for exactly those values; it refuses templates it cannot fill (image/video headers, header variables, URL buttons with variables) |
| Documents | Quotation, proforma, tax invoice, credit/debit note PDFs: uploaded to Meta, then sent as a document (inside the window) or in a template with a DOCUMENT header |
| Payment reminders | From an issued invoice with a balance: the invoice PDF with a caption (inside the window) or an approved template whose values are suggested from the invoice (customer, invoice number, balance, due date) |
| Status | `sent`, `delivered`, `read` and `failed` from Meta's webhook (never moving backwards), with times and Meta's error text |
| Failures | Permanent errors (invalid number, closed window, template problems) are recorded as failed and returned as 502. Temporary ones (rate limits 4, 80007, 130429, 131056; outages 1, 2, 131000, 131016, 133004, HTTP 429/5xx, no connection) are queued (HTTP 202) and retried with the identical request after 30 s, 2, 10 and 30 minutes, then failed. A request that reached Meta but got no answer (timeout) is **not** retried automatically, because it may have been delivered; a person checks and presses "Send again" |
| Logs | Every message is written before it is handed to Meta, so nothing is lost if the process stops (such sends are marked "interrupted" after 10 minutes). Message log at `/whatsapp/messages`; raw webhook deliveries in `whatsapp_webhook_events`; every send in the audit log |

### Policy rules the CRM enforces

1. **Opt-out wins.** A contact whose latest consent is "opted out" receives nothing. Replying `STOP`,
   `UNSUBSCRIBE`, `STOP PROMOTIONS` or `OPT OUT` opts them out; `START` or `SUBSCRIBE` opts them back in. The
   "Stop promotions" choice in WhatsApp's own settings (`user_preferences` webhook) is recorded too.
2. **Opt-in before business-initiated messages.** A template outside the 24-hour window is only sent when the
   contact's latest consent is "opted in" (from the QR enquiry form checkbox, a reply such as `START`, or an
   opt-in recorded by a person together with how it was given). Otherwise 422 `OPT_IN_REQUIRED`.
3. **24-hour window.** Free text and document messages only within 24 hours of the customer's last message
   (422 `OUTSIDE_SERVICE_WINDOW`).
4. **Approved templates only**, with the right number of values (422 `TEMPLATE_PARAMETERS`).
5. **Assigned customers only.** `whatsapp.read` and `whatsapp.send` are scoped: *own* (sales executives)
   covers conversations assigned to the user or about their leads, and customers they work with (one of
   their leads, quotations or conversations is about the customer); *team* (sales managers) adds their team and
   unassigned conversations; *org* (administrators, Accounts for sending reminders) everything. Messaging a
   bare number needs *org* scope. `whatsapp.assign` (managers for their team, administrators) assigns
   conversations.

### E-mail (Amazon SES)

| Feature | How |
|---|---|
| Templates | Branded HTML (logo inline, brand colour, company footer with GSTIN) plus a plain-text version, for quotations, proforma invoices, tax invoices, credit/debit notes, payment reminders and free-form messages. All values are escaped |
| Sending | `SendEmail` (SES v2) from `EMAIL_FROM_ADDRESS`, with the PDF attached, `Reply-To` set to the company e-mail, the configuration set and a `log_id` tag. Opted-out recipients are refused (422) |
| Status | The e-mail is logged as "sending" before SES is called, then "sent" (SES accepted) or "failed" (SES refused, 502). SES events through SNS move it to delivered, delayed, bounced or marked as spam (never backwards), with the reason, at `/emails` |
| Complaints | Someone who marks an e-mail as spam is opted out of e-mail automatically |
| Events webhook | `POST /api/v1/webhooks/ses` accepts only messages from the topic in `SES_EVENTS_TOPIC_ARN` with a valid SNS signature (certificate downloaded only from `https://sns.<region>.amazonaws.com/...pem`); confirms the subscription automatically; stores each SNS message once |
| Set-up check | **Settings, Messaging** asks SES (read-only `GetAccount`, `GetEmailIdentity`) whether the domain is verified, DKIM works, the account is still in the sandbox and how much quota is left |

## B. Connect WhatsApp (Meta)

You need a Meta Business portfolio (business.facebook.com) and a phone number that is not used in the
WhatsApp app. Meta charges for template messages according to its current price list for the recipient's
country; replies inside the 24-hour window are free at the time of writing. Check
https://developers.facebook.com/docs/whatsapp/pricing before going live.

1. **Meta app.** developers.facebook.com, My Apps, Create app, type *Business*. Add the **WhatsApp** product
   and connect it to your business portfolio.
2. **Phone number.** In WhatsApp, API Setup, add your business number, verify it by SMS or call and get the
   display name approved. Note the **Phone number ID** and the **WhatsApp Business Account ID** shown there.
3. **Permanent token.** Business settings, Users, System users: create a system user (Admin), assign it the
   app and the WhatsApp account with full control, then *Generate new token* for the app with the
   permissions `whatsapp_business_messaging` and `whatsapp_business_management`, expiry *Never*. Do not use the
   24-hour temporary token from API Setup.
4. **App secret.** App settings, Basic, App secret (*Show*).
5. **Connect in the CRM.** Settings, Messaging, WhatsApp: enter the four values, press **Generate** for the
   webhook verify token and copy it, then **Save and connect** and **Check connection**. The token and secret
   cannot be viewed again; to change them, use *Replace credentials*.
6. **Webhook.** In the Meta app, WhatsApp, Configuration, Webhook: callback URL as shown in the CRM
   (`https://<your API>/api/v1/webhooks/whatsapp/<id>`; set `PUBLIC_API_URL` on the API so the CRM shows the
   full address), the verify token from step 5, *Verify and save*. Under *Webhook fields* subscribe to
   **messages**. Meta only calls HTTPS addresses with a valid certificate.
7. **App mode.** Switch the app to *Live* (App settings needs a privacy policy URL).
8. **Templates.** In WhatsApp Manager, Message templates, create the templates below (language English, or
   add more languages), wait for approval, then press **Download templates** in the CRM.

Suggested templates (the CRM fills the values; adjust the wording to your business):

| Name | Category | Header | Body | Used for |
|---|---|---|---|---|
| `document_share` | Utility | Document | `Dear {{1}}, please find {{2}} from {{3}} attached.` | Quotations, proforma and tax invoices outside the window |
| `payment_reminder` | Utility | none (or Document, to attach the invoice) | `Dear {{1}}, this is a reminder that {{3}} is due on invoice {{2}} by {{4}}. If you have already paid, please ignore this message.` | Payment reminders; the CRM suggests customer, invoice number, balance and due date in this order |
| `enquiry_follow_up` | Marketing | none | `Hi {{1}}, thank you for your enquiry. Reply to this message and we will continue where we left off.` | First contact with QR leads who ticked the WhatsApp consent box |

Marketing templates can carry a "Stop promotions" quick-reply button; the CRM records a tap on it as an
opt-out.

## C. Set up Amazon SES

**These steps create AWS resources. They are not done yet and need your approval.** Before running any of
them, check that the AWS CLI is signed in to the expected account (`aws sts get-caller-identity` must show
the CRM's account id); stop if it does not. Costs at the time of writing: about USD 0.10 per 1,000 e-mails
plus USD 0.12 per GB of attachments; SNS deliveries to HTTPS are about USD 0.60 per million. Verify current
prices at https://aws.amazon.com/ses/pricing/ and https://aws.amazon.com/sns/pricing/.

Use the same region as the API (`AWS_REGION`, default `ap-southeast-2`; `ap-south-1` Mumbai is also
available). Replace `example.com`, `<region>` and `<account-id>`.

1. **Verify the sending domain with DKIM** (identity and DNS records cost nothing):

   ```bash
   aws sesv2 create-email-identity --email-identity example.com \
     --dkim-signing-attributes NextSigningKeyLength=RSA_2048_BIT --region <region>
   aws sesv2 get-email-identity --email-identity example.com --region <region>
   ```

   Publish the three CNAME records `<token>._domainkey.example.com` → `<token>.dkim.amazonses.com` at your DNS
   provider (Settings, Messaging lists them too). Verification usually takes minutes, at most 72 hours.

2. **Custom MAIL FROM and DMARC** (better delivery and alignment):

   ```bash
   aws sesv2 put-email-identity-mail-from-attributes --email-identity example.com \
     --mail-from-domain mail.example.com --behavior-on-mx-failure USE_DEFAULT_VALUE --region <region>
   ```

   DNS: `mail.example.com MX 10 feedback-smtp.<region>.amazonses.com`,
   `mail.example.com TXT "v=spf1 include:amazonses.com ~all"`, and a DMARC policy such as
   `_dmarc.example.com TXT "v=DMARC1; p=none; rua=mailto:dmarc@example.com"` (tighten to `quarantine` later).

3. **Configuration set and delivery events:**

   ```bash
   aws sesv2 create-configuration-set --configuration-set-name crm-production \
     --suppression-options SuppressedReasons=BOUNCE,COMPLAINT --region <region>
   aws sns create-topic --name crm-ses-events --region <region>
   aws sesv2 create-configuration-set-event-destination --configuration-set-name crm-production \
     --event-destination-name to-crm --region <region> --event-destination \
     'Enabled=true,MatchingEventTypes=SEND,REJECT,BOUNCE,COMPLAINT,DELIVERY,DELIVERY_DELAY,RENDERING_FAILURE,SnsDestination={TopicArn=arn:aws:sns:<region>:<account-id>:crm-ses-events}'
   ```

   The topic's access policy must allow `ses.amazonaws.com` to `sns:Publish` (condition
   `aws:SourceAccount = <account-id>`). Set `SES_CONFIGURATION_SET=crm-production` and
   `SES_EVENTS_TOPIC_ARN=arn:aws:sns:<region>:<account-id>:crm-ses-events` on the API **before** subscribing,
   then:

   ```bash
   aws sns subscribe --topic-arn arn:aws:sns:<region>:<account-id>:crm-ses-events \
     --protocol https --notification-endpoint https://<your API>/api/v1/webhooks/ses --region <region>
   ```

   The API confirms the subscription itself. Leave *raw message delivery* off.

4. **Permissions for the API (least privilege)** on the ECS task role, never as access keys in files:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Sid": "SendFromTheCrmAddressOnly",
         "Effect": "Allow",
         "Action": "ses:SendEmail",
         "Resource": [
           "arn:aws:ses:<region>:<account-id>:identity/example.com",
           "arn:aws:ses:<region>:<account-id>:configuration-set/crm-production"
         ],
         "Condition": { "StringEquals": { "ses:FromAddress": "billing@example.com" } }
       },
       {
         "Sid": "ReadSetupForSettingsPage",
         "Effect": "Allow",
         "Action": ["ses:GetAccount", "ses:GetEmailIdentity"],
         "Resource": "*"
       }
     ]
   }
   ```

5. **Leave the sandbox.** New SES accounts only deliver to verified addresses. Request production access
   (SES console, Account dashboard, *Request production access*; mail type *Transactional*, describe
   quotations, invoices and reminders to your own customers and how bounces and complaints are handled).

6. **API settings:** `EMAIL_FROM_ADDRESS=billing@example.com`, `EMAIL_FROM_NAME=Your Company`,
   `AWS_REGION=<region>`, `SES_CONFIGURATION_SET`, `SES_EVENTS_TOPIC_ARN`, `PUBLIC_API_URL`. Then open
   **Settings, Messaging**: every line of the e-mail check should be green.

## D. Environment variables

| Variable | Purpose |
|---|---|
| `DATA_ENCRYPTION_KEY` | 32-byte base64 key that encrypts the WhatsApp token and app secret. Required for WhatsApp. Keep it in Secrets Manager; changing it makes stored tokens unreadable (reconnect WhatsApp) |
| `WHATSAPP_GRAPH_VERSION` | Graph API version (default `v23.0`); review when Meta deprecates versions |
| `MESSAGE_RETRY_ENABLED` | Run the WhatsApp retry job in this API process (default `true`; safe on several instances) |
| `PUBLIC_API_URL` | Public address of the API, only to show full webhook URLs in Settings |
| `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME`, `AWS_REGION` | SES sender; e-mail answers 503 "not configured" without it |
| `SES_CONFIGURATION_SET` | Configuration set that publishes delivery events |
| `SES_EVENTS_TOPIC_ARN` | The only SNS topic accepted by the SES events webhook (503 when unset) |

## E. Tests

- Unit: `whatsapp-policy.spec.ts` (window, template parsing and values, named parameters, temporary errors,
  retry timing, opt-out keywords, inbound message types), `email-templates.spec.ts` (escaping, colours,
  plain text), `ses-events.spec.ts` (SNS string-to-sign, signature versions 1 and 2, tampering, URL checks,
  event interpretation).
- End to end against a local stand-in for Meta and signed SNS messages: `communication.e2e-spec.ts`,
  `messaging.e2e-spec.ts` (access by assignment, assignment, inbound media download, preference opt-outs,
  template checks, automatic retries with the identical request, giving up after five attempts, manual
  resend, no retry of uncertain sends, opt-out cancelling a queued retry, interrupted sends, e-mail and
  WhatsApp payment reminders, SES subscription, forged and foreign SNS messages, delivery, bounce,
  complaint, duplicate events, the SES status page) and `billing-documents.e2e-spec.ts` (documents).
- Not yet tested: a real Meta app and a real SES account. Do a live test with your own phone and mailbox
  after parts B and C, including a template outside the window, a reply inside it, STOP and START, an invoice
  PDF, a bounce (`bounce@simulator.amazonses.com`) and a complaint (`complaint@simulator.amazonses.com`).

## F. Not built yet

- Scheduled automatic payment reminders (reminders are sent by a person from the invoice).
- Read receipts to the customer (blue ticks when an executive opens the chat) and typing indicators.
- Templates with image/video headers, header variables or URL buttons with variables; WhatsApp Flows and
  interactive buttons in free-form messages.
- More than one WhatsApp number per organisation.
- Storing customers' photos and files in the CRM (they are fetched from Meta when opened; Meta keeps media
  for a limited time).
- E-mail open and click tracking (deliberately off), and a List-Unsubscribe header for bulk mail (the CRM
  sends transactional e-mail only).
