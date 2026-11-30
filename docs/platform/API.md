# CRM Platform – REST API reference

The API is a NestJS application under `/api/v1`. This page explains how it behaves; the
**interactive documentation** with every field, type and validation rule is served by the API itself:

- Swagger UI: `http://localhost:4000/api/docs` (locally) – try requests with a bearer token
- OpenAPI 3 document: `/api/docs-json`; a snapshot is kept in [openapi.json](openapi.json)

Request validation (Zod schemas) and the OpenAPI document come from the same code, so they cannot drift.

## 1. Authentication

Sign-in uses **Amazon Cognito** (authorisation code flow with PKCE). The API never sees passwords.

```mermaid
sequenceDiagram
    participant B as Browser
    participant W as Next.js server
    participant C as Amazon Cognito
    participant A as CRM API
    B->>C: Hosted sign-in (PKCE)
    C-->>B: redirect with ?code
    B->>W: /auth/callback?code
    W->>A: POST /auth/token {code, codeVerifier, redirectUri}
    A->>C: /oauth2/token
    C-->>A: access, ID and refresh tokens
    A->>A: verify ID token, link invited user by verified e-mail
    A-->>W: tokens (kept in HttpOnly cookies)
    W->>A: any request with Authorization: Bearer <access token>
```

| Endpoint | Purpose |
|---|---|
| `GET /auth/config` | Public, non-secret settings the web app needs (pool, client id, domain) |
| `POST /auth/token` | Exchange the authorisation code. First sign-in links the Cognito identity to the CRM user invited with the same **verified** e-mail. 403 `ACCOUNT_NOT_LINKED` if nobody invited this e-mail |
| `POST /auth/refresh` | New access token from a refresh token |
| `POST /auth/logout` | Revokes the refresh token at Cognito |
| `GET /auth/me`, `PATCH /auth/me` | Your profile and the organisations you belong to |

Every other request sends `Authorization: Bearer <Cognito access token>`. The API verifies the RS256
signature against the user pool's published keys (JWKS, cached), the issuer, expiry, `token_use=access`
and the app client id.

**Organisation.** A user can belong to several organisations. Send `X-Organization-Id: <uuid>` to choose
one; it may be omitted when the user belongs to exactly one.

**First organisation.** Organisations are created by the platform operator:

```powershell
pnpm --filter @crm/api run build
pnpm --filter @crm/api org:create --name "Acme Fitness" --slug acme-fitness --admin-email owner@acme.example --admin-name "Asha Rao"
```

The administrator then invites everyone else with `POST /users`.

## 2. Authorisation

Every route declares exactly one policy, and an automated test fails the build if a route has none:

| Policy | Meaning |
|---|---|
| public | No sign-in: health checks, `/auth/config|token|refresh|logout`, the QR enquiry form, WhatsApp webhooks |
| signed in | A valid token linked to a CRM user (`/auth/me`) |
| any member | Active member of the selected organisation (notifications, organisation name) |
| `permission.key` | Member holding that permission |

**Scopes.** Some permissions are granted for `own` records, the `team` (you plus everyone reporting to you,
directly or indirectly) or the whole `org`. Scopes filter data, not just access: an executive with
`lead.read: own` simply never receives other executives' leads.

| Scoped permission | What "own" means |
|---|---|
| `lead.read`, `lead.update`, `lead.assign`, `lead.transfer` | Leads assigned to you (members who can assign also see unassigned leads) |
| `follow_up.read`, `follow_up.manage` | Follow-ups assigned to you |
| `quotation.read`, `quotation.manage` | Quotations you own |
| `whatsapp.read`, `whatsapp.send`, `whatsapp.assign` | Conversations assigned to you or about your leads, and customers you work with (one of your leads, quotations or conversations is about them). `team` adds your team and unassigned conversations; messaging a bare phone number needs `org` |
| `dashboard.read`, `report.read` | Figures for your leads, follow-ups and quotations |

**Default roles** (created for every organisation; non-admin roles are editable with `PATCH /roles/:id`):

