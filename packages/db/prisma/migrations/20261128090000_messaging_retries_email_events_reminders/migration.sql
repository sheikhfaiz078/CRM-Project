-- CreateEnum
CREATE TYPE "MessageChannel" AS ENUM ('whatsapp', 'email');

-- AlterEnum
ALTER TYPE "ConsentSource" ADD VALUE 'email_complaint';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "EmailStatus" ADD VALUE 'sending';
ALTER TYPE "EmailStatus" ADD VALUE 'delayed';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "WhatsappMessageStatus" ADD VALUE 'pending';
ALTER TYPE "WhatsappMessageStatus" ADD VALUE 'queued';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "WhatsappMessageType" ADD VALUE 'audio';
ALTER TYPE "WhatsappMessageType" ADD VALUE 'video';
ALTER TYPE "WhatsappMessageType" ADD VALUE 'sticker';
ALTER TYPE "WhatsappMessageType" ADD VALUE 'location';
ALTER TYPE "WhatsappMessageType" ADD VALUE 'contacts';
ALTER TYPE "WhatsappMessageType" ADD VALUE 'interactive';
ALTER TYPE "WhatsappMessageType" ADD VALUE 'reaction';

-- AlterTable
ALTER TABLE "contact_consents" ADD COLUMN     "note" VARCHAR(300);

-- AlterTable
ALTER TABLE "email_logs" ADD COLUMN     "status_at" TIMESTAMPTZ(6),
ADD COLUMN     "status_detail" VARCHAR(1000);

-- AlterTable
ALTER TABLE "whatsapp_conversations" ADD COLUMN     "unread_count" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "whatsapp_messages" ADD COLUMN     "attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "delivered_at" TIMESTAMPTZ(6),
ADD COLUMN     "next_attempt_at" TIMESTAMPTZ(6),
ADD COLUMN     "payload" JSONB,
ADD COLUMN     "read_at" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "email_events" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "email_log_id" UUID NOT NULL,
    "event_type" VARCHAR(30) NOT NULL,
    "recipients" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "detail" JSONB,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "provider_event_id" VARCHAR(200) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_reminders" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "tax_invoice_id" UUID NOT NULL,
    "channel" "MessageChannel" NOT NULL,
    "balance_due" DECIMAL(14,2) NOT NULL,
    "email_log_id" UUID,
    "whatsapp_message_id" UUID,
    "sent_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_reminders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "email_events_provider_event_id_key" ON "email_events"("provider_event_id");

-- CreateIndex
CREATE INDEX "email_events_organization_id_email_log_id_occurred_at_idx" ON "email_events"("organization_id", "email_log_id", "occurred_at");

-- CreateIndex
CREATE INDEX "payment_reminders_organization_id_tax_invoice_id_created_at_idx" ON "payment_reminders"("organization_id", "tax_invoice_id", "created_at");

-- CreateIndex
CREATE INDEX "whatsapp_conversations_organization_id_assigned_to_id_idx" ON "whatsapp_conversations"("organization_id", "assigned_to_id");

-- CreateIndex
CREATE INDEX "whatsapp_messages_organization_id_created_at_idx" ON "whatsapp_messages"("organization_id", "created_at");

-- AddForeignKey
ALTER TABLE "email_events" ADD CONSTRAINT "email_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_events" ADD CONSTRAINT "email_events_email_log_id_fkey" FOREIGN KEY ("email_log_id") REFERENCES "email_logs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_reminders" ADD CONSTRAINT "payment_reminders_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_reminders" ADD CONSTRAINT "payment_reminders_tax_invoice_id_fkey" FOREIGN KEY ("tax_invoice_id") REFERENCES "tax_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_reminders" ADD CONSTRAINT "payment_reminders_email_log_id_fkey" FOREIGN KEY ("email_log_id") REFERENCES "email_logs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_reminders" ADD CONSTRAINT "payment_reminders_whatsapp_message_id_fkey" FOREIGN KEY ("whatsapp_message_id") REFERENCES "whatsapp_messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_reminders" ADD CONSTRAINT "payment_reminders_sent_by_id_fkey" FOREIGN KEY ("sent_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ── Hand-written additions (not generated by Prisma) ───────────────────────────────────────────

-- The retry job looks for messages whose next automatic attempt is due.
CREATE INDEX "whatsapp_messages_next_attempt_idx" ON "whatsapp_messages" ("next_attempt_at")
  WHERE "next_attempt_at" IS NOT NULL;

-- Row-level security for the new tenant tables (same policy as every other tenant table).
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['email_events', 'payment_reminders']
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

-- Delivery events and sent reminders are history: never edited or deleted by the application.
REVOKE UPDATE, DELETE ON TABLE "email_events" FROM crm_app;
REVOKE UPDATE, DELETE ON TABLE "payment_reminders" FROM crm_app;

-- WhatsApp access now follows conversation assignment (own / team / org). The permission rows are
-- also written by the API at start-up; they are inserted here so the role grants below can refer
-- to them.
INSERT INTO "permissions" ("key", "module", "description", "scopes") VALUES
  ('whatsapp.read', 'whatsapp', 'View WhatsApp conversations (own: assigned to me; team: my team)', '{own,team,org}'),
  ('whatsapp.send', 'whatsapp', 'Send WhatsApp messages to leads and customers in scope', '{own,team,org}'),
  ('whatsapp.assign', 'whatsapp', 'Assign WhatsApp conversations and link them to leads and customers', '{own,team,org}')
ON CONFLICT ("key") DO UPDATE SET "description" = EXCLUDED."description", "scopes" = EXCLUDED."scopes";

-- Default roles that have not been changed get the new scopes: executives see the conversations
-- assigned to them, managers those of their team; Accounts may send WhatsApp payment reminders.
UPDATE "role_permissions" rp SET "scope" = 'own'
FROM "roles" r
WHERE rp."role_id" = r."id" AND r."is_system" AND r."key" = 'sales_executive'
  AND rp."permission_key" IN ('whatsapp.read', 'whatsapp.send');

UPDATE "role_permissions" rp SET "scope" = 'team'
FROM "roles" r
WHERE rp."role_id" = r."id" AND r."is_system" AND r."key" = 'sales_manager'
  AND rp."permission_key" IN ('whatsapp.read', 'whatsapp.send');

INSERT INTO "role_permissions" ("organization_id", "role_id", "permission_key", "scope")
SELECT r."organization_id", r."id", g."permission_key", g."scope"::"PermissionScope"
FROM "roles" r
JOIN (VALUES
  ('sales_manager', 'whatsapp.assign', 'team'),
  ('accounts', 'whatsapp.read', 'own'),
  ('accounts', 'whatsapp.send', 'org'),
  ('admin', 'whatsapp.assign', 'org')
) AS g("role_key", "permission_key", "scope") ON g."role_key" = r."key"
WHERE r."is_system"
ON CONFLICT ("role_id", "permission_key") DO NOTHING;
