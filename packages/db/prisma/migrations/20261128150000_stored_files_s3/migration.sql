-- AlterTable
ALTER TABLE "stored_files" ADD COLUMN     "storage_key" VARCHAR(300),
ALTER COLUMN "content" DROP NOT NULL;

-- ── Hand-written additions ──────────────────────────────────────────────────────────────────
-- A stored file lives either in this table or in S3, never neither or both.
ALTER TABLE "stored_files" ADD CONSTRAINT "stored_files_location_check"
  CHECK (("content" IS NULL) <> ("storage_key" IS NULL));
