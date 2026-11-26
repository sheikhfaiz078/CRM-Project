# GymSales CRM

A complete sales CRM for companies that sell commercial gym equipment, fitness machines, strength and cardio equipment, accessories and complete gym setups. It covers the whole cycle: lead → follow-up → quotation (GST) → approval → sales order → invoice and payments → dispatch → installation → after-sales service.

Built for **Hostinger shared hosting**: core PHP 8.3, MySQL / MariaDB, Bootstrap 5. No Node.js, no Composer, no Docker, no Redis. Upload, import, sign in.

---

## What is included

| Area | Highlights |
|---|---|
| **Dashboard** | 14 live KPIs, date filters (today → custom range), 9 charts, overdue follow-up alert, follow-ups due, tasks, recent activity, orders and quotation updates. Everything is queried live from MySQL. |
| **Leads** | Auto Lead ID, all business / acquisition / UTM fields, 14 customer categories, 14 sources, advanced filters, server-side pagination, bulk assign / status / priority / delete / round-robin, CSV + Excel import and export, notes and call logs, attachments, activity history, assignment history. |
| **Duplicate control** | Mobile (normalised) and e-mail matching against leads and customers, with a configurable rule: warn, flag, or block, plus a duplicate-review queue (merge / keep / close as duplicate). |
| **Sales pipeline** | 13-stage Kanban with drag and drop, count and value per stage. Lost requires a reason; Won requires customer conversion. Every change is logged. |
| **Customers** | Created from converted leads (history preserved) or directly. Billing / shipping / site addresses with GST state codes, GSTIN and PAN validation, orders, quotations, invoices, payments, purchase history, service history, communication log, files. |
| **Products & equipment** | Catalogue with the 5 default categories and 37 subcategories, SKU, brand, specs, retail / MRP / dealer / wholesale prices, GST rate, HSN, warranty, installation flag, multiple images (resized and re-encoded), CSV + Excel import / export. Import also takes Weight (kg), Image File (a picture already in `public_html/uploads/`, e.g. an extracted image pack) and Image URL (downloaded, checked and re-encoded; private network addresses are refused), and can set stock on existing products through a recorded stock adjustment. Categories can be deleted in bulk (ticked, or every empty one); categories with products are always kept. |
| **Quotations** | Builder with catalogue search, quantities, line and overall discounts, installation / transport / custom charges, optional items, terms. GST is calculated **on the server** (CGST + SGST intra-state, IGST inter-state, pro-rata discount before tax, round-off). Approval workflow, revisions, trackable customer link (real "Viewed" status), e-mail, WhatsApp, PDF / print. |
| **Orders** | Converted only from approved quotations; agreed prices and taxes locked. 12 statuses with a visual progress timeline, stock reservation on confirmation and deduction at dispatch, authorised cancellation with stock reversal, delivery and installation tracking. |
| **Payments & invoices** | Tax invoices from orders, advance / partial / full payments, refunds, mandatory UTR for bank / UPI / cheque, numbered receipts, automatic balances and statuses (pending, partially paid, paid, overdue, refunded), void with audit trail, outstanding and ageing view. Quotations are never treated as invoices. |
| **Inventory** | Per-warehouse on hand / reserved / available / damaged / sold, purchases from suppliers, adjustments with mandatory reasons, damage and repair, transfers, low-stock alerts, full movement ledger, negative stock blocked unless explicitly authorised. |
| **Suppliers** | Supplier master, products supplied with cost and lead time, purchase history, documents. |
| **Follow-ups** | Calls, WhatsApp, e-mail, demos, meetings, site visits. Today / upcoming / overdue tabs, reminders, outcome recording, rescheduling with history. **Missed follow-ups are never closed automatically.** |
| **Tasks** | Linked to leads, customers, quotations, orders or service jobs. |
| **Sales team** | Users and employee records, 6 roles, performance from real activity data (assigned, contacted, calls, interested, quotations, orders, revenue, conversion, follow-ups, lost) with comparison charts. |
| **Marketing campaigns** | Manual daily spend / impressions / clicks; CRM-attributed leads, qualified leads, orders, revenue; CPL, CPC, CTR, lead→customer, CPA, ROAS (shown only when data exists). Campaign comparison charts. |
| **Reports** | 22 reports (8 lead, 8 sales, 6 financial incl. GST summary and HSN summary) with date filters, totals, charts, Excel / CSV export and print-to-PDF. |
| **Service & installation** | Deliveries (team, vehicle, LR, received-by), installations with customer acknowledgement and warranty start, service requests with automatic warranty check, field teams. Progress moves the order forward. |
| **WhatsApp** | Official WhatsApp Cloud API: Connect with Facebook (Embedded Signup) or manual token; shared inbox with 24-hour window rules; Meta templates (14 ready-made, submitted in one click); automations (new-lead welcome and 7-day follow-up, follow-up confirmations and reminders for customers and salespeople, quotation / order / payment messages, win-back); self-service menu for customers (quotation, order status, payments, catalogue, call back); team alerts and a morning summary on WhatsApp; STOP / START opt-out. Click-to-chat still works without the API. See `docs/WHATSAPP-SETUP.md`. |
| **Integrations** | Website / landing-page lead capture API, Meta Lead Ads webhook, WhatsApp Cloud API webhook. Google Ads credentials can be stored; automatic spend sync is not active (see Limitations). |
| **Notifications** | In-app centre and bell, per-user preferences (in-app / e-mail) for 13 alert types. |
| **Settings** | Company profile and logo, numbering prefixes (per financial year), GST and terms defaults, lead rules, round-robin pool, sources, lost reasons, stage names / colours, inventory policy, SMTP, roles and permission matrix, WhatsApp templates, integrations, audit log, login history, backups, system status. |
| **Security** | PDO prepared statements everywhere, `password_hash`, CSRF on every POST, output escaping, role-based access checked on every request (URL guessing returns 403/404), record-level scoping, login rate limiting and account lockout, session fixation protection, idle timeout, upload MIME sniffing and image re-encoding, private file storage, encrypted API credentials, audit log, `.htaccess` hardening. |

