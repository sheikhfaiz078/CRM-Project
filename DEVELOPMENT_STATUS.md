# Development Status – Enterprise CRM Platform

Last updated: 2026-11-29
Plan: [docs/platform/DEVELOPMENT_PLAN.md](docs/platform/DEVELOPMENT_PLAN.md) ·
GST checklist: [docs/platform/GST_COMPLIANCE.md](docs/platform/GST_COMPLIANCE.md) ·
WhatsApp and e-mail set-up: [docs/platform/MESSAGING_SETUP.md](docs/platform/MESSAGING_SETUP.md) ·
AWS deployment: [docs/platform/AWS_DEPLOYMENT.md](docs/platform/AWS_DEPLOYMENT.md) ·
Production-readiness audit: [docs/platform/PRODUCTION_READINESS.md](docs/platform/PRODUCTION_READINESS.md) ·
Architecture: [docs/platform/ARCHITECTURE.md](docs/platform/ARCHITECTURE.md) ·
Database & ER diagrams: [docs/platform/DATABASE.md](docs/platform/DATABASE.md) ·
API: [docs/platform/API.md](docs/platform/API.md) ·
Local setup: [docs/platform/LOCAL_DEVELOPMENT.md](docs/platform/LOCAL_DEVELOPMENT.md)

Legend: ⬜ not started · 🟨 in progress · ✅ done and tested · ⛔ blocked

## Current state

- **Phase 1 (project setup)** is complete on branch `phase-1-setup`.
- **Backend and database for phases 2–13** are built on branch `phase-2-backend` (on top of Phase 1):
  complete PostgreSQL schema with row-level security, Cognito authentication, role-based access control and
  141 REST endpoints, verified by 37 unit tests and 106 end-to-end tests against real PostgreSQL.
- **Phases 4–6 complete (QR enquiries, lead management, follow-ups)** on branch `phase-4-qr-leads`
  (on top of `phase-2-backend`): campaign landing pages, spam protection, lead export, follow-up reminders,
  and the web screens for sign-in, QR campaigns, the public enquiry form, leads, the lead details page and
  follow-ups. Now 143 endpoints, 37 unit tests and 118 end-to-end tests, plus a browser walkthrough
  from QR scan to closure (below).
- **Phases 7, 9 and 10 complete (products, quotations, proforma and GST tax invoices)**, built on top of
  the phase 4 work: product images, PDF documents and custom attributes; branded PDFs for every billing
  document; sending them by e-mail (attached) and WhatsApp; credit and debit notes; company GST settings
  with a readiness checklist; and all the web screens. Now 172 endpoints, 77 unit tests and 135
  end-to-end tests, plus a browser walkthrough from product set-up to a paid invoice with a credit note.
- **Phases 11 and 12 complete in code (WhatsApp Business Cloud API, Amazon SES)**: WhatsApp inbox with
  assignment-based access, templates with their values checked, media, opt-in/opt-out rules, automatic
  retries of temporary Meta failures, message log, payment reminders by WhatsApp and e-mail, branded HTML
  e-mails, SES delivery/bounce/complaint tracking through SNS, and a messaging set-up page. Now 184
  endpoints, 97 unit tests and 155 end-to-end tests, plus a browser walkthrough against a local stand-in for
  Meta. **Not yet connected to a real Meta app or SES account** (needs your Meta account and, for SES, your
  approval of AWS changes and costs): see [MESSAGING_SETUP.md](docs/platform/MESSAGING_SETUP.md).
- **Phase 15 prepared, not deployed (AWS)**: AWS CDK infrastructure for development, staging and production
  (`infra/`, 35 tests), images with the RDS certificate bundle and a migration runner, a full-stack Docker
  Compose profile, a GitHub Actions release pipeline with smoke tests, file storage in S3, and the runbook
  [AWS_DEPLOYMENT.md](docs/platform/AWS_DEPLOYMENT.md) with the cost estimate. Nothing has been created in
  AWS: the account is still being verified, is on the Free plan (US$100 credits) and the deployment needs
  your approval.
- **Production-readiness audit (2026-11-29)**: the 17-step business journey, permissions, isolation,
  invalid input, GST, numbering under concurrency, webhook and e-mail failures, uploads, backups, mobile
  layouts and performance were tested; 9 defects were fixed (one critical: all signed-in users shared one
  rate limit) and the real dashboard was built. Verdict: **not production-ready yet**, because AWS,
  sign-in, WhatsApp/SES and the GST review are not live. See
  [PRODUCTION_READINESS.md](docs/platform/PRODUCTION_READINESS.md).
