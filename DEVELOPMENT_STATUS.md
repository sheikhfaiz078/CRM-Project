# Development Status – Enterprise CRM Platform

Last updated: 2026-11-27
Plan: [docs/platform/DEVELOPMENT_PLAN.md](docs/platform/DEVELOPMENT_PLAN.md) ·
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
  The **web screens** for these modules are not built yet; that is the next step for each phase.
- Neither branch is merged into `main` yet (waiting for your review).
- **AWS:** nothing new created. Local development uses Docker PostgreSQL. Amazon RDS comes in Phase 15
  (decision D3). Sign-in can only be used end to end once a dev Cognito user pool exists (needs your approval).
- The **PHP GymSales CRM** is unchanged. Its Lightsail server (`gymcrm-sydney`, 52.65.71.244) received the
  kernel security update and restart on 2026-11-27; the web installer (`install.php`) has not been run yet.

## Phases

| # | Phase | Backend (API + DB) | Web screens | Notes |
|---|---|---|---|---|
| 0 | Requirements, architecture, ER diagrams, plan | ✅ | n/a | `docs/platform/` |
| 1 | Architecture & project setup | ✅ | ✅ shell | Monorepo, CI, Docker |
| 2 | Database design & authentication | ✅ | ⬜ | Cognito pool not created yet (approval needed); RLS live |
| 3 | Admin dashboard & role management | ✅ | ⬜ | Users, roles, settings, audit log, notifications |
| 4 | QR code enquiry management | ✅ | ⬜ | Public form API, round-robin, duplicates, rate limits; QR PNG/SVG |
| 5 | Lead management & lead transfers | ✅ | ⬜ | CSV/Excel import not built yet |
| 6 | Follow-up management | ✅ | ⬜ | Automatic reminder jobs (pg-boss worker) not built yet |
| 7 | Product catalogue | 🟨 | ⬜ | Products, categories, specifications done; images/PDFs need S3 (not built) |
| 8 | Customer management | ✅ | ⬜ | Contacts, addresses, GSTIN validation, duplicates, 360° timeline |
| 9 | Quotation management | 🟨 | ⬜ | Builder, server GST, revisions, conversion done; branded PDF not built |
| 10 | Proforma & GST tax invoices | 🟨 | ⬜ | Issue/cancel/payments done; credit/debit notes and PDFs not built; GST rules need accountant review |
| 11 | WhatsApp Business Cloud API | ✅ | ⬜ | Live test against Meta needs your Meta app / WhatsApp Business Account |
| 12 | Email (Amazon SES) | 🟨 | ⬜ | Sending + logs done; bounce/complaint webhook (SNS) not built; needs an SES identity |
| 13 | Reports & analytics | ✅ | ⬜ | Dashboard + 13 reports with CSV export |
| 14 | Security testing & QA | ⬜ | ⬜ | Automated isolation/authorisation tests already in place |
| 15 | AWS production deployment | ⬜ | ⬜ | Needs paid AWS plan + cost approval (~$160/month lean) |
| 16 | Migration from PHP CRM & extra modules | ⬜ | ⬜ | Decision D4 |

## Backend for phases 2–13 – what was built and how it was verified

| Area | What exists | Verified by |
|---|---|---|
| Database | 40 tables in normalised design (36 tenant tables), enums, indexes, unique numbers; 3 migrations | Migrations applied to `crm_dev` and `crm_test`; CI applies them to a fresh database |
| Tenant isolation | PostgreSQL row-level security on every tenant table; requests run as role `crm_app` with `app.current_org_id`; services also filter by organisation | Tests: other organisations get 404 on every module; RLS present on every tenant table; `crm_app` cannot bypass RLS; cross-organisation insert rejected by PostgreSQL |
| Authentication | Cognito JWT verification (JWKS, issuer, expiry, token use, client), PKCE code exchange, refresh, logout, first-sign-in linking by verified e-mail, `org:create` command for the first administrator | 11 e2e tests incl. forged, expired and wrong-client tokens, unlinked and disabled accounts |
| Authorisation | 46 permissions, 4 default roles, own/team/org scopes, deny-by-default guard | Test fails if any route lacks a policy; per-role allowed/forbidden cases in every module |
| Validation & docs | Zod schemas validate every body/query/param and generate the OpenAPI document (Swagger at `/api/docs`, snapshot `docs/platform/openapi.json`) | OpenAPI test covers every module |
| Errors | One error shape with stable codes and request id; Prisma/database errors mapped; no internals leaked | Tests on validation, 404/409/422 codes and response shape |
| Lists | Pagination, filtering and whitelisted sorting on every list | Tests incl. rejected sort fields |
| Audit | Append-only audit log written in the same transaction (before/after, user, IP, request id); secrets stripped | Tests for user, settings, transfer, invoice and payment actions |
| Financial integrity | GST engine (integer paise) with 19 unit tests; invoice issue in one locked transaction with gapless per-FY numbers; database trigger makes issued invoices immutable; payments lock the invoice | 12 invoices issued concurrently → consecutive unique numbers; 3 concurrent payments → no overpayment; direct database edits of issued invoices rejected |
| Integrations | WhatsApp (encrypted tokens, templates, 24-hour window, opt-out, signed idempotent webhook); SES e-mail with logs; consent records | Tests against a local stand-in for the Meta API and a fake e-mail transport; no fake success: failures are recorded and returned as 502 |

## Open follow-ups

| # | Item | Phase |
|---|---|---|
| F1 | API image is ~770 MB because pnpm installs `@prisma/client`'s optional peers. Bundle the API or prune peers to get near 250 MB | 15 |
| F2 | Content-Security-Policy header for the web app (other security headers are set) | 14 |
| F3 | Run `install.php` on the PHP CRM Lightsail server if you want to use it meanwhile (decision D5) | – |
| F4 | Create the dev Cognito user pool (needs your approval) so sign-in can be used end to end; then build the web sign-in | 2 |
| F5 | S3 documents: product images and PDFs, server-side PDF quotations/invoices | 7, 9, 10 |
| F6 | Credit and debit notes | 10 |
| F7 | Background worker (pg-boss): follow-up reminders, scheduled quotation expiry | 6 |
| F8 | Lead CSV/Excel import with row-level error report | 5 |
| F9 | SES bounce/complaint handling via SNS webhook | 12 |
| F10 | On RDS, give the API its own database login that is a member of `crm_app` (not the migration owner) | 15 |

## Known risks

- AWS Free plan credits (US$100) cannot fund the production architecture; plan upgrade required before Phase 15.
- GST and e-invoicing rules change; configurable rules plus professional review are required before go-live.
- WhatsApp templates need Meta approval; messaging depends on Meta's policies and the customer's consent.
- Windows Smart App Control blocks unsigned developer tools; prefer tools with signed binaries or pure JavaScript.
