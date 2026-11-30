-- AlterTable
ALTER TABLE "memberships" ADD COLUMN     "department" VARCHAR(100),
ADD COLUMN     "designation" VARCHAR(100),
ADD COLUMN     "employee_id" VARCHAR(40),
ADD COLUMN     "joining_date" DATE,
ADD COLUMN     "territory" VARCHAR(200);

-- An employee ID identifies one person within an organisation (stored upper-case by the API;
-- several members may have none).
CREATE UNIQUE INDEX "memberships_organization_id_employee_id_key" ON "memberships"("organization_id", "employee_id");

-- Company Admin: runs the company (users, settings, all business data) but cannot change roles and
-- permissions, which stay with the Administrator ("Super Admin"). Added to existing organisations.
INSERT INTO "roles" ("id", "organization_id", "key", "name", "description", "is_system", "updated_at")
SELECT gen_random_uuid(), o."id", 'company_admin', 'Company Admin',
       'Runs the company: users, settings and all business data; cannot change roles and permissions',
       true, CURRENT_TIMESTAMP
FROM "organizations" o
ON CONFLICT ("organization_id", "key") DO NOTHING;

INSERT INTO "role_permissions" ("organization_id", "role_id", "permission_key", "scope")
SELECT r."organization_id", r."id", p."key", 'org'
FROM "roles" r CROSS JOIN "permissions" p
WHERE r."key" = 'company_admin' AND r."is_system"
  AND p."key" NOT IN ('role.manage', 'lead.receive')
ON CONFLICT ("role_id", "permission_key") DO NOTHING;