- All work since phase 4 is in the working tree; committing it (and how to split it into branches) is
  waiting for your decision.
- No branch is merged into `main` yet (waiting for your review).
- **AWS:** nothing new created. Local development uses Docker PostgreSQL. Amazon RDS comes in Phase 15
  (decision D3). The web sign-in is built, but it can only be used once a dev Cognito user pool exists
  (needs your approval); until then the sign-in page says that sign-in is not set up.
- The **PHP GymSales CRM** is unchanged. Its Lightsail server (`gymcrm-sydney`, 52.65.71.244) received the
  kernel security update and restart on 2026-11-27; the web installer (`install.php`) has not been run yet.

## Phases

| # | Phase | Backend (API + DB) | Web screens | Notes |
|---|---|---|---|---|
| 0 | Requirements, architecture, ER diagrams, plan | ✅ | n/a | `docs/platform/` |
| 1 | Architecture & project setup | ✅ | ✅ shell | Monorepo, CI, Docker |
| 2 | Database design & authentication | ✅ | ✅ | Sign-in (Cognito PKCE), organisation picker, session refresh; Cognito pool not created yet (approval needed); RLS live |
| 3 | Admin dashboard & role management | ✅ | 🟨 | Dashboard (figures, charts, period filter), notifications, account menu and company settings (GST, logo, bank, numbering) done; users, roles and audit screens not built |
| 4 | QR code enquiry management | ✅ | ✅ | Campaigns with landing pages, product QR codes, PNG/SVG downloads, scan and enquiry statistics, mobile form with spam protection |
| 5 | Lead management & lead transfers | ✅ | ✅ | Search, filters, CSV export, assignment, transfer with reason, full details page; CSV/Excel import not built yet |
| 6 | Follow-up management | ✅ | ✅ | Today, overdue and upcoming lists; reminders sent as in-app notifications |
| 7 | Product catalogue | ✅ | ✅ | Categories and subcategories, SKU and product code, GST unit codes, rates and HSN, specifications, custom attributes, images and PDF documents (stored in PostgreSQL), search and filters |
| 8 | Customer management | ✅ | 🟨 | Contacts, addresses, GSTIN validation, duplicates, 360° timeline; only a quick "new customer" form inside the document builder so far |
| 9 | Quotation management | ✅ | ✅ | Builder with live server-side GST, branded PDF with logo, specifications and images, e-mail and WhatsApp sending, status tracking, revisions, conversion |
| 10 | Proforma & GST tax invoices | ✅ | ✅ | Separate series, PDFs (invoice copies per rule 48), payments, credit and debit notes; e-invoicing, e-way bills and GSTR-1 not built; see GST_COMPLIANCE.md for the accountant review |
| 11 | WhatsApp Business Cloud API | ✅ | ✅ | Inbox, assignment, templates, media, opt-in/out, retries, logs, document and payment-reminder sending; live test against Meta needs your Meta app and number |
| 12 | Email (Amazon SES) | ✅ | ✅ | Branded HTML e-mails, reminders, delivery/bounce/complaint events via SNS, set-up check; SES identity, configuration set and SNS topic not created (needs approval) |
| 13 | Reports & analytics | ✅ | 🟨 | Dashboard screen done; 13 reports with CSV export in the API, report screens not built |
| 14 | Security testing & QA | 🟨 | 🟨 | Production-readiness audit done locally (PRODUCTION_READINESS.md); repeat on staging after deployment |
| 15 | AWS production deployment | 🟨 | n/a | Infrastructure code, images, pipeline, smoke tests and runbooks ready and tested locally; not deployed: account verification, paid plan and cost approval pending (about US$70/month staging, US$250-320 production) |
| 16 | Migration from PHP CRM & extra modules | ⬜ | ⬜ | Decision D4 |

## Backend for phases 2–13 – what was built and how it was verified

