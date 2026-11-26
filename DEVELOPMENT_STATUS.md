# Development Status – Enterprise CRM Platform

Last updated: 2026-11-27
Plan: [docs/platform/DEVELOPMENT_PLAN.md](docs/platform/DEVELOPMENT_PLAN.md) ·
Architecture: [docs/platform/ARCHITECTURE.md](docs/platform/ARCHITECTURE.md) ·
Database: [docs/platform/DATABASE.md](docs/platform/DATABASE.md) ·
Local setup: [docs/platform/LOCAL_DEVELOPMENT.md](docs/platform/LOCAL_DEVELOPMENT.md)

Legend: ⬜ not started · 🟨 in progress · ✅ done and tested · ⛔ blocked

## Current state

- **Phase 1 (architecture & project setup) is complete** on branch `phase-1-setup`, pending your review and merge.
- Decisions D1–D5 approved on 2026-11-27. D2 changed at your request: local PostgreSQL runs in **Docker**.
- The **PHP GymSales CRM** is unchanged. Its Lightsail server (`gymcrm-sydney`, 52.65.71.244) received the
  kernel security update and restart on 2026-11-27; the web installer (`install.php`) has not been run yet.

## Phases

| # | Phase | Status | Tested | Notes |
|---|---|---|---|---|
| 0 | Requirements, architecture, ER diagrams, plan | ✅ | n/a | `docs/platform/` |
| 1 | Architecture & project setup | ✅ | ✅ | See Phase 1 details below |
| 2 | Database design & authentication | ⬜ | – | Needs a dev Cognito user pool (approval at that time) |
| 3 | Admin dashboard & role management | ⬜ | – | |
| 4 | QR code enquiry management | ⬜ | – | |
| 5 | Lead management & lead transfers | ⬜ | – | |
| 6 | Follow-up management | ⬜ | – | |
| 7 | Product catalogue | ⬜ | – | |
| 8 | Customer management | ⬜ | – | |
| 9 | Quotation management | ⬜ | – | |
| 10 | Proforma & GST tax invoices | ⬜ | – | GST rules to be reviewed by an accountant before production |
| 11 | WhatsApp Business Cloud API | ⬜ | – | Needs your Meta app / WhatsApp Business Account |
| 12 | Email (Amazon SES) | ⬜ | – | Needs SES identity (approval at that time) |
| 13 | Reports & analytics | ⬜ | – | |
| 14 | Security testing & QA | ⬜ | – | |
| 15 | AWS production deployment | ⬜ | – | Needs paid AWS plan + cost approval (~$160/month lean) |
| 16 | Migration from PHP CRM & extra modules | ⬜ | – | Decision D4 |

## Phase 1 – what was built and how it was verified

| Item | Result |
|---|---|
| Monorepo (`apps/api`, `apps/web`, `packages/db`), pnpm 10 workspaces, TypeScript 6 strict | ✅ `pnpm check` passes on Windows |
| `packages/db`: Prisma 7.10.1 + `pg` adapter, first migration (`organizations`, UUID v7 ids) | ✅ applied to `crm_dev` and `crm_test` |
| Local PostgreSQL 16 via Docker Compose, bound to 127.0.0.1 only | ✅ healthy; `crm_dev` + `crm_test` created |
| `apps/api`: NestJS 12, validated env config (fails fast), pino logs with secret redaction, helmet headers, CORS allow-list, rate limiting, `/api/v1/health` (DB) + `/health/live`, Swagger at `/api/docs` | ✅ 8 unit tests + 6 end-to-end tests against real PostgreSQL (incl. database-down → 503 without leaking host names) |
| Log redaction | ✅ Authorization header and cookies never appear in logs (manual check) |
| `apps/web`: Next.js 16.4 (App Router, Cache Components), Tailwind 4, shadcn/ui (Radix), Lucide, light/dark/system theme, responsive sidebar + top bar, dashboard with **live** system-status card, no fake KPI numbers | ✅ production build; checked in browser: light, dark, mobile drawer |
| Dockerfiles: API runtime (non-root, health check), migration task image, web standalone image (non-root) | ✅ built locally; containers ran together: migrations applied, API healthy, web showed live status |
| GitHub Actions CI: secrets-file guard, migrations, format/lint/type-check/build/unit tests, API e2e on PostgreSQL service, Docker builds for api + web | ✅ green on `3dde726` ([run 45896023734](https://github.com/sheikhfaiz078/CRM-Project/actions/runs/45896023734)) after three fixes found by CI: Next.js route types generated before type-check, Node 24.9+ required by Jest for NestJS 12, empty `public/` folder missing from Git |
| Node.js version | ✅ Node 24 LTS everywhere (CI, Docker, `engines >=24.9`) |
| `.env.example` files for root, `packages/db`, `apps/api`, `apps/web`; real `.env` files git-ignored | ✅ |

Not yet testable in Phase 1 (no business endpoints): rate-limit responses (429) are verified when the first
throttled endpoints arrive in Phase 2/4.

## Open follow-ups

| # | Item | Phase |
|---|---|---|
| F1 | API image is 769 MB because pnpm installs `@prisma/client`'s optional peers (Prisma CLI/Studio). Bundle the API or prune peers to get it near 250 MB | 15 |
| F2 | Content-Security-Policy header for the web app (other security headers are set) | 14 |
| F3 | Run `install.php` on the PHP CRM Lightsail server if you want to use it meanwhile (decision D5) | – |

## Known risks

- AWS Free plan credits (US$100) cannot fund the production architecture; plan upgrade required before Phase 15.
- GST and e-invoicing rules change; configurable rules plus professional review are required before go-live.
- WhatsApp templates need Meta approval; messaging depends on Meta's policies and the customer's consent.
- Windows Smart App Control blocks unsigned developer tools; prefer tools with signed binaries or pure JavaScript.
