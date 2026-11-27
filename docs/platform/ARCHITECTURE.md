# Enterprise CRM Platform – System Architecture

Status: approved plan; **Phase 1 and the backend for phases 2–13 are implemented** (see
[DEVELOPMENT_STATUS.md](../../DEVELOPMENT_STATUS.md)). The REST API is documented in [API.md](API.md).
Scope: the new multi-tenant CRM / Lead / WhatsApp / GST billing SaaS described in the master prompt.
Companion documents: [DATABASE.md](DATABASE.md) (ER diagrams) · [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) (phases, costs, decisions) · [../../DEVELOPMENT_STATUS.md](../../DEVELOPMENT_STATUS.md)

---

## 1. Relationship to the existing GymSales CRM (PHP)

The repository already contains a working PHP 8.3 / MySQL CRM (`crm_app/`, `public_html/`, `database/`)
deployed on AWS Lightsail. The new platform is a **rewrite on a different stack**, so it is built
**alongside** the PHP CRM in the same repository and does not touch it:

- The PHP CRM keeps running (and can be used) until the new platform reaches feature parity.
- Its proven business rules are the reference for the new code: server-side GST maths, financial-year
  numbering, duplicate detection, WhatsApp 24-hour window rules, round-robin assignment.
- When the new platform is live, a one-off migration moves PHP/MySQL data into PostgreSQL (Phase 16).

Coverage of the master prompt by the PHP CRM today:

| Master prompt module | PHP CRM today | New platform |
|---|---|---|
| Dashboard, leads, follow-ups, customers, products, quotations, tax invoices, payments, reports, WhatsApp Cloud API, roles, audit log | Yes (single company) | Rebuilt, multi-tenant |
| QR campaigns + public QR enquiry form | **No** | New |
| Proforma invoices | **No** | New |
| Credit / debit notes, cancelled-invoice records | **No** | New |
| Lead transfer with mandatory reason + notification | Partial (assignment history) | New workflow |
| Multi-organisation SaaS isolation | **No** | New |
| MFA, Cognito, S3 private files, server-side PDFs, SES, e-invoice hooks | **No** | New |
| Inventory, suppliers, sales orders, dispatch, installation & service, tasks | Yes | **Not in the prompt** – see decision D4 |

---

## 2. Monorepo layout

```
CRM-Project/
├── crm_app/ public_html/ database/      ← existing PHP CRM (unchanged, live on Lightsail)
├── deploy/aws-lightsail/                ← existing PHP CRM deployment (unchanged)
│
├── apps/
│   ├── api/                 NestJS REST API + Swagger, background workers
│   │   └── src/modules/<module>/  controller · service · dto · policies · tests
│   └── web/                 Next.js (App Router) + Tailwind + shadcn/ui + Lucide
│       └── app/(auth) (dashboard) (public)/q/[code]   ← public QR enquiry pages
├── packages/
│   ├── db/                  Prisma schema, migrations, RLS SQL, seed (demo only)
│   ├── shared/              Zod schemas, permission catalogue, enums, types
│   ├── gst/                 Pure TypeScript GST & money engine (100% unit-tested)
│   └── config/              ESLint, TypeScript, Prettier presets
├── infra/                   AWS CDK (TypeScript) – one app, dev/staging/prod stages
├── .github/workflows/       CI (lint, type-check, test, build) and CD (ECR → ECS)
├── docker-compose.yml       Local PostgreSQL + Mailpit + LocalStack S3 (when Docker is available)
├── DEVELOPMENT_STATUS.md
└── docs/platform/           This architecture, DB design, plan, runbooks, user manual
```

Tooling (as built in Phase 1): **pnpm 10 workspaces** (Turborepo was dropped: Windows Smart App Control
blocks its unsigned binary), Node.js 24 LTS everywhere (Jest needs Node 24.9+ to load NestJS 12 ES modules), **TypeScript 6** strict mode,
**NestJS 12**, **Next.js 16** (App Router, Cache Components), **Prisma 7** with the `pg` driver adapter,
**PostgreSQL 16** (Docker Compose locally), Jest for API tests, Playwright for browser end-to-end tests (Phase 14).
Shared TypeScript settings live in `tsconfig.base.json` rather than a `packages/config` package.
Local setup: [LOCAL_DEVELOPMENT.md](LOCAL_DEVELOPMENT.md).