| Area | Administrator | Sales Manager | Sales Executive | Accounts |
|---|---|---|---|---|
| Users, roles, settings, audit log, WhatsApp set-up | all | read users and roles | read users | read users, settings |
| Leads, follow-ups | org | team (incl. assign, transfer, CSV export) | own | – |
| QR campaigns | manage | manage | read | – |
| Customers | all | create, edit | create, edit | create, edit |
| Products | manage, see cost | read | read | read, see cost |
| Quotations | org | team | own | read |
| Proforma, tax invoices, payments | all | read | – | all (issue, cancel, void) |
| WhatsApp | all | team (read, send, assign) | own (read, send) | send reminders (org), read own |
| E-mail | all | send, log | send | send, log |
| Reports | all, export | team, export | own | financial, export |

The full catalogue (48 permissions) is returned by `GET /permissions`.

## 3. Tenant isolation

Three independent layers keep organisations apart:

1. The guard resolves the caller's membership from the verified token; the organisation is never taken
   from the request body.
2. Every query filters by `organization_id`.
3. **PostgreSQL row-level security**: each request's database work runs in a transaction as the
   restricted role `crm_app` with `app.current_org_id` set. Rows of other organisations are invisible
   and cannot be written, even if a query forgets a filter. The role cannot bypass RLS (tested).

Records of other organisations always answer **404**, never 403, so their existence is not revealed.

## 4. Conventions

| Topic | Rule |
|---|---|
| Lists | `?page=1&pageSize=20` (max 100) → `{ data: [...], meta: { page, pageSize, total, totalPages } }` |
| Sorting | `?sort=-createdAt,name` (`-` = descending). Only the fields listed for each endpoint are accepted |
| Filtering | Per-endpoint query parameters; lists use commas, e.g. `?status=new,assigned` |
| Money | Decimal **strings**, e.g. `"1180.00"`; never floating point. Inputs accept numbers or strings with at most 2 decimals |
| Quantities, rates | Strings with up to 3 decimals (quantity) and 2 decimals (GST %) |
| Dates | `YYYY-MM-DD` for calendar dates, ISO 8601 with offset for timestamps. "Today" uses the organisation's time zone (default Asia/Kolkata) |
| Units | GST Unique Quantity Codes (UQC: NOS, PCS, KGS, SET ...); `GET /reference/gst` lists them with the state codes and GST rates |
| GST rates | Only notified rates are accepted: 0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 18, 28, 40 |
| Files | Multipart upload field `file`. The type is detected from the content (JPEG, PNG, WebP, PDF); the browser's content type and file name are ignored. Files are served with `nosniff` |
| Phone numbers | Normalised to E.164 (`+919876543210`); 10-digit numbers are read as Indian |
| IDs | UUID v7 |
| Request id | Every response has `X-Request-Id` (send your own to correlate); it is also in error bodies |
| Rate limits | 120 requests/minute per client by default; public QR submissions 5/minute per IP and 3/hour per mobile number; sign-in endpoints 10/minute |
| Public QR form | `GET /public/qr/{code}` returns a signed `formToken` (valid 4 hours). A submission is refused if the token is missing, altered or expired (`FORM_EXPIRED`), was sent faster than a person can fill the form (`QR_FORM_MIN_FILL_SECONDS`, default 3) or fills the hidden `website` field (`SUBMISSION_REJECTED`). `?preview=true` shows the page without counting a scan |

## 5. Errors

All errors share one shape:

```json
{ "statusCode": 422, "error": "OVERPAYMENT", "message": "The amount exceeds the balance due of 200000.00",
  "details": { "balanceDue": "200000.00" }, "requestId": "7c0b…" }
```