| Area | What exists | Verified by |
|---|---|---|
| Database | 47 tables in normalised design (43 tenant tables), enums, indexes, unique numbers; 6 migrations | Migrations applied to `crm_dev` and `crm_test`; CI applies them to a fresh database |
| Tenant isolation | PostgreSQL row-level security on every tenant table; requests run as role `crm_app` with `app.current_org_id`; services also filter by organisation | Tests: other organisations get 404 on every module; RLS present on every tenant table; `crm_app` cannot bypass RLS; cross-organisation insert rejected by PostgreSQL |
| Authentication | Cognito JWT verification (JWKS, issuer, expiry, token use, client), PKCE code exchange, refresh, logout, first-sign-in linking by verified e-mail, `org:create` command for the first administrator | 11 e2e tests incl. forged, expired and wrong-client tokens, unlinked and disabled accounts |
| Authorisation | 48 permissions, 4 default roles, own/team/org scopes, deny-by-default guard | Test fails if any route lacks a policy; per-role allowed/forbidden cases in every module |
| Validation & docs | Zod schemas validate every body/query/param and generate the OpenAPI document (Swagger at `/api/docs`, snapshot `docs/platform/openapi.json`) | OpenAPI test covers every module |
| Errors | One error shape with stable codes and request id; Prisma/database errors mapped; no internals leaked | Tests on validation, 404/409/422 codes and response shape |
| Lists | Pagination, filtering and whitelisted sorting on every list | Tests incl. rejected sort fields |
| Audit | Append-only audit log written in the same transaction (before/after, user, IP, request id); secrets stripped | Tests for user, settings, transfer, invoice and payment actions |
| Financial integrity | GST engine (integer paise) with unit tests for invoices and credit/debit notes; invoice and note issue in locked transactions with gapless per-FY numbers; database triggers make issued invoices and notes immutable; payments lock the invoice and respect credit and debit notes | 12 invoices issued concurrently → consecutive unique numbers; 3 concurrent payments → no overpayment; direct database edits of issued invoices and notes rejected; credits above the invoiced value or quantity rejected |
| Integrations | WhatsApp (encrypted tokens, templates and their values, 24-hour window, opt-in for business-initiated messages, opt-out, assignment scopes, signed idempotent webhook, automatic retries); SES e-mail with branded HTML, signed SNS delivery events; consent records | Tests against a local stand-in for the Meta API, a fake e-mail transport and RSA-signed SNS messages; no fake success: failures are recorded and returned as 502, temporary Meta failures as 202 "queued" |

## Phases 4–6 – QR enquiries, leads and follow-ups: how they were verified

**Automated.** The end-to-end test `apps/api/test/qr-to-closure.e2e-spec.ts` runs the whole journey against
real PostgreSQL: campaign and product QR code → scan → spam checks (missing/forged/expired token, too fast,
honeypot, per-number limit) → enquiry and lead with campaign source → fixed assignment and notification →
call note and follow-up → transfer with reason (ownership history, follow-ups move, both executives
notified) → reminder sent once and again after rescheduling → follow-up completed → closed as won →
campaign statistics; plus closing as lost (reason required, follow-ups cancelled) and the CSV export.

**In the browser** (production build, test-mode sign-in tokens, real API and database), as a manager and
two executives:

| Step | Result |
|---|---|
| Create campaign "Gym Expo Mumbai 2026" with landing text, accent colour and a product QR code fixed to one executive | Saved; QR image shown; PNG and SVG download with proper file names |
| Open the QR link on a phone-sized screen | Landing page with product specifications (no price); validation errors keep what was typed |
| Submit the enquiry | Reference ENQ-000001 and the campaign's thank-you message |
| Executive A | Sees LD-000001 with a notification; logs a call; schedules a follow-up |
| Manager transfers to executive B with a reason | Ownership history and transfer reason shown; follow-up moves to B; B is notified; A no longer sees the lead |
| Executive B completes the follow-up, closes the lead as won | Timeline shows each step in local time |
| Manager | Campaign shows 3 scans, 1 enquiry, 1 lead, 1 won; lead filters and CSV export work |

Issues found in the walkthrough and fixed: forms cleared after a failed submission; page wider than the
screen; notification count not refreshed after opening a notification; status dialog showing an old status;
lead tabs overlapping the content on narrow screens; follow-up times written as UTC in the timeline; an error
page instead of the sign-in page when an old session cookie meets an environment without Cognito.

## Phases 7, 9 and 10 – products, quotations, proforma and tax invoices: how they were verified

**Automated.** `apps/api/test/billing-documents.e2e-spec.ts` (17 tests, real PostgreSQL, stand-ins for Meta
and Amazon SES): GST readiness and logo upload (an HTML file renamed to .png is rejected); custom
attributes (required, choice lists, numbers) and category trees; product code uniqueness and GST rate
validation; search by code, parent category, rate, HSN and attributes; images and PDFs detected by content;
quotation with exact CGST/SGST; PDF for every document; e-mail with the PDF attached marks the quotation
sent; quotation → proforma → advance → tax invoice with the advance applied, without re-entering data;
three invoice copies; credit note (exact tax, number, balance), over-credit by value or quantity rejected,
debit note issued and cancelled, overpayment against the net balance rejected; notes immutable in the
database; IGST on notes for inter-state invoices; WhatsApp document inside the window and template with a
document header outside it; executives who cannot see invoices cannot send them. Unit tests cover the note
tax engine, exact decimal helpers, Indian number formatting, HSN tax summary, the credit note deadline,
GST rates and units, file type detection and PDF rendering.

