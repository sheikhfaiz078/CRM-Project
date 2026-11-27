import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@crm/db';
import { setupOrganization } from '../../src/modules/core/organization-setup';
import type { TestContext } from './test-app';

/** Removes all business data (keeps migrations and the permission catalogue). */
export async function resetDatabase(db: PrismaClient): Promise<void> {
  const tables = await db.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'permissions')`;
  if (tables.length > 0) {
    const list = tables.map((table) => `"${table.tablename}"`).join(', ');
    await db.$executeRawUnsafe(`TRUNCATE TABLE ${list} CASCADE`);
  }
}

export interface TestUser {
  userId: string;
  email: string;
  sub: string;
  token: string;
  /** Headers for supertest: bearer token + organisation. */
  headers: Record<string, string>;
}

export interface TestOrg {
  organizationId: string;
  roleIds: Record<string, string>;
  admin: TestUser;
}

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

/** Creates an organisation with default roles and a signed-in administrator. */
export async function createOrg(ctx: TestContext, name = `Org ${unique()}`): Promise<TestOrg> {
  const email = `admin-${unique()}@example.test`;
  const result = await setupOrganization(ctx.db, {
    name,
    slug: `org-${unique()}`,
    admin: { email, name: 'Org Admin' },
  });
  const sub = randomUUID();
  await ctx.db.user.update({
    where: { id: result.adminUserId },
    data: { cognitoSub: sub, status: 'active' },
  });
  const token = await ctx.signAccessToken(sub);
  return {
    organizationId: result.organizationId,
    roleIds: result.roleIds,
    admin: {
      userId: result.adminUserId,
      email,
      sub,
      token,
      headers: { Authorization: `Bearer ${token}`, 'X-Organization-Id': result.organizationId },
    },
  };
}

/** Adds an active, signed-in member with the given system roles. */
export async function addMember(
  ctx: TestContext,
  org: TestOrg,
  roleKeys: string[],
  options: { managerUserId?: string; name?: string } = {},
): Promise<TestUser> {
  const email = `user-${unique()}@example.test`;
  const sub = randomUUID();
  const user = await ctx.db.user.create({
    data: { email, name: options.name ?? `User ${unique()}`, cognitoSub: sub, status: 'active' },
  });
  await ctx.db.membership.create({
    data: {
      organizationId: org.organizationId,
      userId: user.id,
      managerUserId: options.managerUserId,
      roles: {
        create: roleKeys.map((key) => ({ organizationId: org.organizationId, roleId: org.roleIds[key] })),
      },
    },
  });
  const token = await ctx.signAccessToken(sub);
  return {
    userId: user.id,
    email,
    sub,
    token,
    headers: { Authorization: `Bearer ${token}`, 'X-Organization-Id': org.organizationId },
  };
}

/** Company settings needed for GST documents (supplier in Maharashtra, state 27). */
export async function configureGst(ctx: TestContext, org: TestOrg, stateCode = '27'): Promise<void> {
  await ctx.db.companySettings.update({
    where: { organizationId: org.organizationId },
    data: {
      legalName: 'Test Traders Private Limited',
      gstin: `${stateCode}AAPFU0939F1ZV`,
      pan: 'AAPFU0939F',
      stateCode,
      addressLine1: '1 Test Street',
      city: 'Mumbai',
      pincode: '400001',
      bankName: 'Test Bank',
      bankAccountName: 'Test Traders Private Limited',
      bankAccountNumber: '000111222333',
      bankIfsc: 'TEST0000001',
    },
  });
}
