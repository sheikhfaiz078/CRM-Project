-- CreateEnum
CREATE TYPE "GstNoteType" AS ENUM ('credit', 'debit');

-- CreateEnum
CREATE TYPE "GstNoteStatus" AS ENUM ('issued', 'cancelled');

-- CreateEnum
CREATE TYPE "GstNoteReason" AS ENUM ('goods_returned', 'price_reduction', 'discount_after_sale', 'deficiency_in_service', 'price_increase', 'additional_quantity', 'correction', 'other');

-- CreateEnum
CREATE TYPE "StoredFilePurpose" AS ENUM ('product_image', 'product_document', 'company_logo');

-- CreateEnum
CREATE TYPE "ProductFileKind" AS ENUM ('image', 'document');

-- CreateEnum
CREATE TYPE "AttributeType" AS ENUM ('text', 'number', 'select', 'boolean');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "DocumentSeries" ADD VALUE 'credit_note';
ALTER TYPE "DocumentSeries" ADD VALUE 'debit_note';

-- AlterTable
ALTER TABLE "company_settings" ADD COLUMN     "brand_color" VARCHAR(7) NOT NULL DEFAULT '#1D4ED8',
ADD COLUMN     "credit_note_prefix" VARCHAR(10) NOT NULL DEFAULT 'CN',
ADD COLUMN     "debit_note_prefix" VARCHAR(10) NOT NULL DEFAULT 'DN',
ADD COLUMN     "logo_file_id" UUID,
ADD COLUMN     "signatory_name" VARCHAR(120);

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "custom_attributes" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "product_code" VARCHAR(60),
ALTER COLUMN "unit" SET DEFAULT 'NOS';

-- AlterTable
ALTER TABLE "tax_invoices" ADD COLUMN     "credit_total" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "debit_total" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "product_attribute_definitions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "key" VARCHAR(40) NOT NULL,
    "label" VARCHAR(80) NOT NULL,
    "type" "AttributeType" NOT NULL,
    "options" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "unit" VARCHAR(30),
    "is_required" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "product_attribute_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stored_files" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "purpose" "StoredFilePurpose" NOT NULL,
    "file_name" VARCHAR(200) NOT NULL,
    "content_type" VARCHAR(100) NOT NULL,
    "byte_size" INTEGER NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "content" BYTEA NOT NULL,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stored_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_files" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "file_id" UUID NOT NULL,
    "kind" "ProductFileKind" NOT NULL,
    "title" VARCHAR(200),
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gst_notes" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "note_type" "GstNoteType" NOT NULL,
    "note_number" VARCHAR(40) NOT NULL,
    "financial_year" VARCHAR(9) NOT NULL,
    "tax_invoice_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "status" "GstNoteStatus" NOT NULL DEFAULT 'issued',
    "note_date" DATE NOT NULL,
    "reason" "GstNoteReason" NOT NULL,
    "reason_text" VARCHAR(1000),
    "place_of_supply_state" VARCHAR(2) NOT NULL,
    "supply_type" "SupplyType" NOT NULL,
    "seller_snapshot" JSONB NOT NULL,
    "bill_to_snapshot" JSONB NOT NULL,
    "taxable_total" DECIMAL(14,2) NOT NULL,
    "cgst_total" DECIMAL(14,2) NOT NULL,
    "sgst_total" DECIMAL(14,2) NOT NULL,
    "igst_total" DECIMAL(14,2) NOT NULL,
    "cess_total" DECIMAL(14,2) NOT NULL,
    "round_off" DECIMAL(14,2) NOT NULL,
    "grand_total" DECIMAL(14,2) NOT NULL,
    "amount_in_words" VARCHAR(300) NOT NULL,
    "issued_by_id" UUID,
    "cancelled_by_id" UUID,
    "cancelled_at" TIMESTAMPTZ(6),
    "cancel_reason" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "gst_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gst_note_items" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "gst_note_id" UUID NOT NULL,
    "tax_invoice_item_id" UUID NOT NULL,
    "line_no" SMALLINT NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "hsn_code" VARCHAR(8),
    "unit" VARCHAR(20) NOT NULL,
    "quantity" DECIMAL(12,3),
    "taxable_value" DECIMAL(14,2) NOT NULL,
    "gst_rate" DECIMAL(5,2) NOT NULL,
    "cess_rate" DECIMAL(5,2) NOT NULL,
    "cgst" DECIMAL(14,2) NOT NULL,
    "sgst" DECIMAL(14,2) NOT NULL,
    "igst" DECIMAL(14,2) NOT NULL,
    "cess" DECIMAL(14,2) NOT NULL,
    "line_total" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "gst_note_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "product_attribute_definitions_organization_id_key_key" ON "product_attribute_definitions"("organization_id", "key");

-- CreateIndex
CREATE INDEX "stored_files_organization_id_purpose_idx" ON "stored_files"("organization_id", "purpose");

-- CreateIndex
CREATE UNIQUE INDEX "product_files_file_id_key" ON "product_files"("file_id");

-- CreateIndex
CREATE INDEX "product_files_organization_id_product_id_kind_idx" ON "product_files"("organization_id", "product_id", "kind");

-- CreateIndex
CREATE INDEX "gst_notes_organization_id_tax_invoice_id_idx" ON "gst_notes"("organization_id", "tax_invoice_id");

-- CreateIndex
CREATE INDEX "gst_notes_organization_id_note_type_note_date_idx" ON "gst_notes"("organization_id", "note_type", "note_date");

-- CreateIndex
CREATE UNIQUE INDEX "gst_notes_organization_id_note_type_note_number_key" ON "gst_notes"("organization_id", "note_type", "note_number");

