import { RequestMethod } from '@nestjs/common';
import { MetadataScanner, ModulesContainer, Reflector } from '@nestjs/core';
import { ACCESS_POLICY } from '../src/modules/access/access.decorators';
import { createTestApp, type TestContext } from './support/test-app';

describe('Security guarantees across the whole API', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(() => ctx.close());

  it('declares an access policy on every route (deny by default)', () => {
    const scanner = new MetadataScanner();
    const reflector = new Reflector();
    const missing: string[] = [];
    let routes = 0;
    const controllers = [...ctx.app.get(ModulesContainer).values()].flatMap((module) => [
      ...module.controllers.values(),
    ]);
    for (const wrapper of controllers) {
      const instance = wrapper.instance as Record<string, unknown> | undefined;
      if (!instance || !wrapper.metatype) continue;
      for (const method of scanner.getAllMethodNames(Object.getPrototypeOf(instance))) {
        const handler = instance[method] as (...args: unknown[]) => unknown;
        if (Reflect.getMetadata('method', handler) === undefined) continue;
        routes++;
        if (!reflector.getAllAndOverride(ACCESS_POLICY, [handler, wrapper.metatype])) {
          missing.push(
            `${wrapper.name}.${method} (${RequestMethod[Reflect.getMetadata('method', handler)]})`,
          );
        }
      }
    }
    expect(routes).toBeGreaterThan(100);
    expect(missing).toEqual([]);
  });

  it('enables row-level security with a tenant policy on every table that has organization_id', async () => {
    const tables = await ctx.db.$queryRaw<{ table_name: string; rls: boolean; policies: bigint }[]>`
      SELECT c.table_name, t.rowsecurity AS rls,
             (SELECT COUNT(*) FROM pg_policies p WHERE p.tablename = c.table_name AND p.roles @> ARRAY['crm_app']::name[]) AS policies
      FROM information_schema.columns c
      JOIN pg_tables t ON t.tablename = c.table_name AND t.schemaname = 'public'
      WHERE c.table_schema = 'public' AND c.column_name = 'organization_id'`;
    expect(tables.length).toBeGreaterThanOrEqual(36);
    expect(tables.filter((t) => !t.rls || Number(t.policies) === 0).map((t) => t.table_name)).toEqual([]);
  });

  it('runs tenant queries as a role that cannot bypass row-level security', async () => {
    const [role] = await ctx.db.$queryRaw<{ rolsuper: boolean; rolbypassrls: boolean }[]>`
      SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'crm_app'`;
    expect(role).toEqual({ rolsuper: false, rolbypassrls: false });
  });

  it('documents every module in the OpenAPI specification', async () => {
    const response = await ctx.http().get('/api/docs-json').expect(200);
    const paths = Object.keys(response.body.paths);
    for (const prefix of [
      '/api/v1/auth',
      '/api/v1/users',
      '/api/v1/roles',
      '/api/v1/permissions',
      '/api/v1/dashboard',
      '/api/v1/leads',
      '/api/v1/lead-assignments',
      '/api/v1/lead-transfers',
      '/api/v1/follow-ups',
      '/api/v1/qr-campaigns',
      '/api/v1/qr-submissions',
      '/api/v1/public/qr',
      '/api/v1/customers',
      '/api/v1/products',
      '/api/v1/quotations',
      '/api/v1/proforma-invoices',
      '/api/v1/tax-invoices',
      '/api/v1/payments',
      '/api/v1/whatsapp',
      '/api/v1/emails',
      '/api/v1/notifications',
      '/api/v1/reports',
      '/api/v1/settings/company',
      '/api/v1/audit-logs',
      '/api/v1/consents',
    ]) {
      expect(paths.some((path) => path.startsWith(prefix))).toBe(true);
    }
    const createLead = response.body.paths['/api/v1/leads'].post;
    expect(JSON.stringify(createLead.requestBody)).toContain('contactName');
  });

  it('never leaks internal details in error responses', async () => {
    const response = await ctx
      .http()
      .get('/api/v1/leads/not-a-uuid')
      .set('Authorization', 'Bearer x.y.z')
      .expect(401);
    expect(Object.keys(response.body).sort()).toEqual(['error', 'message', 'requestId', 'statusCode']);
  });
});