| Status | `error` examples | Meaning |
|---|---|---|
| 400 | `VALIDATION_FAILED` (details: `[{ path, message }]`) | The request does not match the schema |
| 401 | `UNAUTHENTICATED`, `INVALID_TOKEN`, `INVALID_SIGNATURE` | Missing/invalid token or webhook signature |
| 403 | `FORBIDDEN`, `NOT_A_MEMBER`, `ACCOUNT_NOT_LINKED`, `ACCOUNT_DISABLED` | Not allowed |
| 404 | `NOT_FOUND` | Does not exist or belongs to another organisation |
| 409 | `DUPLICATE`, `DUPLICATE_LEAD`, `DUPLICATE_CUSTOMER`, `DUPLICATE_PRODUCT_CODE`, `INVOICE_HAS_NOTES`, `USE_TRANSFER`, `INVALID_STATUS`, `IMMUTABLE_DOCUMENT`, `INVOICE_HAS_PAYMENTS` | Conflicts with the current state |
| 422 | `OVERPAYMENT`, `CREDIT_EXCEEDS_INVOICE`, `CREDIT_NOTE_TIME_LIMIT`, `INVALID_ATTRIBUTES`, `UNSUPPORTED_FILE_TYPE`, `FILE_TOO_LARGE`, `COMPANY_GSTIN_REQUIRED`, `PLACE_OF_SUPPLY_REQUIRED`, `OUTSIDE_SERVICE_WINDOW`, `CONTACT_OPTED_OUT`, `OPT_IN_REQUIRED`, `TEMPLATE_NOT_APPROVED`, `TEMPLATE_PARAMETERS`, `TEMPLATE_NOT_SUPPORTED`, `NOTHING_DUE`, `LAST_ADMINISTRATOR`, … | A business rule is not met |
| 429 | `TOO_MANY_REQUESTS`, `TOO_MANY_SUBMISSIONS` | Rate limit (per client, or per mobile number on the QR form) |
| 502 | `UPSTREAM_ERROR` | Meta, Amazon SES or Cognito rejected the call (the attempt is logged). Temporary Meta problems answer **202** with the message `status: "queued"` instead and are retried automatically |
| 503 | `SERVICE_NOT_CONFIGURED` | An integration (Cognito, SES, encryption key) is not configured in this environment |

Internal details (SQL, stack traces, host names) are logged with the request id, never returned.

## 6. Transactions and financial integrity

| Operation | Guarantee |
|---|---|
| Lead transfer | One transaction with a row lock: closes the current assignment, records the transfer and its mandatory reason, moves pending follow-ups, notifies both executives, writes the audit entry |
| Tax invoice issue | One transaction with a row lock: recalculates GST, takes the next number from a per-financial-year counter (row-locked upsert → **gapless and unique**, also enforced by a unique index), freezes seller/buyer details, applies proforma advances |
| Credit / debit notes | One transaction with the invoice row locked: each line adjusts one invoice line at its GST rate; credits never exceed what was billed (value and quantity); gapless CN/DN numbers per financial year; the invoice's credit/debit totals and payment status update in the same transaction. A database trigger keeps notes immutable (only cancellation) and lines can only be added while the note is being created |
| Issued invoices | **Immutable**: a database trigger rejects any change except payment tracking, cancellation and e-invoice fields, even from the table owner. Cancelled invoices keep their number |
| Payments | The invoice row is locked first, so concurrent payments can never exceed the balance due (invoice total + debit notes - credit notes - payments) (tested with parallel requests); voiding reverses the amount in the same transaction |
| Audit log | Written in the same transaction as every change (who, what, before/after, IP, request id); the application role cannot update or delete it |

GST is calculated only on the server (`apps/api/src/modules/billing/gst.ts`, integer paise): CGST+SGST
within the supplier's state, IGST between states, line and pro-rata overall discounts, taxable charge
lines, optional lines, cess and rupee round-off. **Have a qualified accountant review the rules before
production use.**

## 7. Integrations

Set-up steps, policies and costs: [MESSAGING_SETUP.md](MESSAGING_SETUP.md).

