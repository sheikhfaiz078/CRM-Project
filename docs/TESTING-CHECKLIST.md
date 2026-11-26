# Testing checklist

Use this list after installing on Hostinger (and after every update). The **Dev result** column records what was verified during development on PHP 8.3.36 + MariaDB 11.4 with real database operations (HTTP requests against the running app, plus a browser pass at desktop and 375 px mobile width).

Legend: ✅ verified in development · 🔶 implemented, needs your live accounts to verify · ☐ for you to tick on your server

## 1. Installation & security
| # | Check | Dev result | Live |
|---|---|---|---|
| 1.1 | `install.php` imports the schema into an empty DB, writes config, creates Super Admin, deletes itself | ✅ | ☐ |
| 1.2 | Re-uploaded `install.php` shows "Already installed" (lock file) | ✅ | ☐ |
| 1.3 | `database.sql` imports twice without errors or duplicate seed rows | ✅ (48 tables) | ☐ |
| 1.4 | `/crm_app/...`, `/database/...`, `*.sql`, `*.log`, dotfiles return 403 | ✅ rules in `.htaccess` | ☐ |
| 1.5 | HTTP redirects to HTTPS; Settings → System status shows HTTPS = Yes, Debug = Off | ✅ logic | ☐ |
| 1.6 | All POST requests without a CSRF token are refused | ✅ | ☐ |
| 1.7 | Unauthenticated pages redirect to sign-in; AJAX returns 401 JSON | ✅ | ☐ |

## 2. Login & users
| # | Check | Dev result | Live |
|---|---|---|---|
| 2.1 | Sign in / sign out (sign-out only by POST) | ✅ | ☐ |
| 2.2 | 5 wrong passwords lock the account for 15 minutes; IP limit after 20 | ✅ logic, history recorded | ☐ |
| 2.3 | Forgot password e-mail arrives; link works once within 60 minutes | 🔶 needs SMTP | ☐ |
| 2.4 | Create users per role; weak passwords rejected; cannot deactivate yourself; last Super Admin protected | ✅ | ☐ |
| 2.5 | Login history and audit log record sign-ins and changes | ✅ | ☐ |

## 3. Permissions (sign in as a Sales Executive)
| # | Check | Dev result | Live |
|---|---|---|---|
| 3.1 | Sees only own leads / customers / quotations / orders; other records return 404 by URL | ✅ | ☐ |
| 3.2 | Settings, Sales Team, Payments, Inventory, Reports, Campaigns, Suppliers return 403 | ✅ | ☐ |
| 3.3 | Delete lead, assign lead, approve quotation, record payment, save settings are refused | ✅ | ☐ |
| 3.4 | Sidebar only shows permitted sections | ✅ | ☐ |

## 4. Leads, duplicates, pipeline
| # | Check | Dev result | Live |
|---|---|---|---|
| 4.1 | Create lead (full form and Quick lead); Lead ID auto-generated | ✅ | ☐ |
| 4.2 | Validation errors shown next to fields | ✅ | ☐ |
| 4.3 | Same mobile (any format: +91, spaces) → duplicate warning; "Save anyway" flags it for review | ✅ | ☐ |
| 4.4 | Duplicate review: merge / keep / close as duplicate | ✅ pages; merge logic reviewed | ☐ |
| 4.5 | Edit lead; changes appear in activity history | ✅ | ☐ |
| 4.6 | Assign / reassign; assignment history and notifications | ✅ | ☐ |
| 4.7 | Round-robin assignment distributes to the pool | ✅ logic | ☐ |
| 4.8 | Lost without reason is refused; Won without conversion is refused | ✅ | ☐ |
| 4.9 | Kanban drag changes stage; Lost / Won open the dialog instead | ✅ | ☐ |
| 4.10 | Filters (status, source, campaign, city, category, budget, dates, follow-up, priority) and sorting | ✅ | ☐ |
| 4.11 | Bulk assign / status / priority / delete | ✅ | ☐ |
| 4.12 | CSV import (skip / flag duplicates, row errors reported, DD/MM/YYYY dates) | ✅ | ☐ |
| 4.13 | Excel (.xlsx) template download → re-import | ✅ | ☐ |
| 4.14 | Export CSV and Excel with current filters | ✅ | ☐ |
| 4.15 | Notes, call logs, attachments (PDF accepted; `.php` disguised as image rejected) | ✅ | ☐ |