---

## 3. Logical architecture

```mermaid
flowchart LR
    subgraph Users
      U1[Admin / Manager / Executive / Accounts<br/>browser or phone]
      U2[Customer scanning QR code]
      M[Meta WhatsApp Cloud API]
    end

    subgraph Edge
      CF[CloudFront + ACM HTTPS<br/>WAF rate rules]
    end

    subgraph App["ECS Fargate (private subnets)"]
      WEB[Next.js web<br/>SSR + public QR form]
      API[NestJS API<br/>REST + Swagger]
      WRK[Worker<br/>same image, jobs only]
    end

    subgraph Data["Private data subnets"]
      PG[(RDS PostgreSQL<br/>RLS per organisation<br/>pg-boss job queue)]
    end

    S3[(S3 private bucket<br/>images, PDFs, docs)]
    COG[Cognito user pool<br/>MFA TOTP]
    SES[Amazon SES]
    SM[Secrets Manager + KMS]
    CW[CloudWatch logs, metrics, alarms]

    U1 --> CF --> WEB
    U2 --> CF
    CF -->|/api/*| ALB[Application Load Balancer] --> API
    WEB -->|server calls| ALB
    U1 -. sign-in .-> COG
    API -->|verify JWT via JWKS| COG
    API --> PG
    WRK --> PG
    API -->|presigned URLs| S3
    WRK --> S3
    WRK --> SES
    WRK -->|send| M
    M -->|webhooks, signed| CF
    API --> SM
    WRK --> SM
    App --> CW
```

### Request flow
1. The browser loads the Next.js app through CloudFront.
2. Sign-in uses **Cognito** (OAuth 2.0 authorisation code + PKCE, MFA TOTP). Tokens live in
   **HttpOnly, Secure, SameSite=Lax cookies** set by the Next.js server, never in `localStorage`.
3. Next.js calls the API; the API verifies the Cognito JWT (JWKS, issuer, audience, expiry), loads the
   user's **membership** (organisation + roles) and attaches a request context.
4. Every database call runs inside a transaction that sets `app.current_org_id`; **PostgreSQL Row-Level
   Security** rejects any row from another organisation even if a query forgets a filter.
5. Slow or external work (PDFs, e-mails, WhatsApp sends, reminders) is queued in **pg-boss**
   (a PostgreSQL-backed queue, so no Redis/SQS cost) and processed by the worker service.

---

## 4. Module structure (backend)

Each module owns its controller, service, Zod schemas (which also generate the OpenAPI document),
permission policies and tests. Modules talk to each other through services, never through each other's tables.
As built, the endpoint names differ in places from this plan; [API.md](API.md) lists the real endpoints.

