# Plan: completing the missing modules (2026-11-29)

Scope: the nine modules marked "Soon" in the Avon Fitness CRM. Rule for every module: extend what exists,
keep every existing endpoint and screen working, real data only, permissions checked by the API, one
migration per schema change, tests before the module is marked done.

## What already exists (inspected)

| Area | Already built and tested | Missing |
|---|---|---|
| Lead transfer | `POST /leads/:id/transfer` (lead.transfer), `GET /leads/:id/transfers`, `GET /lead-transfers`, `lead_transfers` table (from, to, by, reason, time), both executives notified, lead page "Ownership" tab with transfer dialog | Remarks, bulk transfer, a transfer screen with filters, a register of all transfers |
| Customers | Full API: list, create, update, delete (soft), contacts, addresses, timeline, GSTIN checks; `customers` table with every requested field except status | Screens; list totals (quotations, invoices, outstanding); deactivate/reactivate; CSV import and export |
| Products | Catalogue, categories, specifications, attributes, `selling_price`, `purchase_price`, GST rate | Pricing rules (customer type, category, customer, quantity, promotion, dates), min/max price, price history, cost visibility rule, quotation price lookup |
| Users | `GET/POST/PATCH /users` with invite through Cognito, roles, manager, "last administrator" guard | Screens; executive profile fields (employee ID, designation, joining date, territory, department); invite that fits the current user pool (phone number required, user name not an e-mail) |
| Roles | `GET /permissions`, roles CRUD with scope validation, audited, system roles locked | Screens (permission matrix) |
| Reports | 13 reports with date range and CSV export | Screens; quotation, invoice and follow-up summaries; sales by quarter, year, category, customer; executive, product and customer filters |
| Notifications | Table, list, unread count, mark read, mark all; sent for assignment, transfer, follow-ups, QR enquiries, payments, WhatsApp | History page, preferences, events for quotations, invoices, overdue follow-ups and payments, links to records |
| Settings | Company profile, GST readiness, logo, bank, document prefixes, FY start, terms, validity and due days | One System Settings page: general, documents, numbering and FY, security (read-only, Cognito), storage, integrations, backup and health status |

## Order of work

1. **Lead Transfer.** Migration: `lead_transfers.remarks`. API: remarks on transfer, `POST /leads/bulk-transfer`
   (one transaction, all or nothing), richer `GET /lead-transfers` (lead number, customer, executives,
   filters). Web: `/lead-transfers` with a searchable lead table (executive, status, date, source filters),
   row selection, confirm-then-transfer dialog, and the full transfer register; lead page tab renamed
   "Transfer history". Tests: bulk transfer keeps activities, follow-ups and quotations; executives are
   refused; other organisations see nothing.
2. **Customer Management.** Migration: `customers.is_active`. API: list totals, deactivate/reactivate,
   `GET /customers/export` (new `customer.export`), `POST /customers/import` (validated CSV, preview, no
   duplicates). Web: list, create, edit, profile with the requested tabs from existing data. Issued
   invoices keep their own customer snapshot (already enforced by a trigger; re-tested).
3. **Product Pricing.** Migration: `products.min_selling_price`, `max_selling_price`; table
   `product_price_rules` (product or category, customer type or customer, quantity band, fixed price or
   discount %, promotional flag, start and end dates). History from the audit log (no duplicate table).
   API: rules CRUD (`pricing.manage`), `GET /pricing/resolve` (best price for product, customer, quantity,
   date with the reason), purchase price and margin only with the existing `product.cost.read`, quotation
   lines below the minimum price only with `quotation.discount_approve`. Web: `/product-pricing`, price lookup in the
   quotation builder. Issued documents never change.
4. **Sales Executives, User Management, Roles & Permissions** (one user model). Migration: membership
   fields employee ID, designation, department, territory, joining date. Web: `/users`, `/executives`
   (profile and performance with date filter), `/roles` (permission matrix). Invite fixed for the
   current pool. Password resets stay in Cognito ("Forgot password"); the CRM never handles passwords.
   User types map to roles: Super Admin = the locked Administrator role; Company Admin, Sales Manager,
   Sales Executive and Accounts as roles.
5. **Reports & Analytics.** New report types and filters on the existing report service; `/reports` with
   summary cards, charts, table, CSV (opens in Excel) and print.
6. **Notifications.** Migration: `notification_preferences`. New events; `/notifications` history and
   preferences; each notification opens its record.
7. **System Settings.** `/system-settings` reusing company settings, organisation and health endpoints;
   secrets never returned (only "configured / not configured").
8. **Sidebar and wrap-up.** Remove every "Soon"; full checks, end-to-end tests, browser checks on desktop
   and phone; DEVELOPMENT_STATUS.md per module.

## Constraints and decisions

- **Cognito administration from the CRM** (invite, disable, reset) needs AWS credentials for the API. On
  AWS the task role has them; on this PC there are none, so invitations fail locally until an AWS profile
  is configured. The CRM shows the real error; nothing is faked.
- **No Excel library is added**: CSV with a byte-order mark opens directly in Excel.
- **Nothing is deployed and no data is deleted.** Migrations only add columns and tables.

## Progress

| Module | Status | Evidence |
|---|---|---|
| 1. Lead Transfer | Done | Migration `20261129120000_lead_transfer_remarks`; `POST /leads/bulk-transfer`, remarks, history search; `/lead-transfers` (transfer and history views), lead page "Transfer history" tab; `test/lead-transfer.e2e-spec.ts` (5 tests); checked in the browser on desktop and phone |
| 2. Customer Management | Done | Migration `20261129130000_customer_status_export` (`is_active`, `customer.export`); list totals, deactivate/activate, CSV export, CSV import with preview, duplicate check on edit, inactive customers refused for new documents; `/customers`, `/customers/new`, `/customers/[id]` (11 tabs), `/customers/[id]/edit`, `/customers/import`; `test/customers.e2e-spec.ts` (6 tests), `csv.spec.ts`; checked in the browser |
| 3. Product Pricing | Done | Migration `20261129140000_product_pricing` (`products.min/max_selling_price`, `product_price_rules` with checks and row-level security, permissions `pricing.manage` and `quotation.discount_approve`); `/price-rules` CRUD, `GET /pricing/resolve`, `GET /pricing/history` (audit log); quotations, direct proforma and tax invoices take the best rule price and refuse prices outside the limits unless approved (`quotation.price_exception_approved` audited); conversions, revisions and issued documents never repriced; `/product-pricing` (price list, rules, history, price check) and price notes in the quotation builder; `test/pricing.e2e-spec.ts` (6 tests) plus catalogue and billing suites (57 pass); checked in the browser as administrator and executive, desktop and phone |
| 4, 6, 7. Sales Executives, Users, Roles | API and screens built and tested; browser walkthrough still to do | Migration `20261129150000_member_profiles` (employee ID unique per organisation, designation, department, territory, joining date; Company Admin role added to every organisation); invite with a generated Cognito user name and the mobile number (fits email-alias pools), resend invitation, password reset through Cognito, private fields hidden from peers, no giving the Administrator role or roles above your own permissions without `role.manage`; `GET /executives` (profile and performance for a period, by report scope), `GET /roles/history`; `/users`, `/users/new`, `/users/[id]`, `/executives`, `/executives/[id]`, `/roles`, `/roles/new`, `/roles/[id]` (permission matrix); `test/team.e2e-spec.ts` (7 tests) plus admin and auth suites pass; infra API role now allows `AdminResetUserPassword` (code only, not deployed) |
