-- Lead transfers: optional remarks next to the mandatory reason. Existing rows keep NULL.
-- AlterTable
ALTER TABLE "lead_transfers" ADD COLUMN     "remarks" VARCHAR(1000);