**In the browser** (production build, test-mode sign-in, real API and database) as administrator and
accounts user:

| Step | Result |
|---|---|
| Settings: legal name, GSTIN, address, signatory, bank details, logo | Saved; state and PAN taken from the GSTIN; checklist turns green except the HSN warning for an old product |
| Product attributes and categories | "Warranty (months)" required number attribute; Cardio > Treadmills |
| New product without the required attribute | Field error on Warranty, typed values kept; saved after entering 24 |
| Image, PDF brochure and two specifications | Uploaded and shown; brochure downloads as `T9-brochure-2026.pdf` |
| New quotation, new customer from the builder (GSTIN of state 27, wrong state chosen) | API refused "The GSTIN belongs to state 27"; saved after correcting |
| Two treadmills with 5% discount plus installation charge | Live totals from the server: taxable 3,56,500, CGST and SGST 32,085 each, total 4,20,670 |
| Quotation PDF | Logo, product image and specifications, CGST/SGST per line, amount in words, signatory |
| E-mail without SES configured | Honest error "E-mail (Amazon SES) is not configured"; quotation stays a draft |
| Sent, accepted, proforma created and issued, advance 1,00,000 | PI/26-27/0001; "This is not a tax invoice" shown; balance 3,20,670 |
| Tax invoice from the proforma, issued | INV/26-27/0001, advance applied, part paid, locked |
| Credit note for one returned treadmill | CN/26-27/0001 for 2,07,385 (CGST and SGST 15,817.50 each); balance 1,13,285 |
| Invoice and credit note PDFs | Duplicate-for-transporter marking, references, HSN summary, bank details; note cites section 34, the invoice and the reason |
| Accounts user pays the balance | 0.01 over refused; exact balance recorded; invoice Paid |

Issues found in the walkthrough and fixed: state list out of order; zero rows (cess, round off) shown;
page wider than the screen because of the top bar search; the items table running past the PDF margin;
place of supply wrapping in the PDF header; a guessed SAC code on new charge lines; the quick customer
form not taking the state from the GSTIN; an API message naming the field "unitPrice"; the upload form not
clearing after a successful upload; file names keeping folder parts ("../../") when building a safe name.

## Phases 11 and 12 – WhatsApp and e-mail: how they were verified

**Automated.** `apps/api/test/messaging.e2e-spec.ts` (20 tests, real PostgreSQL, a local stand-in for Meta's
Graph API, a fake SES transport and RSA-signed SNS messages): executives see and message only their own
conversations (404/403 for others, bare numbers refused); managers see their team and unassigned numbers and
assign within their team (with a notification); photos, button replies and reactions are stored and photos
are served through the API; WhatsApp's own "stop promotions" setting opts out; template values are checked
before Meta is called; a rate-limited send is queued (202) and resent with the identical request; five
outage answers lead to "failed" and a person can send again; a send without Meta's answer is never retried;
an opt-out cancels a queued retry; interrupted sends are flagged; e-mail and WhatsApp payment reminders
(template outside the window, PDF inside it, delivery and read receipts in the history, refused once paid);
SNS subscription confirmation, foreign topic (403), forged signature or certificate address (401),
delivery, bounce (a late delivery does not hide it), complaint (opt-out), duplicate events, early events
matched by tag, the SES status page. `communication.e2e-spec.ts` and `billing-documents.e2e-spec.ts` cover
the opt-in rule for templates and the branded document e-mails. Unit tests: `whatsapp-policy.spec.ts`,
`email-templates.spec.ts`, `ses-events.spec.ts`.

**In the browser** (production build, test-mode sign-in, real API and database, Meta replaced by a local
stand-in labelled "Local test stand-in"; nothing reached WhatsApp):

