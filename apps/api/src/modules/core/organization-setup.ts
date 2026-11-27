import type { PrismaClient } from '@crm/db';
import { DEFAULT_ROLES } from '../access/default-roles';
import { allowedScopes, PERMISSION_CATALOG } from '../access/permission-catalog';

/** Writes the code-defined permission catalogue into the `permissions` table (idempotent). */
export async function syncPermissionCatalog(client: PrismaClient): Promise<void> {
  await client.$transaction([
    ...PERMISSION_CATALOG.map((permission) =>
      client.permission.upsert({
        where: { key: permission.key },
        create: {
          key: permission.key,
          module: permission.module,
          description: permission.description,
          scopes: allowedScopes(permission.key),
        },
        update: {
          module: permission.module,
          description: permission.description,
          scopes: allowedScopes(permission.key),
        },
      }),
    ),
    client.permission.deleteMany({ where: { key: { notIn: PERMISSION_CATALOG.map((p) => p.key) } } }),
    // The Administrator role always holds every permission (except the lead round-robin pool),
    // including permissions added in later releases.
    client.$executeRaw`
      INSERT INTO role_permissions (organization_id, role_id, permission_key, scope)
      SELECT r.organization_id, r.id, p.key, 'org'
      FROM roles r CROSS JOIN permissions p
      WHERE r.key = 'admin' AND r.is_system AND p.key <> 'lead.receive'
      ON CONFLICT (role_id, permission_key) DO NOTHING`,
  ]);
}

export interface OrganizationSetupInput {
  name: string;
  slug: string;
  timezone?: string;
  admin: { email: string; name: string };
}

export interface OrganizationSetupResult {
  organizationId: string;
  adminUserId: string;
  roleIds: Record<string, string>;
}

/**
 * Creates an organisation with its default roles, company settings and first administrator.
 * Used by the `create-organization` command and by tests. Runs as the database owner because the
 * organisation does not exist yet; everything happens in one transaction.
 */
export async function setupOrganization(
  client: PrismaClient,
  input: OrganizationSetupInput,
): Promise<OrganizationSetupResult> {
  await syncPermissionCatalog(client);
  return client.$transaction(async (tx) => {
    const organization = await tx.organization.create({
      data: { name: input.name, slug: input.slug, timezone: input.timezone ?? 'Asia/Kolkata' },
    });
    await tx.companySettings.create({ data: { organizationId: organization.id, legalName: input.name } });

    const roleIds: Record<string, string> = {};
    for (const role of DEFAULT_ROLES) {
      const created = await tx.role.create({
        data: {
          organizationId: organization.id,
          key: role.key,
          name: role.name,
          description: role.description,
          isSystem: true,
          permissions: {
            create: Object.entries(role.grants).map(([permissionKey, scope]) => ({
              organizationId: organization.id,
              permissionKey,
              scope,
            })),
          },
        },
      });
      roleIds[role.key] = created.id;
    }

    const email = input.admin.email.trim().toLowerCase();
    const admin = await tx.user.upsert({
      where: { email },
      create: { email, name: input.admin.name },
      update: {},
    });
    await tx.membership.create({
      data: {
        organizationId: organization.id,
        userId: admin.id,
        roles: { create: [{ organizationId: organization.id, roleId: roleIds.admin }] },
      },
    });
    await tx.auditLog.create({
      data: {
        organizationId: organization.id,
        action: 'organization.created',
        entityType: 'organization',
        entityId: organization.id,
        after: { name: organization.name, slug: organization.slug, adminEmail: email },
      },
    });
    return { organizationId: organization.id, adminUserId: admin.id, roleIds };
  });
}
