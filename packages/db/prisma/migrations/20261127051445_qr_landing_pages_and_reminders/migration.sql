-- AlterTable
ALTER TABLE "follow_ups" ADD COLUMN     "reminder_sent_at" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "qr_campaigns" ADD COLUMN     "ask_city" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "ask_company" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "ask_email" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "ask_quantity" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "brand_color" VARCHAR(7),
ADD COLUMN     "landing_description" VARCHAR(2000),
ADD COLUMN     "landing_title" VARCHAR(150),
ADD COLUMN     "require_email" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "thank_you_message" VARCHAR(500);

-- CreateIndex
CREATE INDEX "follow_ups_status_reminder_sent_at_due_at_idx" ON "follow_ups"("status", "reminder_sent_at", "due_at");
