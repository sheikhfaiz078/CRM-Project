# Enterprise CRM Platform – Development Plan

Status: **PLAN, awaiting approval of the decisions in section 4**.
Architecture: [ARCHITECTURE.md](ARCHITECTURE.md) · Database: [DATABASE.md](DATABASE.md) · Progress: [../../DEVELOPMENT_STATUS.md](../../DEVELOPMENT_STATUS.md)

The build follows the 15 phases of the master prompt. Each phase ends only when its **exit checks** pass:
the app runs, the new tests pass, all earlier tests still pass, migrations apply cleanly to an empty
database and to the previous phase's database, and `DEVELOPMENT_STATUS.md` is updated.
Nothing is deployed to production until Phase 14 (security & QA) is complete.

---

## 1. Development environment on this PC (checked 2026-11-27)

| Tool | Found | Plan |
|---|---|---|
| Node.js | v24.19.0 ✔ | Use it locally; containers pin Node 22 LTS |
| pnpm | not installed | Installed per user: `npm install -g pnpm@10.34.9` |
| Docker | Docker Desktop installed 2026-11-27 (engine 29.9.3). Virtualization was on all along (Windows' hypervisor hides it from the firmware check) | Local PostgreSQL runs in Docker Compose; images are built and tested locally and in CI |
| PostgreSQL | via Docker | **PostgreSQL 16** container from `docker-compose.yml` (decision D2 updated at your request: Docker instead of a native install) |
| Smart App Control | **on** | Blocks unsigned binaries such as Turborepo's; the build uses pnpm workspace commands instead. Leave it on |
| RAM / disk | 7.7 GB / 200 GB free on D: | Enough for Next.js + NestJS + PostgreSQL in development |

---

## 2. Phases

| # | Phase | Main deliverables | Exit checks (automated unless noted) |
|---|---|---|---|
| 1 | Architecture & project setup | pnpm/Turborepo monorepo; `apps/api` (NestJS, Swagger at `/api/docs`, `/health`); `apps/web` (Next.js, Tailwind, shadcn/ui, Lucide, light/dark theme, app shell with sidebar/topbar); `packages/db` (Prisma connected to PostgreSQL); `packages/shared`, `packages/config`; Dockerfiles for api/web; `docker-compose.yml`; `.env.example` files; GitHub Actions CI (lint, type-check, test, build images) | `pnpm build` and `pnpm test` pass locally and in CI; api `/health` returns 200 with DB check; web renders the shell; Swagger loads; no secrets in Git |
| 2 | Database design & authentication | Full Prisma schema for identity/tenancy + migrations; RLS policies; Cognito integration (dev user pool) with PKCE sign-in, HttpOnly session cookies, MFA; `TokenVerifier` test double; organisations, users, memberships, roles, permissions seed | Sign in/out works against the dev Cognito pool; protected routes reject anonymous calls; **RLS isolation tests** pass; password/MFA policy verified (manual) |
| 3 | Admin dashboard & role management | Users & invitations, role editor with permission matrix, team (manager) hierarchy, company settings, audit log viewer, notification centre; dashboard skeleton fed by real (empty) queries | Permission tests for each default role (allowed + forbidden cases per endpoint); audit entries written for every admin change |
| 4 | QR enquiry management | QR campaigns & codes, PNG/SVG download, per-code tracking, public mobile enquiry page `/q/[code]`, enquiry numbers, spam protection (honeypot, timing, rate limits), duplicate handling, admin notification, auto/round-robin or manual assignment | E2E: scan URL → submit → lead appears with campaign source; duplicate within 24 h updates instead of duplicating; rate limit returns 429; invalid input rejected |
| 5 | Lead management & transfers | Lead list (search, filters by status/executive/date/source), detail page with timeline, manual create/edit, bulk assign with permission checks, **transfer workflow** (new executive + mandatory reason + confirm + notify + history), CSV/Excel import with validated template, permitted export | Transfer history is append-only; executives cannot see others' leads; import rejects bad rows with a row-level error report |
| 6 | Follow-up management | Schedule/reschedule/complete, priorities, today/overdue views, in-app reminders, optional e-mail/WhatsApp reminders (consent-aware), communication history | Overdue logic tested across time zones; reminder job idempotent; completion recorded in timeline |
| 7 | Product catalogue | Categories/subcategories, products, multiple images, custom specification attributes, technical PDFs, units, GST rate, HSN, purchase price behind permission, S3 presigned uploads | Upload validation (type/size/sniffing); purchase price hidden without `product.cost.read`; search/filter tests |
| 8 | Customer management | Customers, multiple contacts, billing/shipping addresses, GSTIN/PAN validation, de-duplication, 360° timeline (enquiries, quotations, invoices, payments, WhatsApp, follow-ups) | Duplicate detection tests; lead → customer conversion keeps history |
| 9 | Quotation management | Quotation builder (products, quantities, rates, discounts, shipping/other charges, terms, validity, payment terms), **server-side GST** via `packages/gst`, revisions, statuses, branded PDF, conversion to proforma | **GST test suite**: intra-state (CGST+SGST), inter-state (IGST), discounts, cess, rounding, zero-rated; PDF snapshot tests |
| 10 | Proforma & GST invoices | Proforma invoices (clearly marked), tax invoices with FY-wise gapless numbering, place of supply, amount in words, immutability trigger, cancellation records, credit/debit notes, payments & receipts, outstanding/ageing, e-invoice provider interface (no-op) | Concurrency test: 50 parallel issues → no gaps/duplicates; immutability trigger blocks edits; payment status transitions tested |
| 11 | WhatsApp integration | Account settings (token via KMS, never returned), template sync & approval status, send text/template/document, webhook (signature verified, idempotent), delivery/read status, inbox linked to leads/customers, 24-hour window & opt-in/out enforcement, Meta-verified status as recorded field only | Webhook signature/idempotency tests; window/consent rules tested; live test against Meta test number (manual, needs your Meta app) |
| 12 | Email integration | SES sending (quotations, proforma, invoices, reminders, acknowledgements, account mails), branded templates, email logs, bounce/complaint handling via SNS | Template rendering tests; SES sandbox send to a verified address (manual) |
| 13 | Reports & analytics | 15 reports from the prompt with date filters, charts, permitted CSV/Excel exports; dashboard KPIs and graphs completed | Report numbers reconciled against seeded fixtures; export permission tests |
| 14 | Security testing & QA | OWASP ASVS L2 checklist, dependency & container scanning, authz/IDOR sweep across all endpoints, rate-limit and upload abuse tests, accessibility (WCAG 2.1 AA) and responsive checks, load test of key flows | All critical/high findings fixed; full E2E suite green |
| 15 | AWS production deployment | CDK stacks (VPC, RDS, S3, KMS, Cognito, ECR, ECS Fargate, ALB, CloudFront, WAF, SES, Secrets Manager, CloudWatch alarms), staging then prod, domain + HTTPS, CI/CD with OIDC and manual prod approval, backup & restore drill, runbooks, admin setup guide, user manual | **Requires your approval of the cost estimate first**; staging smoke tests; restore drill documented |
| 16 | (proposed) Migration & parity | Import data from the PHP CRM (MySQL → PostgreSQL), modules from decision D4, switch-over plan | Reconciled record counts and totals |

**How long:** this is a large product. Each phase is one or more working sessions of build-test-fix, and
the scope is many weeks of work. You review and approve at the end of every phase.

---

## 3. AWS costs

<a id="aws-costs"></a>
Rough monthly on-demand estimates for **Sydney (ap-southeast-2)**, USD, light traffic (a few users, a
few thousand enquiries/month). Verify with the AWS Pricing Calculator before approving Phase 15.

| Component | Lean production | Highly-available production | Staging (small, can be stopped nightly) |
|---|---|---|---|
| ECS Fargate (web + api + worker, 0.25–0.5 vCPU each) | ~$45 (1 task each) | ~$90 (2 tasks each) | ~$25 |
| RDS PostgreSQL | ~$22 (db.t4g.micro, single-AZ, 20 GB) | ~$75 (db.t4g.small, Multi-AZ) | ~$20 |
| Application Load Balancer + public IPv4 | ~$30 | ~$30 | ~$30 |
| NAT gateway (private subnets need it for outbound calls to Meta/SES) | ~$45 (1 gateway) | ~$90 (2 gateways) | $0 (public subnets, locked-down security groups) |
| CloudFront, WAF (basic rules) | ~$10 | ~$15 | ~$6 |
| S3, Secrets Manager, KMS, CloudWatch logs & alarms | ~$10 | ~$15 | ~$6 |
| Cognito (≤ 10,000 monthly active users), SES (≤ 10k e-mails) | ~$1 | ~$1 | ~$0 |
| **Total** | **≈ $160 / month** | **≈ $315 / month** | **≈ $85 / month** (≈ $45 if stopped nights/weekends) |

Compared with today: the PHP CRM on Lightsail costs ≈ $13–15 / month.

Important for your account **7703-5903-5578 (AWS Free plan, US$100 credits, ~182 days)**:
- The spec'd architecture would use up the US$100 credits in **under a month**.
- Before Phase 15 the account must be **upgraded to a paid plan**, otherwise AWS stops (and later deletes)
  resources when credits or the plan period run out.
- Phases 1–14 need **almost no AWS spend**: development runs on this PC. Only two small, free-tier-level
  resources are needed earlier, each asked for separately: a dev **Cognito user pool** (Phase 2) and **SES
  sandbox** identity (Phase 12).

---

## 4. Decisions needed before Phase 1

| # | Decision | Recommendation |
|---|---|---|
| D1 | Where the new platform lives | **Same GitHub repo (`CRM-Project`) as a monorepo next to the PHP CRM**, which stays untouched and live until parity |
| D2 | Local database without Docker | **Install PostgreSQL 16 for Windows** now; enabling virtualization + Docker Desktop is optional later |
| D3 | AWS spend timing and size | **No AWS spend until Phase 15**, then staging + **lean production (~$160/month)**, upgrade to HA when there are paying customers; upgrade the account from the Free plan before Phase 15 |
| D4 | PHP-CRM modules missing from the master prompt (inventory & warehouses, suppliers, sales orders & dispatch, installation & service, tasks) | Keep them in the PHP CRM for now and add them to the new platform as **Phase 16+** after the 15 phases |
| D5 | The PHP CRM on Lightsail in the meantime | **Finish installing and use it** (run `install.php`; apply the pending kernel security update + restart) – the new platform is weeks away |

Technical choices I will make unless you object: pnpm workspaces, NestJS with Prisma, pg-boss job queue
(no Redis), `@react-pdf/renderer` for PDFs (with an Indian-rupee capable font), `qrcode` for PNG/SVG,
Zod validation, Vitest/Jest + Playwright, AWS CDK in TypeScript, GitHub Actions with AWS OIDC.

---

## 5. Working rules for every phase

1. Small, reviewable commits on a feature branch per phase; merged to `main` after exit checks pass.
2. No mock data in production code paths; demo seed data only behind `SEED_DEMO=true` in development.
3. No secrets in Git: `.env` files are ignored; `.env.example` lists names only.
4. Every new endpoint ships with: permission declaration, validation, Swagger docs, tests for allowed and
   forbidden roles, and an audit entry for writes.
5. Any AWS resource creation, change or deletion: inspect first, state the cost, wait for your approval.