| Integration | Behaviour when configured | When not configured |
|---|---|---|
| WhatsApp Business Cloud API | Tokens stored AES-256-GCM encrypted, never returned; templates synced from Meta with their placeholders; sending enforces opt-out, the 24-hour service window, a recorded opt-in for business-initiated templates, approved templates with the right number of values, and assignment scopes. Each message is logged before it is sent; permanent Meta errors are recorded and returned as 502; temporary ones (rate limits, outages) are queued (202) and retried with the identical request after 30 s, 2, 10 and 30 minutes | 422 `WHATSAPP_NOT_CONNECTED` |
| WhatsApp webhook `/webhooks/whatsapp/{accountId}` | GET handshake with your verify token; POST verified with `X-Hub-Signature-256` (app secret); each delivery and each message stored once (idempotent); statuses never move backwards; inbound media, buttons, reactions and locations stored; `STOP`/`START` and WhatsApp's marketing preference update consent; unknown numbers stay unassigned and notify assigners | – |
| WhatsApp documents and reminders | `POST /whatsapp/documents` and `POST /tax-invoices/{id}/reminders` upload the PDF to Meta, then send a document message inside the window or an approved template outside it | 422 `OUTSIDE_SERVICE_WINDOW` / `OPT_IN_REQUIRED` |
| Amazon SES | Branded HTML e-mail with plain-text alternative and the PDF attached, from `EMAIL_FROM_ADDRESS` through `SES_CONFIGURATION_SET`; logged as "sending" before SES is called; opted-out recipients refused; a draft quotation becomes "sent" once SES accepts it | 503 |
| SES events webhook `POST /webhooks/ses` | Amazon SNS messages from `SES_EVENTS_TOPIC_ARN` only, signature verified with the SNS certificate; subscription confirmed automatically; delivery, delay, bounce, complaint, reject events update the e-mail (never backwards); complaints opt the address out | 503 |
| Amazon Cognito | Invitations create the Cognito user and e-mail a temporary password | `identityInvitation: "not_configured"`; the person can sign up with the invited e-mail |

Nothing is ever reported as sent unless the provider accepted it.

## 8. Endpoints

Generated from the running API (184 operations). Access shows the permission each endpoint requires.

### Audit log

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/audit-logs` | `audit.read` | Search the append-only audit trail (who changed what, with before/after values) |

### Authentication

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/auth/config` | public | Public sign-in settings for the web app (no secrets) |
| POST | `/auth/token` | public | Exchange a Cognito authorisation code (PKCE) for tokens |
| POST | `/auth/refresh` | public | Get a new access token with a refresh token |
| POST | `/auth/logout` | public | Revoke a refresh token (sign out everywhere it was used) |
| GET | `/auth/me` | signed in | The signed-in user and the organisations they belong to |
| PATCH | `/auth/me` | signed in | Update your own name or mobile number |
| GET | `/auth/session` | any member | The current organisation and your effective permissions in it |

### Company settings

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/organization` | any member | The current organisation |
| PATCH | `/organization` | `settings.update` | Rename the organisation or change its time zone |
| GET | `/settings/company` | `settings.read` | Company profile, GST registration, bank details and document numbering |
| PATCH | `/settings/company` | `settings.update` | Update company settings |
| GET | `/settings/gst-readiness` | `settings.read` | Checks the company set-up against the GST invoice rules (GSTIN, address, numbering, HSN) |
| POST | `/settings/company/logo` | `settings.update` | Upload the company logo printed on documents (PNG or JPEG, max 1 MB) |
| GET | `/settings/company/logo` | any member | The company logo |
| DELETE | `/settings/company/logo` | `settings.update` | Remove the company logo |

### Consent

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/consents` | `consent.manage` | Current consent and history for a contact |
| POST | `/consents` | `consent.manage` | Record an opt-in or opt-out given by the contact |

### Credit and debit notes

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/credit-notes` | `invoice.read` | Search credit notes |
| POST | `/credit-notes` | `invoice.issue` | Issue a credit note against a tax invoice (returns, price reductions, discounts after sale) |
| GET | `/credit-notes/{id}` | `invoice.read` | Get a credit note |
| POST | `/credit-notes/{id}/cancel` | `invoice.cancel` | Cancel a credit note (the number stays used) |
| GET | `/debit-notes` | `invoice.read` | Search debit notes |
| POST | `/debit-notes` | `invoice.issue` | Issue a debit note against a tax invoice (price increase, additional quantity) |
| GET | `/debit-notes/{id}` | `invoice.read` | Get a debit note |
| POST | `/debit-notes/{id}/cancel` | `invoice.cancel` | Cancel a debit note (the number stays used) |

### Customers

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/customers` | `customer.read` | Search customers |
| POST | `/customers` | `customer.create` | Create a customer |
| GET | `/customers/{id}` | `customer.read` | Get a customer with contacts and addresses |
| PATCH | `/customers/{id}` | `customer.update` | Update a customer |
| DELETE | `/customers/{id}` | `customer.delete` | Delete a customer (blocked while invoices are unpaid) |
| GET | `/customers/{id}/timeline` | `customer.read` | 360° history: leads, follow-ups, quotations, invoices, payments and e-mails |
| POST | `/customers/{id}/contacts` | `customer.update` | Add a contact person |
| PATCH | `/customers/{id}/contacts/{contactId}` | `customer.update` | Update a contact person |
| DELETE | `/customers/{id}/contacts/{contactId}` | `customer.update` | Remove a contact person |
| POST | `/customers/{id}/addresses` | `customer.update` | Add a billing or shipping address |
| PATCH | `/customers/{id}/addresses/{addressId}` | `customer.update` | Update an address |
| DELETE | `/customers/{id}/addresses/{addressId}` | `customer.update` | Remove an address |