---

## Folder structure

```
CRM Test/
├── public_html/              → upload into your Hostinger public_html (the web root)
│   ├── index.php             front controller (all routes)
│   ├── install.php           one-time installer (deletes itself)
│   ├── cron.php              URL trigger for scheduled jobs (secret key)
│   ├── .htaccess             HTTPS, routing, blocks private paths
│   ├── assets/css|js|images  theme, scripts, logo
│   └── uploads/              product images and logo (PHP execution disabled)
├── crm_app/                  → upload NEXT TO public_html (not inside it)
│   ├── bootstrap.php
│   ├── config/               config.sample.php (installer writes config.php)
│   ├── core/                 DB, Auth, router, helpers, option lists
│   ├── services/             business rules: GST, leads, orders, inventory, …
│   ├── modules/<module>/     controller.php + views/ for each of the 18 sections
│   ├── views/                layouts and shared partials
│   ├── cron/reminders.php    scheduled jobs (CLI)
│   └── storage/              logs, sessions, private uploads, backups (deny-all)
├── database/database.sql     complete schema (48 tables) + seed data
└── docs/                     installation, Hostinger deployment, testing, backup
```

`crm_app` contains configuration, logs and private documents, so it lives outside the web root. If your hosting layout makes that impossible, it can sit inside `public_html`; its `.htaccess` and the root rewrite rules then block all web access to it.

---

## Quick start

1. Create a MySQL database and user in hPanel.
2. Upload `public_html/*` into `public_html`, and `crm_app/` + `database/` next to it.
3. Open `https://your-domain/install.php`, enter the database details, company and first Super Admin.
4. Sign in, complete **Settings → Company** (GSTIN, address, bank details, logo), add users under **Sales Team**, add products, and set up the cron job.

Full instructions: [docs/DEPLOYMENT-HOSTINGER.md](docs/DEPLOYMENT-HOSTINGER.md) · generic install: [docs/INSTALLATION.md](docs/INSTALLATION.md) · QA: [docs/TESTING-CHECKLIST.md](docs/TESTING-CHECKLIST.md) · backups: [docs/BACKUP-RESTORE.md](docs/BACKUP-RESTORE.md)

---

## Default roles

| Role | Can do |
|---|---|
| Super Admin | Everything, including settings, roles, integrations and backups |
| Admin | Everything except system settings, roles, integrations and backups |
| Sales Manager | All leads and customers, assignment, pipeline, quotation approval, team performance, lead and sales reports |
| Sales Executive | Own leads, customers, quotations and orders; follow-ups and tasks |
| Operations Manager | Orders, delivery, installation, service, inventory, suppliers |
| Accounts Manager | Invoices, payments, refunds, outstanding, financial reports |

Every permission can be changed in **Settings → Roles & permissions**, and new roles can be created.

---

## Business rules enforced by the server

1. Unique, sequential Lead IDs; quotation / order / invoice / receipt numbers restart every financial year (April).
2. Manual or round-robin assignment; every assignment and reassignment is logged.
3. Every status change is logged; Lost needs a reason, Won needs conversion to a customer.
4. Every follow-up belongs to a lead or a customer; overdue ones stay pending until someone records the outcome.
5. Only approved quotations become orders; orders copy prices and taxes exactly.
6. Payments recalculate order and invoice balances in a transaction; refunds cannot exceed money received; overpayment is refused.
7. Stock is reserved on order confirmation and deducted at dispatch; physical stock cannot go negative without an authorised override; cancellation releases or (with permission) returns stock.
8. Orders with money received cannot be cancelled until refunded; closed orders must be fully paid.
9. Deleted or changed financial records (payments, invoices, orders, prices, permissions, settings) are written to the audit log.
10. All monetary maths happens on the server in paise (integers) to avoid rounding drift.

---

## Limitations (honest list)

- **PDFs** are produced in the browser (html2pdf.js) or with the browser's Print → Save as PDF from a print-optimised A4 page. The server does not store PDF files.
- **Google Ads**: credentials can be saved, but automatic spend import is not implemented; enter campaign spend daily or weekly on the campaign page.
- **Meta Lead Ads, WhatsApp Cloud API and SMTP** are implemented against the official APIs but were not tested against live Meta / mail servers during development (no credentials were available). WhatsApp was tested end to end against a local stand-in for the Graph API that mimics Meta's responses; "Connect with Facebook" additionally needs a Meta app with Embedded Signup enabled. Test them with your accounts after setup; failures appear in Settings → Integrations → Recent events and in `crm_app/storage/logs`.
- Prices are entered **exclusive of GST**.
- One active tax invoice per order (cancel and re-issue to correct); dispatch is for the whole order (no partial shipments).
- Front-end libraries load from public CDNs (jsDelivr, cdnjs, Google Fonts). The CRM needs internet access in the browser.
- Sessions are bound to the browser's user agent; a browser update mid-session signs the user out (by design).
