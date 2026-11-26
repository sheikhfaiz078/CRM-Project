# Development Status – Enterprise CRM Platform

Last updated: 2026-11-27
Plan: [docs/platform/DEVELOPMENT_PLAN.md](docs/platform/DEVELOPMENT_PLAN.md) ·
Architecture: [docs/platform/ARCHITECTURE.md](docs/platform/ARCHITECTURE.md) ·
Database: [docs/platform/DATABASE.md](docs/platform/DATABASE.md)

Legend: ⬜ not started · 🟨 in progress · ✅ done and tested · ⛔ blocked

## Current state

- **Planning complete, waiting for approval** of decisions D1–D5 in the development plan.
- No platform code has been written yet.
- The existing **PHP GymSales CRM** (`crm_app/`, `public_html/`) is unchanged. Its server on AWS Lightsail
  (`gymcrm-sydney`, static IP 52.65.71.244) is set up, but the web installer has not been run yet and a
  kernel security update + restart is pending.

## Phases

| # | Phase | Status | Tested | Notes |
|---|---|---|---|---|
| 0 | Requirements analysis, architecture, ER diagrams, plan | ✅ | n/a | Documents in `docs/platform/` |
| 1 | Architecture & project setup | ⬜ | – | Waiting for D1, D2 |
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
| 16 | Migration from PHP CRM & extra modules | ⬜ | – | Proposed, decision D4 |

## Open decisions

| # | Decision | Status |
|---|---|---|
| D1 | Monorepo in `CRM-Project` next to the PHP CRM | Awaiting approval |
| D2 | Native PostgreSQL 16 on Windows for local development (no Docker on this PC) | Awaiting approval |
| D3 | No AWS spend until Phase 15; lean production first | Awaiting approval |
| D4 | Inventory, suppliers, orders, service, tasks → Phase 16+ | Awaiting approval |
| D5 | Use the PHP CRM on Lightsail meanwhile | Awaiting approval |

## Known risks

- No Docker/WSL on the development PC (virtualization disabled in firmware): images are built in CI.
- AWS Free plan credits (US$100) cannot fund the production architecture; plan upgrade required before Phase 15.
- GST and e-invoicing rules change; configurable rules plus professional review are required before go-live.
- WhatsApp templates need Meta approval; messaging depends on Meta's policies and the customer's consent.