### Dashboard

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/dashboard/summary` | `dashboard.read` | Key figures for the dashboard cards |
| GET | `/dashboard/charts` | `dashboard.read` | Chart series: leads per month, by source and status; revenue and collections per month |

### Document PDFs

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/quotations/{id}/pdf` | `quotation.read` | Branded quotation PDF (logo, product specifications and images, terms) |
| GET | `/proforma-invoices/{id}/pdf` | `proforma.read` | Proforma invoice PDF (marked "not a tax invoice"; drafts are watermarked) |
| GET | `/tax-invoices/{id}/pdf` | `invoice.read` | GST tax invoice PDF with HSN tax summary |
| GET | `/credit-notes/{id}/pdf` | `invoice.read` | Credit note PDF |
| GET | `/debit-notes/{id}/pdf` | `invoice.read` | Debit note PDF |

### E-mail

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/emails` | `email.read` | E-mail log with delivery status (sent, delivered, delayed, bounced, complained, failed) |
| POST | `/emails` | `email.send` | Send an e-mail through Amazon SES (branded layout unless "html" is given) |
| GET | `/emails/status` | `settings.read` | Amazon SES set-up: sender, domain verification (DKIM), sandbox, quota and delivery events |
| GET | `/emails/{id}` | `email.read` | One e-mail with its delivery events |
| POST | `/emails/documents` | `email.send` | E-mail a quotation, proforma, tax invoice or credit/debit note with its PDF attached |

### Follow-ups

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/follow-ups` | `follow_up.read` | List follow-ups: today's, overdue, upcoming or all |
| POST | `/follow-ups` | `follow_up.manage` | Schedule a follow-up for a lead or customer |
| GET | `/follow-ups/{id}` | `follow_up.read` | Get a follow-up |
| PATCH | `/follow-ups/{id}` | `follow_up.manage` | Change assignee, priority, channel or remarks |
| POST | `/follow-ups/{id}/complete` | `follow_up.manage` | Complete with an outcome; optionally update the lead and schedule the next follow-up |
| POST | `/follow-ups/{id}/reschedule` | `follow_up.manage` | Move a pending follow-up to a new time |
| POST | `/follow-ups/{id}/cancel` | `follow_up.manage` | Cancel a pending follow-up |

### GST tax invoices

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/tax-invoices` | `invoice.read` | List tax invoices (filters: status, payment status, overdue, customer, FY, dates) |
| POST | `/tax-invoices` | `invoice.manage` | Create a draft tax invoice (numbered when issued) |
| POST | `/tax-invoices/preview` | `invoice.manage` | Calculate GST and totals without saving (for the document builder) |
| GET | `/tax-invoices/{id}` | `invoice.read` | Get a tax invoice with lines, payments, balance due and overdue flag |
| PATCH | `/tax-invoices/{id}` | `invoice.manage` | Edit a draft invoice (issued invoices are immutable: 409) |
| DELETE | `/tax-invoices/{id}` | `invoice.manage` | Delete a draft invoice |
| POST | `/tax-invoices/{id}/issue` | `invoice.issue` | Issue the invoice |
| POST | `/tax-invoices/{id}/cancel` | `invoice.cancel` | Cancel an issued invoice with a reason (its number stays used) |
| GET | `/tax-invoices/{id}/reminders` | `invoice.read` | Payment reminders sent for an invoice, with their delivery status |
| POST | `/tax-invoices/{id}/reminders` | `invoice.read` | Send a payment reminder by e-mail or WhatsApp |
| GET | `/tax-invoices/{id}/reminders/suggestion` | `invoice.read` | Suggested WhatsApp caption and template values (customer, number, balance, due date) |

### Health

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/health` | public | Readiness check including the database |
| GET | `/health/live` | public | Liveness check (process only) |