-- CreateIndex
CREATE INDEX "gst_note_items_organization_id_idx" ON "gst_note_items"("organization_id");

-- CreateIndex
CREATE INDEX "gst_note_items_tax_invoice_item_id_idx" ON "gst_note_items"("tax_invoice_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "gst_note_items_gst_note_id_line_no_key" ON "gst_note_items"("gst_note_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "company_settings_logo_file_id_key" ON "company_settings"("logo_file_id");

-- CreateIndex
CREATE UNIQUE INDEX "products_organization_id_product_code_key" ON "products"("organization_id", "product_code");

-- AddForeignKey
ALTER TABLE "company_settings" ADD CONSTRAINT "company_settings_logo_file_id_fkey" FOREIGN KEY ("logo_file_id") REFERENCES "stored_files"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_attribute_definitions" ADD CONSTRAINT "product_attribute_definitions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stored_files" ADD CONSTRAINT "stored_files_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stored_files" ADD CONSTRAINT "stored_files_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_files" ADD CONSTRAINT "product_files_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_files" ADD CONSTRAINT "product_files_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_files" ADD CONSTRAINT "product_files_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "stored_files"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gst_notes" ADD CONSTRAINT "gst_notes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gst_notes" ADD CONSTRAINT "gst_notes_tax_invoice_id_fkey" FOREIGN KEY ("tax_invoice_id") REFERENCES "tax_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gst_notes" ADD CONSTRAINT "gst_notes_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gst_notes" ADD CONSTRAINT "gst_notes_issued_by_id_fkey" FOREIGN KEY ("issued_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gst_notes" ADD CONSTRAINT "gst_notes_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gst_note_items" ADD CONSTRAINT "gst_note_items_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gst_note_items" ADD CONSTRAINT "gst_note_items_gst_note_id_fkey" FOREIGN KEY ("gst_note_id") REFERENCES "gst_notes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gst_note_items" ADD CONSTRAINT "gst_note_items_tax_invoice_item_id_fkey" FOREIGN KEY ("tax_invoice_item_id") REFERENCES "tax_invoice_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ── Hand-written additions (not generated by Prisma) ───────────────────────────────────────────

-- Units become GST Unique Quantity Codes (NOS, PCS, KGS ...), stored in capitals.
UPDATE "products" SET "unit" = upper("unit");

-- Row-level security for the new tenant tables (same policy as every other tenant table).
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['product_attribute_definitions', 'stored_files', 'product_files', 'gst_notes', 'gst_note_items']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I FOR ALL TO crm_app '
      'USING (organization_id = NULLIF(current_setting(''app.current_org_id'', true), '''')::uuid) '
      'WITH CHECK (organization_id = NULLIF(current_setting(''app.current_org_id'', true), '''')::uuid)',
      t
    );
  END LOOP;
END
$$;

-- File contents never change after upload; credit/debit notes are never deleted and their lines
-- never change.
REVOKE UPDATE ON TABLE "stored_files" FROM crm_app;
REVOKE DELETE ON TABLE "gst_notes" FROM crm_app;
REVOKE UPDATE, DELETE ON TABLE "gst_note_items" FROM crm_app;

-- Issued tax invoices: credit and debit note totals are maintained after issue, like payments.
CREATE OR REPLACE FUNCTION tax_invoices_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable_after_issue text[] := ARRAY[
    'status', 'payment_status', 'amount_paid', 'credit_total', 'debit_total',
    'cancelled_at', 'cancel_reason', 'cancelled_by_id',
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

-- Credit/debit notes are issued when created. Afterwards only cancellation is possible.
CREATE OR REPLACE FUNCTION gst_notes_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable text[] := ARRAY['status', 'cancelled_at', 'cancel_reason', 'cancelled_by_id', 'updated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'IMMUTABLE_DOCUMENT: % note % cannot be deleted', OLD.note_type, OLD.note_number;
  END IF;
  IF OLD.status = 'cancelled' THEN
    IF (to_jsonb(NEW) - 'updated_at') IS DISTINCT FROM (to_jsonb(OLD) - 'updated_at') THEN
      RAISE EXCEPTION 'IMMUTABLE_DOCUMENT: % note % is cancelled', OLD.note_type, OLD.note_number;
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.status <> 'cancelled' AND NEW.status <> 'issued' THEN
    RAISE EXCEPTION 'IMMUTABLE_DOCUMENT: invalid status %', NEW.status;
  END IF;
  IF (to_jsonb(NEW) - mutable) IS DISTINCT FROM (to_jsonb(OLD) - mutable) THEN
    RAISE EXCEPTION 'IMMUTABLE_DOCUMENT: % note % is issued and cannot be edited', OLD.note_type, OLD.note_number;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER gst_notes_immutable
  BEFORE UPDATE OR DELETE ON "gst_notes"
  FOR EACH ROW EXECUTE FUNCTION gst_notes_guard();

-- Lines may only be added in the transaction that created the note (and never once cancelled).
CREATE OR REPLACE FUNCTION gst_note_items_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  parent record;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'IMMUTABLE_DOCUMENT: lines of credit/debit notes cannot change';
  END IF;
  SELECT status::text AS status, xmin::text AS row_xid INTO parent
  FROM "gst_notes" WHERE id = NEW.gst_note_id;
  IF parent.status IS DISTINCT FROM 'issued'
     OR parent.row_xid IS DISTINCT FROM (txid_current() % 4294967296)::text THEN
    RAISE EXCEPTION 'IMMUTABLE_DOCUMENT: lines can only be added while the note is being created';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER gst_note_items_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON "gst_note_items"
  FOR EACH ROW EXECUTE FUNCTION gst_note_items_guard();
