# Enterprise CRM Platform – Database Design (PostgreSQL 16 + Prisma)

Status: **PLAN, awaiting approval**. The Prisma schema in `packages/db` will implement exactly this design;
changes go through Prisma migrations only.

## Conventions (every table)

| Rule | Implementation |
|---|---|
| Primary keys | `id UUID` (UUID v7 generated in the app → time-ordered, index friendly) |
| Tenant isolation | `organization_id UUID NOT NULL` FK on every tenant table + **Row-Level Security** policy `organization_id = current_setting('app.current_org_id')::uuid` |
| Timestamps | `created_at`, `updated_at` (`timestamptz`, UTC); UI shows Asia/Kolkata or the org's time zone |
| Authorship | `created_by`, `updated_by` → `users.id` where meaningful |
| Soft delete | `deleted_at` on users, customers, leads, products, categories, campaigns. **Never** on financial documents |
| Money | `NUMERIC(14,2)`; quantities `NUMERIC(12,3)`; tax rates `NUMERIC(5,2)` |
| Human numbers | Unique per organisation: `(organization_id, number)` e.g. `ENQ-2026-000123`, `INV/2026-27/0001` |
| Enums | PostgreSQL enums for fixed workflows (lead status, document status); lookup tables for org-editable lists |
| Financial writes | One database transaction per issue/cancel/payment, with `SELECT … FOR UPDATE` on the sequence row |

Tables marked **(+)** are additions to the list in the master prompt, needed to meet its own requirements.

---