| Module | Responsibilities | Key endpoints (prefix `/api/v1`) |
|---|---|---|
| `auth` | Cognito JWT verification, PKCE code exchange, refresh, logout, first-sign-in linking | `POST /auth/token`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me` |
| `organizations` | Org profile, company settings, GST registration, bank details, logo | `/organizations/current`, `/settings/*` |
| `users` / `rbac` | Users, invitations, roles, permissions, memberships | `/users`, `/roles`, `/permissions` |
| `dashboard` | Aggregated KPIs and charts from live data | `/dashboard/summary`, `/dashboard/charts` |
| `qr` | QR campaigns, QR codes (PNG/SVG), public enquiry form, spam control | `/qr-campaigns`, `/qr-codes/:id/image.(png\|svg)`, public `POST /public/enquiries/:code` |
| `leads` | Leads, assignment (manual / round-robin), **transfer workflow**, activities, import/export | `/leads`, `/leads/:id/transfer`, `/leads/import`, `/leads/export` |
| `follow-ups` | Scheduling, today/overdue, completion, reminders | `/follow-ups` |
| `customers` | Customers, contacts, addresses, de-duplication, 360° history | `/customers`, `/customers/:id/timeline` |
| `products` | Categories, products, images, specs, documents, pricing, HSN/GST | `/products`, `/product-categories` |
| `quotations` | Draft → sent → accepted/rejected/expired, revisions, conversion | `/quotations`, `/quotations/:id/convert` |
| `billing` | Proforma invoices, **tax invoices**, credit/debit notes, cancellation, payments, numbering | `/proforma-invoices`, `/tax-invoices`, `/credit-notes`, `/payments` |
| `documents` | Server-side PDF rendering, S3 storage, presigned download links | `/documents/:id/download-url` |
| `whatsapp` | Account settings, templates, send, webhook, inbox, delivery/read status, opt-in/out | `/whatsapp/*`, public `GET/POST /webhooks/whatsapp` |
| `email` | SES sending, templates, delivery/bounce logs | `/email-logs`, SNS `POST /webhooks/ses` |
| `notifications` | In-app notification centre, preferences | `/notifications` |
| `reports` | 15 report types with date filters and permitted exports | `/reports/:type` |
| `audit` | Append-only audit trail of every write | `/audit-logs` |
| `health` | Liveness/readiness for ALB and ECS | `/health`, `/health/ready` |

Frontend mirrors this with route groups and feature folders: `app/(dashboard)/leads`, `.../quotations`, etc.,
shared `components/ui` (shadcn), `lib/api` (typed client generated from the OpenAPI spec).

---

## 5. Security model

### Authentication
- **Cognito user pool**: strong password policy, MFA (TOTP) required for Admin and Accounts roles,
  optional for others; account lockout and compromised-credential checks from Cognito.
- Local and CI tests use an injectable `TokenVerifier` with a test key pair, so tests never need AWS.

### Authorisation (three layers)
1. **API guards**: every endpoint declares a permission, e.g. `@Require('lead.transfer')`.
2. **Scope policies** in services: `own` (assigned to me), `team` (my reports), `org` (everything).
   Example: an executive with `lead.read:own` only ever gets `WHERE assigned_to = me`.
3. **PostgreSQL RLS** on every tenant table: `organization_id = current_setting('app.current_org_id')::uuid`.
   Each request's tenant work runs in a transaction that switches to the non-owner role `crm_app`
   (`set_config('role', 'crm_app', true)`), which cannot bypass RLS. Details: [DATABASE.md](DATABASE.md#6-row-level-security-and-database-roles).

Default role → permission matrix (editable per organisation):

| Permission group | Admin | Sales Manager | Sales Executive | Accounts |
|---|---|---|---|---|
| Users, roles, settings, WhatsApp/GST config | ✔ | – | – | – |
| Leads: read | org | team | own | – |
| Leads: create / update / follow-ups | ✔ | ✔ | own | – |
| Leads: assign / bulk assign / transfer | ✔ | team | – | – |
| Products: read | ✔ | ✔ | ✔ | ✔ |
| Products: write, purchase price | ✔ | – | – | read price only |
| Quotations: create / send | ✔ | ✔ | own | read |
| Proforma & tax invoices, credit/debit notes, payments | ✔ | read | – | ✔ |
| Reports | all | team + sales | own performance | financial |
| Export data | ✔ | team | – | financial |

### Data protection
- Secrets: platform secrets in **Secrets Manager**; per-organisation WhatsApp tokens encrypted with a
  **KMS** key (envelope encryption) and stored in `whatsapp_accounts`; never returned by the API,
  never logged (pino redaction list), never sent to the browser.
- Files: **private S3 bucket**, uploads via short-lived presigned PUT with type/size limits, server-side
  MIME sniffing and image re-encoding after upload; downloads via presigned GET (5 minutes).
- Input: Zod validation on every DTO, Prisma parameterised queries (no raw SQL string building),
  React output escaping + strict Content-Security-Policy, CSRF tokens on cookie-authenticated mutations.
- Rate limiting: NestJS throttler per user/IP, stricter on public QR and webhook routes, plus WAF rate rules.
- Public QR form: honeypot field, minimum fill time, per-IP and per-phone limits, optional Cloudflare
  Turnstile, duplicate detection (same phone + campaign within 24 h updates the existing enquiry).
- Webhooks: WhatsApp `X-Hub-Signature-256` verified with the app secret; events stored once (idempotency key).
- Audit: append-only `audit_logs` (who, what, before/after diff, IP, user agent) written in the same
  transaction as the change.

---

## 6. Financial integrity (GST)

- Money stored as `NUMERIC(14,2)` (Prisma `Decimal`), never floating point. All totals computed on the
  server by `packages/gst`; the browser only displays previews returned by the API.
- Supply type from **supplier state code vs place of supply**: intra-state → CGST + SGST (rate/2 each),
  inter-state → IGST; cess optional per item. Discounts applied before tax; line-level rounding then
  invoice round-off, matching the PHP CRM's tested behaviour. Rates and rules live in configuration tables
  so they can be updated after a GST council change; a qualified accountant must review before go-live.
- Numbering: `number_sequences (organization_id, document_type, financial_year)` incremented with
  `SELECT … FOR UPDATE` inside the issuing transaction → gapless, sequential, per financial year.
- **Issued tax invoices are immutable**: a database trigger blocks updates to issued invoices and their
  items except the `status → cancelled` transition (with reason and user). Corrections use credit/debit notes.
- Proforma invoices are clearly titled **PROFORMA INVOICE – not a tax invoice** and use their own series.
- E-invoicing: an `EInvoiceProvider` interface with a no-op default; IRN, ack number, signed QR fields
  are reserved on `tax_invoices` for organisations that must report to the IRP.

---

## 7. AWS deployment architecture

```mermaid
flowchart TB
    R53[Route 53 / your DNS] --> CF[CloudFront<br/>ACM certificate]
    CF --> WAF[AWS WAF rate-based rules]
    WAF --> ALB[Application Load Balancer<br/>public subnets, 2 AZ]
    subgraph VPC["VPC (2 Availability Zones)"]
      ALB --> WEBS[ECS service: web]
      ALB --> APIS[ECS service: api]
      WRKS[ECS service: worker]
      APIS --> RDS[(RDS PostgreSQL 16<br/>isolated subnets, encrypted,<br/>automated backups + PITR)]
      WRKS --> RDS
      NAT[NAT gateway] 
      WEBS & APIS & WRKS --> NAT
    end
    APIS & WRKS --> S3[(S3 private, versioned, encrypted)]
    ECR[ECR images] --> WEBS & APIS & WRKS
    GHA[GitHub Actions<br/>OIDC role, no stored keys] --> ECR
    GHA --> ECS[ECS deploy + migration task]
```

- **IaC: AWS CDK (TypeScript)** – stacks: `Network`, `Data` (RDS, S3, KMS), `Auth` (Cognito),
  `App` (ECR, ECS cluster, services, ALB), `Edge` (CloudFront, WAF, ACM), `Observability` (alarms, dashboards).
- Environments: **dev** runs locally; **staging** and **prod** are separate CDK stages (staging is smaller
  and can be stopped outside working hours). Prod RDS has deletion protection and Multi-AZ (optional, see costs).
- Migrations: `prisma migrate deploy` runs as a one-off ECS task before each service update; a failed
  migration stops the deployment.
- CloudWatch: structured JSON logs (30-day retention), alarms for 5xx rate, p95 latency, ECS CPU/memory,
  RDS CPU/storage/connections, failed jobs, SES bounce rate; notifications to an SNS e-mail topic.
- Backups: RDS automated backups (7 days prod) + point-in-time restore, S3 versioning, monthly restore drill.
- IAM: one task role per service with only the actions it needs (e.g. worker: `ses:SendRawEmail`,
  `s3:PutObject` on `documents/*`); GitHub Actions deploy role limited to ECR push and ECS update.

Cost estimates and the decisions that affect them are in [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md#aws-costs).
