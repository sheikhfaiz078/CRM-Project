-- Tenant isolation, least-privilege application role and financial-document protection.
-- Design: docs/platform/DATABASE.md section 6 and docs/platform/ARCHITECTURE.md section 5.
--
-- How it works
-- * Migrations run as the table owner. The API runs every tenant-scoped transaction as the
--   restricted role crm_app:  SELECT set_config('role', 'crm_app', true),
--                                   set_config('app.current_org_id', '<org uuid>', true);
-- * crm_app is not the table owner and has no BYPASSRLS, so the policies below always apply:
--   rows of other organisations are invisible and cannot be inserted or updated.
-- * Organisation-independent lookups (sign-in, public QR codes, webhooks) run as the owner
--   in a small number of audited code paths (apps/api/src/database/system-db.service.ts).

-- 1. Application role --------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app') THEN
    CREATE ROLE crm_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;

-- The connecting (owner) user must be able to switch to crm_app inside a transaction.
GRANT crm_app TO CURRENT_USER;

GRANT USAGE ON SCHEMA public TO crm_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO crm_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO crm_app;

-- Migration bookkeeping is never visible to the application role. (The table does not exist in
-- Prisma's temporary shadow database used by `prisma migrate dev`, hence the check.)
DO $$
BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    REVOKE ALL ON TABLE "_prisma_migrations" FROM crm_app;
  END IF;
END
$$;
-- Global tables: read-only for the application role (changed only by system code paths).
REVOKE INSERT, UPDATE, DELETE ON TABLE "organizations", "users", "permissions" FROM crm_app;
-- Append-only history.
REVOKE UPDATE, DELETE ON TABLE "audit_logs", "lead_transfers", "qr_submissions", "whatsapp_webhook_events" FROM crm_app;
REVOKE DELETE ON TABLE "lead_assignments", "lead_activities", "payments", "email_logs", "contact_consents" FROM crm_app;

-- 2. Row-Level Security on every table that has organization_id -------------------------------
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.table_name
    FROM information_schema.columns c
    JOIN information_schema.tables tb
      ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name AND tb.table_type = 'BASE TABLE'
    WHERE c.table_schema = 'public' AND c.column_name = 'organization_id'
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t.table_name);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I FOR ALL TO crm_app '
      'USING (organization_id = NULLIF(current_setting(''app.current_org_id'', true), '''')::uuid) '
      'WITH CHECK (organization_id = NULLIF(current_setting(''app.current_org_id'', true), '''')::uuid)',
      t.table_name
    );
  END LOOP;
END
$$;

-- An organisation can read only its own organisation row.
ALTER TABLE "organizations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "organizations" FOR SELECT TO crm_app
  USING (id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

-- Users are global (one person can belong to several organisations). The application role can
-- read only users who are members of the current organisation.
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
CREATE POLICY members_of_current_org ON "users" FOR SELECT TO crm_app
  USING (EXISTS (
    SELECT 1 FROM "memberships" m
    WHERE m.user_id = "users".id
      AND m.organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid
  ));

-- 3. Issued tax invoices are immutable ----------------------------------------------------------
-- After issue only payment tracking, cancellation and e-invoice fields may change.
-- Corrections are made with credit/debit notes, never by editing an issued invoice.
CREATE OR REPLACE FUNCTION tax_invoices_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable_after_issue text[] := ARRAY[
    'status', 'payment_status', 'amount_paid', 'cancelled_at', 'cancel_reason', 'cancelled_by_id',
    'irn', 'ack_number', 'ack_date', 'signed_qr', 'updated_at'
  ];
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'IMMUTABLE_DOCUMENT: tax invoice % is % and cannot be deleted', OLD.invoice_number, OLD.status;
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status = 'draft' THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'cancelled' THEN
    IF (to_jsonb(NEW) - 'updated_at') IS DISTINCT FROM (to_jsonb(OLD) - 'updated_at') THEN
      RAISE EXCEPTION 'IMMUTABLE_DOCUMENT: tax invoice % is cancelled', OLD.invoice_number;
    END IF;
    RETURN NEW;
  END IF;

  -- OLD.status = 'issued'
  IF NEW.status NOT IN ('issued', 'cancelled') THEN
    RAISE EXCEPTION 'IMMUTABLE_DOCUMENT: tax invoice % cannot go back to %', OLD.invoice_number, NEW.status;
  END IF;
  IF (to_jsonb(NEW) - mutable_after_issue) IS DISTINCT FROM (to_jsonb(OLD) - mutable_after_issue) THEN
    RAISE EXCEPTION 'IMMUTABLE_DOCUMENT: tax invoice % is issued and cannot be edited', OLD.invoice_number;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER tax_invoices_immutable
  BEFORE UPDATE OR DELETE ON "tax_invoices"
  FOR EACH ROW EXECUTE FUNCTION tax_invoices_guard();

CREATE OR REPLACE FUNCTION tax_invoice_items_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  parent_status text;
BEGIN
  SELECT status::text INTO parent_status
  FROM "tax_invoices"
  WHERE id = COALESCE(NEW.tax_invoice_id, OLD.tax_invoice_id);

  -- parent_status is NULL while a draft invoice is being deleted (cascade).
  IF parent_status IS NOT NULL AND parent_status <> 'draft' THEN
    RAISE EXCEPTION 'IMMUTABLE_DOCUMENT: items of a % tax invoice cannot change', parent_status;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER tax_invoice_items_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON "tax_invoice_items"
  FOR EACH ROW EXECUTE FUNCTION tax_invoice_items_guard();
