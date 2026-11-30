-- Customers: active/inactive status. Existing customers stay active.
ALTER TABLE "customers" ADD COLUMN     "is_active" BOOLEAN NOT NULL DEFAULT true;

-- New permission: export customer data (CSV). Granted to the built-in Administrator, Sales Manager
-- and Accounts roles of every organisation; executives do not get it.
INSERT INTO "permissions" ("key", "module", "description", "scopes") VALUES
  ('customer.export', 'customers', 'Export customer data (CSV)', '{org}')
ON CONFLICT ("key") DO UPDATE SET "description" = EXCLUDED."description", "scopes" = EXCLUDED."scopes";

INSERT INTO "role_permissions" ("organization_id", "role_id", "permission_key", "scope")
SELECT r."organization_id", r."id", 'customer.export', 'org'::"PermissionScope"
FROM "roles" r
WHERE r."is_system" AND r."key" IN ('admin', 'sales_manager', 'accounts')
ON CONFLICT ("role_id", "permission_key") DO NOTHING;