## 5. Customers
| # | Check | Dev result | Live |
|---|---|---|---|
| 5.1 | Convert lead → customer; lead history linked | ✅ | ☐ |
| 5.2 | GSTIN format and GSTIN-vs-state mismatch are rejected | ✅ | ☐ |
| 5.3 | Addresses, orders, quotations, invoices, payments, purchase and service history tabs | ✅ | ☐ |
| 5.4 | Customer with orders cannot be deleted | ✅ logic | ☐ |

## 6. Products & inventory
| # | Check | Dev result | Live |
|---|---|---|---|
| 6.1 | Create product with opening stock; duplicate SKU and invalid GST rate rejected | ✅ | ☐ |
| 6.2 | Image upload resized/re-encoded; non-images rejected | ✅ (1800 px → 1600 px JPEG) | ☐ |
| 6.3 | Product import (.xlsx) creates categories/subcategories; update mode | ✅ | ☐ |
| 6.3a | Import with Image URL column downloads images; re-run in update mode fetches only missing ones; needs PHP cURL | ✅ (396 rows, 396 images) | ☐ |
| 6.3b | Image File column links pictures already in uploads/ (missing file falls back to Image URL; paths outside uploads/ refused) | ✅ (396 linked in 1.7 s) | ☐ |
| 6.3e | Quotation builder saves from the browser (no plain `items` field overwrites the `items[...]` lines) | ✅ (saved QT/2026-27/0003, 2 lines) | ☐ |
| 6.3d | Category bulk delete: ticked or all empty; categories with products and parents keeping subcategories are skipped and named; GET refused | ✅ | ☐ |
| 6.3c | Update mode + "Also set stock" sets stock to the Opening Stock value via adjust in/out; re-run changes nothing; non-numbers rejected | ✅ | ☐ |
| 6.4 | Purchase in (supplier required), adjustment (reason required), damage, transfer between warehouses | ✅ | ☐ |
| 6.5 | Physical stock cannot go negative without authorisation | ✅ | ☐ |
| 6.6 | Movement ledger and low-stock alert | ✅ | ☐ |

## 7. Quotations & GST
| # | Check | Dev result | Live |
|---|---|---|---|
| 7.1 | Builder: catalogue search fills name, HSN, price, GST; stock hint | ✅ | ☐ |
| 7.2 | Intra-state: CGST + SGST; inter-state: IGST | ✅ | ☐ |
| 7.3 | Line + overall discount before tax; charges taxed at 18%; optional items excluded; round-off | ✅ hand-checked: ₹6,31,987.00 example | ☐ |
| 7.4 | Server-verified totals badge in the builder | ✅ | ☐ |
| 7.5 | Send → lead moves to "Quotation Sent"; customer link marks "Viewed" with view count | ✅ | ☐ |
| 7.6 | Approval workflow; approved quotations locked; revise creates a new draft | ✅ | ☐ |
| 7.7 | PDF / print layout (logo, GST summary, words, terms, signature) | ✅ | ☐ |
| 7.8 | E-mail quotation | 🔶 needs SMTP | ☐ |
| 7.9 | Expired quotations set by cron | ✅ | ☐ |

## 8. Orders, payments, invoices
| # | Check | Dev result | Live |
|---|---|---|---|
| 8.1 | Only approved quotations convert; prices/taxes copied exactly; stock reserved | ✅ | ☐ |
| 8.2 | Advance payment needs UTR for bank/UPI; overpayment refused; order auto-moves to Advance Received | ✅ | ☐ |
| 8.3 | Tax invoice from order; existing payments applied; partially paid → paid | ✅ | ☐ |
| 8.4 | Closing with balance refused; moving backwards needs a note | ✅ | ☐ |
| 8.5 | Dispatch deducts stock; delivery and installation move the order forward | ✅ | ☐ |
| 8.6 | Cancel with money held is refused; reservation released on cancel | ✅ | ☐ |
| 8.7 | Void payment (reason, audit) recalculates balances; refund ≤ received | ✅ logic | ☐ |
| 8.8 | Receipt and invoice documents | ✅ | ☐ |
| 8.9 | Fully paid order moves the lead to Won | ✅ | ☐ |