### Lead assignments and transfers

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/lead-assignments` | `lead.read` | Assignment history across leads (within your scope) |
| GET | `/lead-transfers` | `lead.read` | Transfer history across leads (within your scope) |

### Leads

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/leads` | `lead.read` | Search leads |
| POST | `/leads` | `lead.create` | Create a lead |
| GET | `/leads/export` | `lead.export` | Export leads as CSV |
| POST | `/leads/bulk-assign` | `lead.assign` | Assign up to 200 unassigned leads to one executive (already assigned leads are skipped) |
| GET | `/leads/{id}` | `lead.read` | Get a lead |
| PATCH | `/leads/{id}` | `lead.update` | Edit lead details |
| DELETE | `/leads/{id}` | `lead.delete` | Delete a lead (soft delete; history is kept) |
| POST | `/leads/{id}/status` | `lead.update` | Change the lead status (a reason is required for "lost") |
| POST | `/leads/{id}/assign` | `lead.assign` | Assign an unassigned lead |
| POST | `/leads/{id}/transfer` | `lead.transfer` | Transfer a lead to another executive |
| GET | `/leads/{id}/assignments` | `lead.read` | Ownership history of a lead |
| GET | `/leads/{id}/transfers` | `lead.read` | Transfers of a lead with reasons |
| GET | `/leads/{id}/activities` | `lead.read` | Lead timeline (notes, calls, status changes, assignments) |
| POST | `/leads/{id}/activities` | `lead.update` | Log a note, call, e-mail, WhatsApp or meeting |
| POST | `/leads/{id}/convert-to-customer` | `lead.update` | Create a customer from the lead (or link an existing one); history is kept |

### Notifications

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/notifications` | any member | My notifications, newest first |
| GET | `/notifications/unread-count` | any member | Number of unread notifications (for the bell badge) |
| POST | `/notifications/{id}/read` | any member | Mark one notification as read |
| POST | `/notifications/read-all` | any member | Mark all my notifications as read |

### Payments

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/payments` | `payment.read` | List payments with the received total for the filter |
| POST | `/payments` | `payment.record` | Record a payment against a tax invoice, a proforma (advance) or a customer (on account) |
| GET | `/payments/{id}` | `payment.read` | Get a payment / receipt |
| POST | `/payments/{id}/void` | `payment.void` | Void a payment (e.g. bounced cheque); the invoice balance is restored |