| Step | Result |
|---|---|
| Inbox | Two conversations with unread counts; tabs Mine, Unassigned, Unread; opening a conversation marks it read |
| Customer conversation | Photo (opens through the API), reply with read receipt, payment reminder with the invoice PDF and caption, window and consent badges |
| Reply in the window | Sent; shown with a tick |
| Unknown number | Unassigned; failed message shows Meta's reason and "Send again", which succeeded (2 attempts in the log); assigned to an executive from the inbox |
| Template mode | Only approved templates without a document header offered; value {{1}} pre-filled with the contact's name; live preview |
| Message log | Statuses, attempts and errors; links back to the conversation |
| Settings, Messaging | Connection, Meta verification, approved templates, webhook address; template table with values and usability; SES "not configured" explained |
| Invoice payment reminder | E-mail: honest "SES is not configured", nothing logged as sent; WhatsApp: caption suggested from the invoice, sent, listed under Payment reminders |

Issues found in the walkthrough and fixed: the "Sent" message of one conversation carried over to the next
conversation's composer; received messages showed when they were stored instead of Meta's time; the e-mail
note and WhatsApp caption of the reminder dialog shared one field.

## Open follow-ups

| # | Item | Phase |
|---|---|---|
| F1 | API image is ~770 MB because pnpm installs `@prisma/client`'s optional peers. Bundle the API or prune peers to get near 250 MB | 15 |
| F2 | Done 2026-11-29: Content-Security-Policy and HSTS in production builds. A nonce-based CSP (no inline scripts) is a later improvement | 14 |
| F3 | Run `install.php` on the PHP CRM Lightsail server if you want to use it meanwhile (decision D5) | – |
| F4 | Create the dev Cognito user pool (needs your approval) so the web sign-in (already built) can be used end to end | 2 |
| F5 | Files go to the private S3 bucket when `FILES_BUCKET` is set (AWS) and stay in PostgreSQL otherwise. Files uploaded before the switch stay in PostgreSQL (both are read); no bulk move needed | 7, 15 |
| F6 | GST items not built: e-invoicing (IRN/QR via an IRP/GSP), e-way bills, GSTR-1 export, receipt vouchers for advances, exports/SEZ, reverse charge, digitally signed PDFs. See GST_COMPLIANCE.md | 10 |
| F7 | Scheduled quotation expiry and scheduled (automatic) payment reminders. Follow-up reminders (in-app) and payment reminders sent by a person (e-mail, WhatsApp) are done | 6, 9, 12 |
| F8 | Lead CSV/Excel import with row-level error report | 5 |
| F9 | Create the SES domain identity (DKIM, MAIL FROM, DMARC), configuration set, SNS topic and subscription, IAM policy, and request production access, per MESSAGING_SETUP.md part C. Needs your approval (billable) | 12, 15 |
| F10 | On RDS, give the API its own database login that is a member of `crm_app` (not the migration owner) | 15 |
| F11 | Customer management screens (list, details, contacts, addresses); today customers are created from leads or the document builder | 8 |
| F12 | The `pg` driver warns that several queries run at once on one transaction connection (`Promise.all` inside `TenantDb.run`, used across services). Run those queries one after another before upgrading to `pg` 9 | 14 |
| F13 | Have a GST practitioner review GST_COMPLIANCE.md and a sample of printed documents before go-live | 10 |
| F14 | Connect the real WhatsApp Business number (Meta app, system-user token, webhook, approved templates) per MESSAGING_SETUP.md part B, then a live test with your own phone | 11 |
| F15 | WhatsApp extras not built: read receipts to customers, templates with image/video headers or URL variables, storing customers' media in the CRM, several numbers per organisation | 11 |
| F16 | AWS: once verification finishes and the plan and costs are approved, deploy per AWS_DEPLOYMENT.md section 6 (bootstrap, shared stack, images, staging, migrations, smoke tests); then GitHub environments and `AWS_DEPLOY_ROLE_ARN` for the pipeline | 15 |
| F17 | AWS hardening options: custom domain (HTTPS to the load balancer, own certificate policy), AWS WAF on CloudFront, a second NAT Gateway in production | 15 |
| F18 | Lead search reads all of an organisation's leads (row-level security stops PostgreSQL from using trigram indexes for `ILIKE`); fine to tens of thousands of leads, then add a search function or column | 14 |
| F19 | Cache the PDFs of issued documents (they never change) to save CPU | 14 |

## Known risks

- AWS Free plan credits (US$100) cannot fund the production architecture; plan upgrade required before Phase 15.
- GST and e-invoicing rules change; configurable rules plus professional review are required before go-live.
- WhatsApp templates need Meta approval; messaging depends on Meta's policies and the customer's consent.
- Windows Smart App Control blocks unsigned developer tools; prefer tools with signed binaries or pure JavaScript.