## 9. Follow-ups, tasks, notifications, cron
| # | Check | Dev result | Live |
|---|---|---|---|
| 9.1 | Schedule, complete (outcome required), reschedule (history kept), cancel (reason required) | ✅ | ☐ |
| 9.2 | Today / upcoming / overdue tabs and dashboard alert | ✅ | ☐ |
| 9.3 | Cron: reminders, overdue alerts – overdue follow-up stays **pending** | ✅ | ☐ |
| 9.4 | Cron via CLI and via `cron.php?key=` (wrong key = 403) | ✅ | ☐ |
| 9.5 | Notification bell, mark read / all read, preferences | ✅ | ☐ |
| 9.6 | Notification e-mails | 🔶 needs SMTP | ☐ |

## 10. Team, campaigns, reports, service
| # | Check | Dev result | Live |
|---|---|---|---|
| 10.1 | Team performance table and comparison charts | ✅ | ☐ |
| 10.2 | Campaign metrics; CPL/CPC/CPA/ROAS only when data exists; UTM auto-linking | ✅ | ☐ |
| 10.3 | All 22 reports render and export to Excel / CSV | ✅ | ☐ |
| 10.4 | Service request with automatic warranty check; completion needs resolution notes | ✅ | ☐ |
| 10.5 | Installation completion needs customer acknowledgement; sets warranty start | ✅ | ☐ |

## 11. Integrations
| # | Check | Dev result | Live |
|---|---|---|---|
| 11.1 | Website lead API: key check, honeypot, JSON + form posts, UTM → campaign | ✅ | ☐ |
| 11.2 | Meta Lead Ads webhook verification and lead fetch | 🔶 needs Meta app | ☐ |
| 11.3 | WhatsApp click-to-chat logged as "Opened", never "Sent" | ✅ | ☐ |
| 11.4 | WhatsApp Cloud API send + delivery/read webhook | ✅ against mock Graph API; 🔶 live Meta | ☐ |
| 11.5 | WhatsApp connect: manual token, Connect with Facebook (code exchange, account lookup, number registration, webhook subscription) | ✅ mock | ☐ |
| 11.6 | Templates: 14 ready-made submitted, custom template rules checked before submit, sync shows approved / rejected with reason | ✅ mock | ☐ |
| 11.7 | New lead: welcome + salesperson alert at once, day 1/3/7 via cron; stops on reply, STOP, won/lost; imported leads never messaged | ✅ | ☐ |
| 11.8 | Follow-up: confirmation, customer reminder 60 min and salesperson reminder 15 min before; reschedule moves reminders | ✅ | ☐ |
| 11.9 | Quotation sent, order status, overdue invoice (second reminder cancelled when paid), lost-lead win-back | ✅ | ☐ |
| 11.10 | Incoming: signature check, duplicate delivery ignored, unknown number becomes a lead, menu options 1-6, call back books a follow-up | ✅ | ☐ |
| 11.11 | Inbox: free reply inside 24 h, template outside, live polling, unread badge; morning summary once a day | ✅ | ☐ |

## 12. UI & responsiveness
| # | Check | Dev result | Live |
|---|---|---|---|
| 12.1 | Every link and dialog in the app loads without errors (automated crawl: 261 URLs) | ✅ | ☐ |
| 12.2 | Phone width: navigation drawer, stacked tables with touch-sized actions, toasts fit the screen | ✅ | ☐ |
| 12.3 | Tablet width: builder table scrolls horizontally, charts resize | ✅ | ☐ |
| 12.4 | No browser `alert()`; toasts and confirmation dialogs used throughout | ✅ | ☐ |
| 12.5 | Backup created and downloaded; restore tested on a copy database | ✅ create · ☐ restore | ☐ |
