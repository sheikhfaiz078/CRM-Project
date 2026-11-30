# Production-readiness audit

Date: 2026-11-29 · Code: working tree on branch `phase-4-qr-leads` (not committed) · Environment tested:
local only (Windows, Docker PostgreSQL 16, the API and web app built for production, a local stand-in for
Meta's WhatsApp API, a test e-mail transport and an in-memory stand-in for S3). Nothing was deployed to AWS.

## Verdict: not production-ready yet

No critical security, financial-calculation, data-isolation or invoice-integrity defect is known to remain
in the code: every one found in this audit was fixed and is covered by an automated test. The application is
still **not ready for production**, because the parts that only exist in AWS and at the providers have never
run:

| # | Blocker | What is needed |
|---|---|---|
| B1 | Not deployed: the AWS stacks have never been created, so the network, database, file bucket, monitoring, backups and pipeline are verified only by tests of the infrastructure code | AWS account verification, a paid plan (the Free plan's US$100 credits cannot fund it) and your approval of the cost (about US$70/month staging, US$250-320/month production). Then deploy staging per AWS_DEPLOYMENT.md section 6 |
| B2 | Sign-in is not connected: there is no Cognito user pool, so outside test mode nobody can sign in | Your approval to create the user pool (part of B1) |
| B3 | WhatsApp and e-mail are tested only against local stand-ins; no real message has been delivered | The Meta app, number and approved templates (MESSAGING_SETUP.md part B); SES domain, configuration set and production access (part C, billable) |
| B4 | GST documents have not been reviewed by a GST practitioner; e-invoicing (IRN), e-way bills and GSTR-1 export are not built | Practitioner review of GST_COMPLIANCE.md and sample PDFs; e-invoicing is mandatory if annual turnover exceeds ₹5 crore |
| B5 | On RDS the API would connect as the database owner. Tenant isolation still holds (every query runs as `crm_app` under row-level security, and a test proves it), but a separate login without owner rights is needed for defence in depth (F10) | A dedicated API database login, member of `crm_app` |
| B6 | Nothing since phase 4 is committed or reviewed; there is no tagged release to deploy | Your decision on commits and branches, then a review |

Once B1 to B6 are done, run the staging smoke tests and the live checks listed under "Go-live checklist".

## Business workflow (17 steps)

Tested end to end through the real API and PostgreSQL by `apps/api/test/business-journey.e2e-spec.ts`
(12 tests, all passing). The dashboard (step 17) was also checked in the browser.

| Step | Result | How it was checked |
|---|---|---|
| 1. Customer scans QR code | Pass | Landing page loads with product details (no prices), scan counted |
| 2. Customer submits enquiry | Pass | Public form with spam protection; WhatsApp consent recorded as opted in |
| 3. Lead is created | Pass | Lead with campaign source, awaiting assignment |
| 4. Admin assigns lead | Pass | Assignment recorded in history |
| 5. Executive receives notification | Pass | In-app notification for the executive |
| 6. Admin transfers lead | Pass | Transfer with reason, history kept |
| 7. New executive receives lead | Pass | New owner sees it; the previous owner gets 404 |
| 8. Executive schedules follow-up | Pass | Follow-up created, reminder scheduled |
| 9. Executive contacts customer on WhatsApp | Pass (stand-in) | Approved template, customer reply via signed webhook, free-text answer inside the 24-hour window |
| 10. Executive selects products | Pass | Product search |
| 11. Executive generates quotation | Pass | 2 × ₹45,000 at 18%: taxable ₹90,000, CGST ₹8,100, SGST ₹8,100, total ₹1,06,200 |
| 12. Customer receives quotation by WhatsApp and e-mail | Pass (stand-ins) | PDF sent as a WhatsApp document and an e-mail attachment; status becomes "sent" |
| 13. Proforma invoice is generated | Pass | Converted from the accepted quotation and issued (PI/…) |
| 14. Tax invoice is generated | Pass | Converted and issued with the next financial-year number (INV/…) |
| 15. Customer receives tax invoice | Pass (stand-ins) | E-mail and WhatsApp |
| 16. Payment is recorded | Pass | Overpayment (₹1,06,200.01) refused; ₹1,06,200 by bank transfer marks the invoice paid, balance ₹0.00; lead closed as won |
| 17. Dashboard reflects sales | Pass | Admin sees invoiced and collected ₹1,06,200, outstanding ₹0; the executive sees only their own figures and no finance |

"Stand-in" means the CRM's real code talked to a local imitation of Meta (or a test e-mail transport). Real
delivery is blocker B3.

## Other areas tested

| Area | Result | Evidence |
|---|---|---|
| Role permissions | Pass | Executives cannot administer, issue invoices, record payments or upload files (`audit`); custom roles and scopes (`admin`); dashboard scope own / team / organisation (`analytics`, `business-journey`) |
| Data isolation | Pass | Reads and writes of every record type from another organisation return 404 (`audit`); row-level security on every tenant table, queries run as a role that cannot bypass it (`security`) |
| Duplicate records | Pass | Leads and customers by mobile (with explicit override), duplicate SKUs (`sales`, `catalog`); WhatsApp messages and SES events stored once (`communication`, `messaging`) |
| Invalid inputs | Pass | A sweep of malformed bodies, IDs, dates and amounts gives 4xx, never 500 (`audit`); errors never leak internals (`security`) |
| GST calculations | Pass | Intra-state CGST + SGST, inter-state IGST from the place of supply, notes, paise rounding (`billing`, `billing-documents`, unit tests); GST summary reconciles with issued invoices (`analytics`). Practitioner review pending (B4) |
| Invoice numbering | Pass | Gapless per financial year and per organisation; drafts stay unnumbered; issued invoices cannot be changed (database trigger) |
| Concurrent invoice creation | Pass | Two organisations issuing at the same time: numbers 1-9 and 1-8 with no gaps or duplicates (`audit`); 300 invoices issued in sequence during the load test |
| WhatsApp webhook failures | Pass | Forged signatures, unknown numbers and malformed bodies rejected; unknown statuses ignored; temporary Meta errors retried (30 s, 2 min, 10 min, 30 min, at most 5 attempts), unknown outcomes never resent |
| E-mail delivery failures | Pass | Provider failures logged as failed (never reported as sent); bounces and spam complaints recorded from signed SNS events; "not configured" answered with 503 |
| S3 upload permissions | Pass (stand-in) | Uploads go only to the bucket, are served only to the owner organisation, and the object is deleted with the file; executives cannot upload. Bucket policy itself is verified by the infrastructure tests only (B1) |
| Unauthorized API requests | Pass | Every protected route refuses no token, a forged token and an expired token (`audit`); every route declares an access policy (deny by default) |
| Database backup and recovery | Pass (local) | `pg_dump` and restore into a new database: same row counts in every table, row-level security, triggers and migrations intact, issued invoices still immutable. On AWS: RDS automated backups 3 / 7 / 30 days (dev / staging / production), deletion protection and retained snapshots on staging and production, not yet exercised (B1) |
| Mobile responsiveness | Pass | 18 signed-in pages, the dashboard and the public QR form at 375 px: no horizontal overflow, no console errors; chart tooltips fit and work by tap |
| Application performance | Pass with notes | See "Performance" below |

## Bugs found and fixed in this audit

| # | Severity | Problem | Fix | Test |
|---|---|---|---|---|
| A1 | Critical | All signed-in users shared one rate limit: the web server called the API without the visitor's address, so after 120 page views per minute in total (all users of all companies) pages stopped showing data. Reproduced: page 121 of 140 failed | The web server passes on the visitor's forwarding chain; the API limits signed-in traffic per user (120 per endpoint per minute) with a high per-address ceiling (1,200) for shared offices, and anonymous traffic per address (120) | `audit`: one busy user is limited while a colleague on the same address is not; re-run through the web server: 160 page views by two users all succeed |
| A2 | High | Open redirect after sign-in: a `next` address such as `/\t/evil.example` sent the user to another site | `safeNext` resolves the address and keeps only same-site paths | `apps/web/test/safe-next.test.mjs` |
| A3 | High | An uploaded logo or product image the PDF engine cannot draw (for example an interlaced PNG) made every quotation and invoice PDF fail with an error | Logo upload refuses images that cannot be printed; the renderer leaves out any unprintable image; only inline PNG/JPEG data is ever drawn (no URLs or files) | `audit`, `pdf-renderer.spec` |
| A4 | Medium | The public QR form's spam limit used the first address in `X-Forwarded-For`, which a visitor can write themselves | The full chain is passed on; the API takes the address added by the trusted proxy | `audit` |
| A5 | Medium | No Content-Security-Policy or HSTS on the web app (F2) | Both added for production builds (frames, plugins and foreign scripts blocked) | Header check in the browser |
| A6 | Medium | Dependency `effect` < 3.22.1 (ReDoS, GHSA-7589-6fvf-x4pw) pulled in by Prisma | Version override in `pnpm-workspace.yaml` | `pnpm audit --prod`: no known vulnerabilities |
| A7 | Medium | Dashboard charts showed monthly collections to roles that may read invoices but not payments | Collections only with `payment.read`, as on the summary | `analytics` |
| A8 | Medium | The dashboard page was still the early placeholder, so step 17 was not visible in the app | Real dashboard: period filter, sales and billing figures, invoiced/collected and leads charts with legend, tooltips and table view, leads by source and status | Browser check, desktop and phone |
| A9 | Low | Monthly chart queries read every lead and invoice ever recorded | Only the chart window is read | 581 ms to 345 ms median under load |

## Security

In place and tested: Cognito JWT verification, deny-by-default access policy on every route, role
permissions with own / team / organisation scope, PostgreSQL row-level security on every tenant table,
encrypted WhatsApp credentials (never returned), HMAC-verified WhatsApp webhooks, signature-verified SNS
events, per-user and per-address rate limits, spam protection on the public form, security headers with CSP
and HSTS, private S3 bucket, private encrypted RDS with TLS enforced (infrastructure code).

Open:

| # | Severity | Issue | Recommendation |
|---|---|---|---|
| S1 | High (before go-live) | API database login is the owner (B5, F10) | Separate login, member of `crm_app` |
| S2 | Medium | No AWS WAF in front of CloudFront (F17) | Managed rule set and a rate-based rule |
| S3 | Medium | Without a custom domain, CloudFront uses its default certificate and the hop from CloudFront to the load balancer is HTTP inside AWS (F17) | Custom domain with HTTPS to the load balancer |
| S4 | Medium | The CSP allows inline scripts (needed by Next.js streaming) | Nonce-based CSP later |
| S5 | Low | Swagger UI is reachable at `/api/docs` in production. The repository and `openapi.json` are public already | Optionally switch it off in production |
| S6 | Low | Four moderate advisories in development-only packages (`glob`, `minimatch` under Jest); not in the production images | Update Jest when a fixed release is out |
| S7 | Info | Production uses a single NAT Gateway (F17) | Second NAT Gateway for zone resilience |

## Performance

Measured on the developer laptop (API, web app and PostgreSQL in Docker on one machine) with 30,000 leads,
120,000 lead activities, 13,334 follow-ups, 25,007 notifications and about 330 issued invoices in one
organisation; 10 requests at a time for the API, 5 at a time for pages. Figures are indicative; AWS sizing
will differ.

| Operation | Median | 95th percentile |
|---|---|---|
| Create, issue an invoice, record a payment | 40-90 ms | 55-130 ms |
| Lead list, filters, details, follow-ups, notifications | 50-150 ms | 80-235 ms |
| Dashboard summary | 95-115 ms | 125-210 ms |
| Dashboard charts, 12 months (after fix A9) | 345 ms | 436 ms |
| All 13 reports for the financial year | 50-170 ms | 55-250 ms |
| Lead search by name or mobile | 430-550 ms | 650-730 ms |
| Invoice PDF | 370-750 ms | 480-1,040 ms |
| Server-rendered pages | 210-670 ms | 320-900 ms |

Open:

| # | Issue | Recommendation |
|---|---|---|
| P1 | Lead search reads all of the organisation's leads (about 35-50 ms per query with 30,000 leads, more under load). Trigram indexes were tried and removed: PostgreSQL does not use them for `ILIKE` under row-level security | Fine up to tens of thousands of leads per organisation; beyond that a search function or a search column |
| P2 | PDFs are drawn on every request (CPU-bound) | Cache the PDF of issued documents, which never change |
| P3 | The `pg` driver warns that some services run several queries at once on one transaction connection (F12) | Run them one after another before upgrading to `pg` 9 |

## AWS deployment status

Not deployed. Prepared and tested locally: CDK stacks for development, staging and production (private
subnets, internal load balancer behind CloudFront, Fargate, encrypted RDS PostgreSQL 16 with TLS, private
S3 bucket, Cognito, Secrets Manager, alarms and logs), container images, a migration runner, a GitHub
Actions pipeline with smoke tests and the runbook AWS_DEPLOYMENT.md. Waiting for account verification, a paid
plan and your approval of the cost (B1). No AWS resource was created, changed or deleted in this audit.

## Features

Completed (API, database and web screens): QR campaigns and the public enquiry form; leads with assignment,
transfer, search, filters and export; follow-ups and reminders; product catalogue; quotations, proforma and
GST tax invoices with branded PDFs, payments, credit and debit notes; WhatsApp inbox, templates, retries and
opt-in/opt-out; e-mail with delivery tracking; company settings; notifications; the dashboard.

Built in the API but without web screens yet: customer management (F11), users, roles and audit log
administration (phase 3), reports with CSV export (phase 13).

Pending: lead import (F8); e-invoicing, e-way bills, GSTR-1 export and other GST items (F6); scheduled
quotation expiry and automatic payment reminders (F7); WhatsApp extras (F15); migration from the PHP CRM
(phase 16).

## Test results

| Suite | Result |
|---|---|
| Formatting, lint, typecheck, production build (`pnpm check`) | Pass |
| API unit tests | 100 passed |
| Web unit tests | 5 passed |
| Infrastructure tests | 35 passed |
| End-to-end tests (real PostgreSQL) | 178 passed in 14 suites |
| Dependency audit (production) | No known vulnerabilities |

## Go-live checklist

1. Approve commits and review (B6).
2. AWS: verification, paid plan, cost approval; deploy staging; run migrations and smoke tests (B1, B2).
3. Create the API database login (B5).
4. Connect Meta and SES; send real messages to your own phone and mailbox (B3).
5. GST practitioner review; decide on e-invoicing (B4).
6. Restore an RDS snapshot into a scratch instance once, to prove recovery on AWS.
7. Re-run the load test against staging with realistic data; set alarms on latency and 5xx.
8. Then production, with WAF and a custom domain (S2, S3).