### Products

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/product-categories` | `product.read` | All categories (flat list with parentId; build the tree on the client) |
| POST | `/product-categories` | `product.manage` | Create a category or subcategory |
| PATCH | `/product-categories/{id}` | `product.manage` | Rename or move a category |
| DELETE | `/product-categories/{id}` | `product.manage` | Delete an empty category |
| GET | `/products` | `product.read` | Search products |
| POST | `/products` | `product.manage` | Create a product (optionally with specifications) |
| GET | `/products/{id}` | `product.read` | Get a product with its category and specifications |
| PATCH | `/products/{id}` | `product.manage` | Update a product |
| DELETE | `/products/{id}` | `product.manage` | Delete a product (existing quotations and invoices keep their copy) |
| GET | `/products/{id}/specifications` | `product.read` | Technical specifications of a product |
| PUT | `/products/{id}/specifications` | `product.manage` | Replace all specifications of a product |
| POST | `/products/{id}/specifications` | `product.manage` | Add one specification |
| PATCH | `/products/{id}/specifications/{specId}` | `product.manage` | Update one specification |
| DELETE | `/products/{id}/specifications/{specId}` | `product.manage` | Remove one specification |
| GET | `/product-attributes` | `product.read` | Custom product attributes defined by the organisation |
| POST | `/product-attributes` | `product.manage` | Define a custom product attribute (text, number, select or yes/no) |
| PATCH | `/product-attributes/{id}` | `product.manage` | Rename an attribute or change its options (the key and type are fixed) |
| DELETE | `/product-attributes/{id}` | `product.manage` | Delete an attribute and its values on every product |
| POST | `/products/{id}/files` | `product.manage` | Upload a product image (JPEG, PNG, WebP up to 5 MB) or PDF document (up to 15 MB) |
| GET | `/products/{id}/files/{fileId}/content` | `product.read` | Download a product image or document |
| PATCH | `/products/{id}/files/{fileId}` | `product.manage` | Rename a file or move it (sortOrder 0 makes an image the main image) |
| DELETE | `/products/{id}/files/{fileId}` | `product.manage` | Delete a product image or document |

### Proforma invoices

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/proforma-invoices` | `proforma.read` | List proforma invoices |
| POST | `/proforma-invoices` | `proforma.manage` | Create a draft proforma invoice (clearly not a tax invoice) |
| POST | `/proforma-invoices/preview` | `proforma.manage` | Calculate GST and totals without saving (for the document builder) |
| GET | `/proforma-invoices/{id}` | `proforma.read` | Get a proforma invoice with lines and advance payments |
| PATCH | `/proforma-invoices/{id}` | `proforma.manage` | Edit a draft proforma invoice |
| DELETE | `/proforma-invoices/{id}` | `proforma.manage` | Delete a draft proforma invoice |
| POST | `/proforma-invoices/{id}/issue` | `proforma.manage` | Issue: assigns the proforma number and freezes party and bank details |
| POST | `/proforma-invoices/{id}/cancel` | `proforma.manage` | Cancel (blocked while advance payments are recorded against it) |
| POST | `/proforma-invoices/{id}/convert-to-invoice` | `proforma.read` | Create the draft tax invoice for an issued proforma (needs invoice.manage) |

### Public QR enquiry form

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/public/qr/{code}` | public | Landing page content and form settings (counts a scan unless preview=true) |
| POST | `/public/qr/{code}/submissions` | public | Submit an enquiry |

### QR campaigns

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/qr-campaigns` | `qr.read` | List campaigns with scan, submission and lead counts |
| POST | `/qr-campaigns` | `qr.manage` | Create a campaign |
| GET | `/qr-campaigns/{id}` | `qr.read` | Get a campaign with its statistics |
| PATCH | `/qr-campaigns/{id}` | `qr.manage` | Update a campaign (dates, status) |
| DELETE | `/qr-campaigns/{id}` | `qr.manage` | Delete a campaign and deactivate its codes (leads are kept) |
| GET | `/qr-campaigns/{id}/codes` | `qr.read` | QR codes of a campaign with their public URLs |
| POST | `/qr-campaigns/{id}/codes` | `qr.manage` | Create a QR code |
| GET | `/qr-codes/{id}` | `qr.read` | Get a QR code |
| PATCH | `/qr-codes/{id}` | `qr.manage` | Update a QR code (label, product, assignment, active) |
| GET | `/qr-codes/{id}/image` | `qr.read` | Download the QR code image (SVG or PNG) pointing at the public enquiry page |
| GET | `/qr-submissions` | `qr.read` | Every enquiry form submission, including repeat submissions |

### Quotations

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/quotations` | `quotation.read` | List quotations (own/team/org scope by owner) |
| POST | `/quotations` | `quotation.manage` | Create a draft quotation; GST is calculated on the server |
| POST | `/quotations/preview` | `quotation.manage` | Calculate GST and totals without saving (for the quotation builder) |
| GET | `/quotations/{id}` | `quotation.read` | Get a quotation with its lines |
| PATCH | `/quotations/{id}` | `quotation.manage` | Edit a draft quotation (lines are replaced and recalculated) |
| DELETE | `/quotations/{id}` | `quotation.manage` | Delete a draft quotation |
| POST | `/quotations/{id}/send` | `quotation.manage` | Mark as sent (moves the lead to "quotation sent") |
| POST | `/quotations/{id}/accept` | `quotation.manage` | Record that the customer accepted |
| POST | `/quotations/{id}/reject` | `quotation.manage` | Record that the customer rejected, with a reason |
| POST | `/quotations/{id}/expire` | `quotation.manage` | Mark a sent quotation as expired |
| POST | `/quotations/{id}/revise` | `quotation.manage` | Create the next revision as a draft (same number, revision + 1) |
| POST | `/quotations/{id}/convert-to-proforma` | `quotation.read` | Create a draft proforma invoice from a sent or accepted quotation (needs proforma.manage) |
| POST | `/quotations/{id}/convert-to-invoice` | `quotation.read` | Create a draft tax invoice from an accepted quotation (needs invoice.manage) |

### Reference data

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/reference/gst` | any member | GST state codes, unit codes (UQC) and GST rates used by the forms |

