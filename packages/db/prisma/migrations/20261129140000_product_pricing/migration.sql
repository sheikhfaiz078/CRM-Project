-- Product pricing: minimum/maximum selling prices and pricing rules (special prices, discounts,
-- quantity bands and promotions). Existing products keep their list price; no rule exists yet.
-- AlterTable
ALTER TABLE "products" ADD COLUMN     "max_selling_price" DECIMAL(14,2),
ADD COLUMN     "min_selling_price" DECIMAL(14,2);

-- CreateTable
CREATE TABLE "product_price_rules" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "product_id" UUID,
    "category_id" UUID,
    "customer_id" UUID,
    "customer_type" "CustomerType",
    "min_quantity" DECIMAL(12,3) NOT NULL DEFAULT 1,
    "max_quantity" DECIMAL(12,3),
    "price" DECIMAL(14,2),
    "discount_percent" DECIMAL(5,2),
    "is_promotion" BOOLEAN NOT NULL DEFAULT false,
    "starts_on" DATE,
    "ends_on" DATE,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "product_price_rules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "product_price_rules_organization_id_product_id_idx" ON "product_price_rules"("organization_id", "product_id");

-- CreateIndex
CREATE INDEX "product_price_rules_organization_id_category_id_idx" ON "product_price_rules"("organization_id", "category_id");

-- CreateIndex
CREATE INDEX "product_price_rules_organization_id_customer_id_idx" ON "product_price_rules"("organization_id", "customer_id");

-- AddForeignKey
ALTER TABLE "product_price_rules" ADD CONSTRAINT "product_price_rules_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_price_rules" ADD CONSTRAINT "product_price_rules_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_price_rules" ADD CONSTRAINT "product_price_rules_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "product_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_price_rules" ADD CONSTRAINT "product_price_rules_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_price_rules" ADD CONSTRAINT "product_price_rules_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A rule is either a fixed unit price or a percentage discount; quantities and dates make sense;
-- no negative prices; a product rule is not also a category rule, a customer rule not also a type rule.
ALTER TABLE "product_price_rules"
  ADD CONSTRAINT "product_price_rules_price_or_discount"
    CHECK ((("price" IS NULL) <> ("discount_percent" IS NULL))),
  ADD CONSTRAINT "product_price_rules_values"
    CHECK (("price" IS NULL OR "price" >= 0) AND ("discount_percent" IS NULL OR ("discount_percent" > 0 AND "discount_percent" <= 100))),
  ADD CONSTRAINT "product_price_rules_quantity"
    CHECK ("min_quantity" > 0 AND ("max_quantity" IS NULL OR "max_quantity" >= "min_quantity")),
  ADD CONSTRAINT "product_price_rules_dates"
    CHECK ("starts_on" IS NULL OR "ends_on" IS NULL OR "ends_on" >= "starts_on"),
  ADD CONSTRAINT "product_price_rules_scope"
    CHECK (NOT ("product_id" IS NOT NULL AND "category_id" IS NOT NULL) AND NOT ("customer_id" IS NOT NULL AND "customer_type" IS NOT NULL));

ALTER TABLE "products"
  ADD CONSTRAINT "products_price_limits"
    CHECK (("min_selling_price" IS NULL OR "min_selling_price" >= 0)
       AND ("max_selling_price" IS NULL OR "min_selling_price" IS NULL OR "max_selling_price" >= "min_selling_price"));

-- Row-level security (same policy as every other tenant table).
ALTER TABLE "product_price_rules" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "product_price_rules" FOR ALL TO crm_app
  USING (organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

-- New permissions: manage pricing rules and price limits; approve prices below the minimum (or
-- above the maximum). Administrators get every permission automatically; managers both.
INSERT INTO "permissions" ("key", "module", "description", "scopes") VALUES
  ('pricing.manage', 'products', 'Manage pricing rules and minimum/maximum selling prices', '{org}'),
  ('quotation.discount_approve', 'quotations', 'Approve prices below the minimum or above the maximum selling price', '{org}')
ON CONFLICT ("key") DO UPDATE SET "description" = EXCLUDED."description", "scopes" = EXCLUDED."scopes";

INSERT INTO "role_permissions" ("organization_id", "role_id", "permission_key", "scope")
SELECT r."organization_id", r."id", g."permission_key", 'org'::"PermissionScope"
FROM "roles" r
JOIN (VALUES
  ('admin', 'pricing.manage'),
  ('admin', 'quotation.discount_approve'),
  ('sales_manager', 'pricing.manage'),
  ('sales_manager', 'quotation.discount_approve')
) AS g("role_key", "permission_key") ON g."role_key" = r."key"
WHERE r."is_system"
ON CONFLICT ("role_id", "permission_key") DO NOTHING;