## 1. Tenancy, identity and access

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ USER_ROLES : "has members"
    USERS ||--o{ USER_ROLES : "belongs to orgs"
    ROLES ||--o{ USER_ROLES : "granted"
    ROLES ||--o{ ROLE_PERMISSIONS : has
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : "in"
    ORGANIZATIONS ||--o{ ROLES : defines
    ORGANIZATIONS ||--|| COMPANY_SETTINGS : configures
    ORGANIZATIONS ||--o{ NUMBER_SEQUENCES : numbers
    ORGANIZATIONS ||--o{ AUDIT_LOGS : records
    USERS ||--o{ NOTIFICATIONS : receives
    USERS ||--o{ USERS : "reports to (manager_id)"

    ORGANIZATIONS {
        uuid id PK
        string name
        string slug UK
        string plan
        string status
        timestamptz created_at
    }
    USERS {
        uuid id PK
        string cognito_sub UK
        string email UK
        string name
        string mobile
        uuid manager_id FK
        timestamptz last_login_at
        timestamptz deleted_at
    }
    USER_ROLES {
        uuid id PK
        uuid organization_id FK
        uuid user_id FK
        uuid role_id FK
        bool is_active
    }
    ROLES {
        uuid id PK
        uuid organization_id FK
        string key "admin | sales_manager | sales_executive | accounts"
        string name
        bool is_system
    }
    PERMISSIONS {
        uuid id PK
        string key UK "lead.transfer, invoice.issue ..."
        string scope_options "own | team | org"
    }
    ROLE_PERMISSIONS {
        uuid role_id FK
        uuid permission_id FK
        string scope
    }
    COMPANY_SETTINGS {
        uuid organization_id PK
        string legal_name
        string gstin
        string pan
        string state_code
        jsonb address
        jsonb bank_details
        string invoice_prefix
        int fy_start_month
        uuid logo_document_id FK
        uuid signature_document_id FK
    }
    NUMBER_SEQUENCES {
        uuid id PK
        uuid organization_id FK
        string document_type
        string financial_year
        bigint next_value
    }
    AUDIT_LOGS {
        uuid id PK
        uuid organization_id FK
        uuid user_id FK
        string action
        string entity_type
        uuid entity_id
        jsonb before
        jsonb after
        inet ip
        timestamptz created_at
    }
    NOTIFICATIONS {
        uuid id PK
        uuid organization_id FK
        uuid user_id FK
        string type
        jsonb payload
        timestamptz read_at
    }
```

Notes
- `user_roles` doubles as the **membership** table: one user can belong to several organisations (SaaS).
- `audit_logs` is append-only: the API's database role has `INSERT` but no `UPDATE`/`DELETE` on it.

---

## 2. QR campaigns, leads and follow-ups

```mermaid
erDiagram
    QR_CAMPAIGNS ||--o{ QR_CODES : has
    QR_CODES ||--o{ LEADS : "captured"
    PRODUCTS ||--o{ QR_CODES : "promotes (optional)"
    CUSTOMERS ||--o{ LEADS : "linked when known"
    USERS ||--o{ LEADS : "assigned_to"
    LEADS ||--o{ LEAD_ASSIGNMENTS : "ownership history"
    LEADS ||--o{ LEAD_TRANSFER_HISTORY : transfers
    LEADS ||--o{ LEAD_ACTIVITIES : timeline
    LEADS ||--o{ FOLLOW_UPS : schedules

    QR_CAMPAIGNS {
        uuid id PK
        uuid organization_id FK
        string name
        string channel "exhibition | website | brochure | ads"
        date starts_on
        date ends_on
        bool is_active
    }
    QR_CODES {
        uuid id PK
        uuid organization_id FK
        uuid campaign_id FK
        uuid product_id FK
        string code UK "short public code in the URL"
        string label
        int scan_count
        bool is_active
    }
    LEADS {
        uuid id PK
        uuid organization_id FK
        string lead_number UK
        string enquiry_number UK
        string status "new | unassigned | assigned | contacted | interested | follow_up | quotation_sent | negotiation | won | lost"
        string priority
        string source_type "qr | manual | import | website | whatsapp"
        uuid qr_code_id FK
        uuid customer_id FK
        uuid assigned_to FK
        string contact_name
        string company_name
        string mobile_e164
        string whatsapp_e164
        string email
        string city
        string state_code
        string country
        uuid product_id FK
        numeric quantity
        text message
        string lost_reason
        timestamptz last_contacted_at
        timestamptz next_follow_up_at
        timestamptz deleted_at
    }
    LEAD_ASSIGNMENTS {
        uuid id PK
        uuid organization_id FK
        uuid lead_id FK
        uuid user_id FK
        uuid assigned_by FK
        string method "manual | round_robin | transfer | import"
        timestamptz assigned_at
        timestamptz unassigned_at
    }
    LEAD_TRANSFER_HISTORY {
        uuid id PK
        uuid organization_id FK
        uuid lead_id FK
        uuid from_user_id FK
        uuid to_user_id FK
        uuid transferred_by FK
        text reason "required"
        timestamptz created_at
    }
    LEAD_ACTIVITIES {
        uuid id PK
        uuid organization_id FK
        uuid lead_id FK
        uuid user_id FK
        string type "note | call | status_change | whatsapp | email | quotation | system"
        jsonb data
        timestamptz created_at
    }
    FOLLOW_UPS {
        uuid id PK
        uuid organization_id FK
        uuid lead_id FK
        uuid customer_id FK
        uuid assigned_to FK
        timestamptz due_at
        string priority
        string channel
        text remarks
        string status "pending | done | rescheduled | cancelled"
        text outcome
        timestamptz completed_at
    }
```

Rules
- `lead_assignments` and `lead_transfer_history` are **append-only**: ownership history is never deleted.
- Duplicate enquiries: a submission with the same mobile number for the same QR code within 24 hours
  updates the existing lead instead of creating a new one (checked in the service inside a transaction
  with an advisory lock on the phone number). Phone and e-mail are also matched against existing leads
  and customers before a new customer is created.
- Indexes: `(organization_id, status)`, `(organization_id, assigned_to, status)`,
  `(organization_id, next_follow_up_at)`, `(organization_id, created_at)`, `(organization_id, mobile_e164)`,
  `follow_ups (organization_id, assigned_to, status, due_at)`.

---

## 3. Customers and product catalogue

```mermaid
erDiagram
    CUSTOMERS ||--o{ CUSTOMER_CONTACTS : has
    CUSTOMERS ||--o{ CUSTOMER_ADDRESSES : "billing / shipping (+)"
    PRODUCT_CATEGORIES ||--o{ PRODUCT_CATEGORIES : "subcategory"
    PRODUCT_CATEGORIES ||--o{ PRODUCTS : groups
    PRODUCTS ||--o{ PRODUCT_IMAGES : has
    PRODUCTS ||--o{ PRODUCT_SPECIFICATIONS : has
    PRODUCTS ||--o{ PRODUCT_DOCUMENTS : has
    DOCUMENTS ||--o{ PRODUCT_IMAGES : file
    DOCUMENTS ||--o{ PRODUCT_DOCUMENTS : file

    CUSTOMERS {
        uuid id PK
        uuid organization_id FK
        string customer_number UK
        string name
        string company_name
        string customer_type "b2b | b2c | dealer | institution"
        string mobile_e164
        string whatsapp_e164
        string email
        string gstin
        string state_code
        string country
        text notes
        timestamptz deleted_at
    }
    CUSTOMER_CONTACTS {
        uuid id PK
        uuid organization_id FK
        uuid customer_id FK
        string name
        string designation
        string mobile_e164
        string email
        bool is_primary
    }
    CUSTOMER_ADDRESSES {
        uuid id PK
        uuid organization_id FK
        uuid customer_id FK
        string type "billing | shipping"
        string line1
        string city
        string state_code
        string pincode
        string country
        bool is_default
    }
    PRODUCT_CATEGORIES {
        uuid id PK
        uuid organization_id FK
        uuid parent_id FK
        string name
    }
    PRODUCTS {
        uuid id PK
        uuid organization_id FK
        uuid category_id FK
        string sku UK
        string name
        text description
        string unit
        numeric selling_price
        numeric purchase_price "restricted permission"
        numeric gst_rate
        numeric cess_rate
        string hsn_code
        numeric stock_quantity
        bool is_active
        timestamptz deleted_at
    }
    PRODUCT_SPECIFICATIONS {
        uuid id PK
        uuid organization_id FK
        uuid product_id FK
        string attribute "length, power, material..."
        string value
        string unit
        int sort_order
    }
    PRODUCT_IMAGES {
        uuid id PK
        uuid product_id FK
        uuid document_id FK
        int sort_order
    }
    PRODUCT_DOCUMENTS {
        uuid id PK
        uuid product_id FK
        uuid document_id FK
        string title
    }
    DOCUMENTS {
        uuid id PK
        uuid organization_id FK
        string kind "image | pdf | spec | generated_invoice ..."
        string s3_key
        string mime_type
        bigint size_bytes
        string sha256
        uuid uploaded_by FK
    }
```

- Unique: `customers (organization_id, mobile_e164)` where not deleted; `products (organization_id, sku)`.
- `purchase_price` is excluded from API responses unless the caller has `product.cost.read`.

---

## 4. Quotations, proforma, tax invoices, notes and payments

```mermaid
erDiagram
    CUSTOMERS ||--o{ QUOTATIONS : receives
    LEADS ||--o{ QUOTATIONS : "for"
    QUOTATIONS ||--o{ QUOTATION_ITEMS : lines
    QUOTATIONS ||--o{ PROFORMA_INVOICES : "converted to"
    PROFORMA_INVOICES ||--o{ PROFORMA_INVOICE_ITEMS : lines
    QUOTATIONS ||--o{ TAX_INVOICES : "converted to"
    PROFORMA_INVOICES ||--o{ TAX_INVOICES : "converted to"
    TAX_INVOICES ||--o{ TAX_INVOICE_ITEMS : lines
    TAX_INVOICES ||--o{ CREDIT_NOTES : "adjusted by (+)"
    TAX_INVOICES ||--o{ DEBIT_NOTES : "adjusted by (+)"
    CREDIT_NOTES ||--o{ CREDIT_NOTE_ITEMS : "lines (+)"
    DEBIT_NOTES ||--o{ DEBIT_NOTE_ITEMS : "lines (+)"
    TAX_INVOICES ||--o{ PAYMENTS : "settled by"
    PROFORMA_INVOICES ||--o{ PAYMENTS : "advance against"
    PRODUCTS ||--o{ QUOTATION_ITEMS : "snapshot of"
    PRODUCTS ||--o{ TAX_INVOICE_ITEMS : "snapshot of"
    DOCUMENTS ||--o{ TAX_INVOICES : "PDF"

    QUOTATIONS {
        uuid id PK
        uuid organization_id FK
        string quotation_number UK
        int revision
        uuid customer_id FK
        uuid lead_id FK
        string status "draft | sent | viewed | accepted | rejected | expired"
        date valid_until
        string place_of_supply_state
        string supply_type "intra | inter"
        numeric subtotal
        numeric discount_total
        numeric taxable_total
        numeric cgst_total
        numeric sgst_total
        numeric igst_total
        numeric cess_total
        numeric shipping_charges
        numeric other_charges
        numeric round_off
        numeric grand_total
        text terms
        text payment_terms
        timestamptz sent_at
        timestamptz viewed_at
    }
    QUOTATION_ITEMS {
        uuid id PK
        uuid quotation_id FK
        uuid product_id FK
        string description
        string hsn_code
        string unit
        numeric quantity
        numeric unit_price
        numeric discount
        numeric taxable_value
        numeric gst_rate
        numeric cgst
        numeric sgst
        numeric igst
        numeric cess
        numeric line_total
    }
    PROFORMA_INVOICES {
        uuid id PK
        uuid organization_id FK
        string proforma_number UK
        uuid quotation_id FK
        uuid customer_id FK
        string status "draft | issued | converted | cancelled"
        jsonb bill_to_snapshot
        jsonb ship_to_snapshot
        numeric grand_total
        jsonb bank_details_snapshot
    }
    PROFORMA_INVOICE_ITEMS {
        uuid id PK
        uuid proforma_invoice_id FK
        numeric quantity
        numeric unit_price
        numeric taxable_value
        numeric line_total
    }
    TAX_INVOICES {
        uuid id PK
        uuid organization_id FK
        string invoice_number UK
        string financial_year
        date invoice_date
        string status "draft | issued | cancelled"
        uuid customer_id FK
        string customer_gstin
        jsonb bill_to_snapshot
        jsonb ship_to_snapshot
        string place_of_supply_state
        string supply_type
        numeric taxable_total
        numeric cgst_total
        numeric sgst_total
        numeric igst_total
        numeric cess_total
        numeric grand_total
        string amount_in_words
        string payment_status "unpaid | partial | paid | overdue"
        numeric amount_paid
        string irn "e-invoice, optional"
        string ack_number
        text signed_qr
        timestamptz issued_at
        timestamptz cancelled_at
        text cancel_reason
        uuid pdf_document_id FK
    }
    TAX_INVOICE_ITEMS {
        uuid id PK
        uuid tax_invoice_id FK
        uuid product_id FK
        string description
        string hsn_code
        string unit
        numeric quantity
        numeric unit_price
        numeric discount
        numeric taxable_value
        numeric gst_rate
        numeric cgst
        numeric sgst
        numeric igst
        numeric cess
        numeric line_total
    }
    CREDIT_NOTES {
        uuid id PK
        uuid organization_id FK
        string note_number UK
        uuid tax_invoice_id FK
        string reason
        numeric grand_total
        timestamptz issued_at
    }
    CREDIT_NOTE_ITEMS {
        uuid id PK
        uuid credit_note_id FK
        numeric taxable_value
        numeric tax_amount
    }
    DEBIT_NOTES {
        uuid id PK
        uuid organization_id FK
        string note_number UK
        uuid tax_invoice_id FK
        string reason
        numeric grand_total
        timestamptz issued_at
    }
    DEBIT_NOTE_ITEMS {
        uuid id PK
        uuid debit_note_id FK
        numeric taxable_value
        numeric tax_amount
    }
    PAYMENTS {
        uuid id PK
        uuid organization_id FK
        string receipt_number UK
        uuid tax_invoice_id FK
        uuid proforma_invoice_id FK
        uuid customer_id FK
        date paid_on
        numeric amount
        string method "bank | upi | cheque | cash | card"
        string reference "UTR / cheque no."
        string status "received | bounced | refunded | void"
    }
```

Rules
- Items copy product name, HSN, unit and price at the time of the document (**snapshots**), so later
  catalogue changes never alter old documents. Customer and address details are snapshotted too.
- Trigger `tax_invoices_immutable`: once `status = 'issued'`, only `status → cancelled`, `cancelled_at`,
  `cancel_reason`, `payment_status`, `amount_paid`, `pdf_document_id` and e-invoice fields may change;
  `tax_invoice_items` of an issued invoice cannot change at all. Same for issued credit/debit notes.
- `payments` updates `tax_invoices.amount_paid` / `payment_status` in the same transaction.
- Sales orders (mentioned in the prompt as a conversion target) are deferred to decision D4.

---

## 5. WhatsApp, e-mail and consent

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ WHATSAPP_ACCOUNTS : connects
    WHATSAPP_ACCOUNTS ||--o{ WHATSAPP_TEMPLATES : owns
    WHATSAPP_ACCOUNTS ||--o{ WHATSAPP_CONVERSATIONS : hosts
    WHATSAPP_CONVERSATIONS ||--o{ WHATSAPP_MESSAGES : contains
    CUSTOMERS ||--o{ WHATSAPP_CONVERSATIONS : "linked"
    LEADS ||--o{ WHATSAPP_CONVERSATIONS : "linked"
    WHATSAPP_ACCOUNTS ||--o{ WHATSAPP_WEBHOOK_EVENTS : "raw events (+)"
    CUSTOMERS ||--o{ CONTACT_CONSENTS : "opt-in / opt-out (+)"
    ORGANIZATIONS ||--o{ EMAIL_LOGS : sends

    WHATSAPP_ACCOUNTS {
        uuid id PK
        uuid organization_id FK
        string waba_id
        string phone_number_id UK
        string display_phone
        bytea access_token_encrypted "KMS envelope"
        string webhook_verify_token_hash
        string connection_status
        string meta_verified_status "recorded only, never assumed"
        timestamptz last_checked_at
    }
    WHATSAPP_TEMPLATES {
        uuid id PK
        uuid organization_id FK
        uuid whatsapp_account_id FK
        string name
        string language
        string category "utility | marketing | authentication"
        string meta_status "pending | approved | rejected | paused"
        jsonb components
    }
    WHATSAPP_CONVERSATIONS {
        uuid id PK
        uuid organization_id FK
        uuid whatsapp_account_id FK
        string contact_wa_id
        uuid customer_id FK
        uuid lead_id FK
        uuid assigned_to FK
        timestamptz last_inbound_at "24-hour window start"
    }
    WHATSAPP_MESSAGES {
        uuid id PK
        uuid organization_id FK
        uuid conversation_id FK
        string wamid UK
        string direction "in | out"
        string type "text | template | document | image"
        jsonb content
        uuid document_id FK
        string status "queued | sent | delivered | read | failed"
        string error_code
        uuid sent_by FK
        timestamptz status_at
    }
    WHATSAPP_WEBHOOK_EVENTS {
        uuid id PK
        uuid whatsapp_account_id FK
        string event_key UK "idempotency"
        jsonb payload
        timestamptz processed_at
    }
    CONTACT_CONSENTS {
        uuid id PK
        uuid organization_id FK
        uuid customer_id FK
        uuid lead_id FK
        string channel "whatsapp | email"
        string status "opted_in | opted_out"
        string source "qr_form | inbound_message | manual"
        timestamptz recorded_at
    }
    EMAIL_LOGS {
        uuid id PK
        uuid organization_id FK
        string to_address
        string template
        string subject
        uuid document_id FK
        string ses_message_id UK
        string status "queued | sent | delivered | bounced | complained | failed"
        text error
    }
```

Rules
- Free-form WhatsApp messages are blocked by the API when `now() - last_inbound_at > 24 h`; only approved
  templates can be sent then. Opted-out contacts receive nothing; inbound `STOP` sets `opted_out`.
- The QR enquiry form records WhatsApp consent only when the customer ticks an explicit opt-in box.

---

## 6. Row-Level Security sketch

```sql
ALTER TABLE leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE leads FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON leads
  USING (organization_id = current_setting('app.current_org_id', true)::uuid)
  WITH CHECK (organization_id = current_setting('app.current_org_id', true)::uuid);
-- Applied by migration to every table that has organization_id.
-- The API connects as role crm_app (not the table owner), so FORCE RLS always applies.
-- Each request: BEGIN; SET LOCAL app.current_org_id = '<uuid>'; …queries…; COMMIT;
```

Isolation is covered by automated tests: a user of organisation A must get `404` (not `403`, to avoid
leaking existence) for every record of organisation B, through every endpoint.