### Reports

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/reports` | `report.read` | Reports available to you |
| GET | `/reports/{type}` | `report.read` | Run a report for a date range (JSON, or CSV with report.export) |

### Roles and permissions

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/permissions` | `role.read` | The permission catalogue, with the scopes each permission supports |
| GET | `/roles` | `role.read` | List roles with their permissions and member counts |
| POST | `/roles` | `role.manage` | Create a custom role |
| GET | `/roles/{id}` | `role.read` | Get a role |
| PATCH | `/roles/{id}` | `role.manage` | Rename a role or replace its permissions (the Administrator role is locked) |
| DELETE | `/roles/{id}` | `role.manage` | Delete a custom role that nobody holds |

### Users

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/users` | `user.read` | List members of the organisation |
| POST | `/users` | `user.manage` | Invite a user |
| GET | `/users/{id}` | `user.read` | Get a member by user id |
| PATCH | `/users/{id}` | `user.manage` | Change a member's roles, manager or status |

### Webhooks

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/webhooks/whatsapp/{accountId}` | public | Meta webhook verification handshake |

### WhatsApp

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/whatsapp/account` | `whatsapp.read` | Connected WhatsApp Business account (never includes tokens or secrets) |
| PUT | `/whatsapp/account` | `whatsapp.configure` | Connect or replace the WhatsApp Business account; secrets are stored encrypted |
| DELETE | `/whatsapp/account` | `whatsapp.configure` | Disconnect the WhatsApp account (conversations are deleted with it) |
| POST | `/whatsapp/account/verify` | `whatsapp.configure` | Check the connection with Meta and record Meta's reported status |
| GET | `/whatsapp/templates` | `whatsapp.read` | Message templates, their Meta approval status and the values they need |
| POST | `/whatsapp/templates/sync` | `whatsapp.configure` | Download templates and approval status from Meta |
| GET | `/whatsapp/inbox-summary` | `whatsapp.read` | Unread, assigned-to-me, unassigned and queued counts for the inbox |
| GET | `/whatsapp/conversations` | `whatsapp.read` | Inbox: conversations with their last message and 24-hour window state |
| GET | `/whatsapp/conversations/{id}` | `whatsapp.read` | One conversation with its consent state and what the caller may do |
| PATCH | `/whatsapp/conversations/{id}` | `whatsapp.assign` | Assign a conversation or link it to a lead or customer |
| POST | `/whatsapp/conversations/{id}/read` | `whatsapp.read` | Mark a conversation as read in the inbox |
| GET | `/whatsapp/conversations/{id}/messages` | `whatsapp.read` | The latest 300 messages of a conversation with delivery status |
| POST | `/whatsapp/conversations/{id}/messages` | `whatsapp.send` | Reply in a conversation (text inside the 24-hour window, otherwise a template) |
| GET | `/whatsapp/messages` | `whatsapp.read` | Message log: every message in scope with status, attempts and errors |
| POST | `/whatsapp/messages` | `whatsapp.send` | Send a WhatsApp message to a lead, customer or number |
| POST | `/whatsapp/messages/{id}/retry` | `whatsapp.send` | Send a failed message again (rules are checked again) |
| GET | `/whatsapp/messages/{id}/media` | `whatsapp.read` | Download a photo, document or voice note the customer sent |
| POST | `/whatsapp/documents` | `whatsapp.send` | Send a quotation, proforma, tax invoice or credit/debit note PDF on WhatsApp |
