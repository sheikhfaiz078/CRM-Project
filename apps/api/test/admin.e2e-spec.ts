import { addMember, createOrg, resetDatabase, type TestOrg, type TestUser } from './support/fixtures';
import { createTestApp, type TestContext } from './support/test-app';

describe('Administration: users, roles, settings, audit, notifications', () => {
  let ctx: TestContext;
  let org: TestOrg;
  let other: TestOrg;
  let executive: TestUser;

  beforeAll(async () => {
    ctx = await createTestApp();
    await resetDatabase(ctx.db);
    org = await createOrg(ctx, 'Alpha Industries');
    other = await createOrg(ctx, 'Beta Traders');
    executive = await addMember(ctx, org, ['sales_executive']);
  });

  afterAll(() => ctx.close());

  describe('users', () => {
    it('lists members with roles and supports search and pagination', async () => {
      const response = await ctx
        .http()
        .get('/api/v1/users?pageSize=1&sort=email')
        .set(org.admin.headers)
        .expect(200);
      expect(response.body.meta).toEqual({ page: 1, pageSize: 1, total: 2, totalPages: 2 });
      expect(response.body.data[0]).toHaveProperty('roles');
      const search = await ctx
        .http()
        .get(`/api/v1/users?q=${org.admin.email.slice(0, 10)}`)
        .set(org.admin.headers)
        .expect(200);
      expect(search.body.data.map((u: { id: string }) => u.id)).toEqual([org.admin.userId]);
    });

    it('invites a user, records an audit entry and asks Cognito to send the invitation', async () => {
      const response = await ctx
        .http()
        .post('/api/v1/users')
        .set(org.admin.headers)
        .send({ email: 'New.Rep@Example.test', name: 'New Rep', roleIds: [org.roleIds.sales_executive] })
        .expect(201);
      expect(response.body).toMatchObject({
        email: 'new.rep@example.test',
        identityInvitation: 'sent',
        status: 'active',
      });
      expect(ctx.identityAdmin.invited).toContainEqual({ email: 'new.rep@example.test', name: 'New Rep' });

      const audit = await ctx
        .http()
        .get('/api/v1/audit-logs?action=user.invited')
        .set(org.admin.headers)
        .expect(200);
      expect(audit.body.data[0]).toMatchObject({
        entityId: response.body.id,
        user: { id: org.admin.userId },
      });

      await ctx
        .http()
        .post('/api/v1/users')
        .set(org.admin.headers)
        .send({ email: 'new.rep@example.test', name: 'Again', roleIds: [org.roleIds.sales_executive] })
        .expect(409);
    });

    it('rejects roles of another organisation', async () => {
      const response = await ctx
        .http()
        .post('/api/v1/users')
        .set(org.admin.headers)
        .send({ email: 'x@example.test', name: 'X', roleIds: [other.roleIds.admin] })
        .expect(422);
      expect(response.body.error).toBe('INVALID_ROLE');
    });

    it('forbids executives from managing users but lets them read', async () => {
      await ctx.http().get('/api/v1/users').set(executive.headers).expect(200);
      const response = await ctx
        .http()
        .post('/api/v1/users')
        .set(executive.headers)
        .send({ email: 'y@example.test', name: 'Y', roleIds: [org.roleIds.admin] })
        .expect(403);
      expect(response.body.message).toContain('user.manage');
    });

    it('protects the last administrator and prevents reporting loops', async () => {
      const demote = await ctx
        .http()
        .patch(`/api/v1/users/${org.admin.userId}`)
        .set(org.admin.headers)
        .send({ roleIds: [org.roleIds.sales_executive] })
        .expect(422);
      expect(demote.body.error).toBe('LAST_ADMINISTRATOR');

      await ctx
        .http()
        .patch(`/api/v1/users/${org.admin.userId}`)
        .set(org.admin.headers)
        .send({ status: 'disabled' })
        .expect(422);

      await ctx
        .http()
        .patch(`/api/v1/users/${executive.userId}`)
        .set(org.admin.headers)
        .send({ managerUserId: org.admin.userId })
        .expect(200);
      const loop = await ctx
        .http()
        .patch(`/api/v1/users/${org.admin.userId}`)
        .set(org.admin.headers)
        .send({ managerUserId: executive.userId })
        .expect(422);
      expect(loop.body.error).toBe('INVALID_MANAGER');
    });

    it('hides members of other organisations (404, not 403)', async () => {
      await ctx.http().get(`/api/v1/users/${other.admin.userId}`).set(org.admin.headers).expect(404);
    });

    it('requires X-Organization-Id to belong to the caller', async () => {
      const response = await ctx
        .http()
        .get('/api/v1/users')
        .set({ Authorization: `Bearer ${org.admin.token}`, 'X-Organization-Id': other.organizationId })
        .expect(403);
      expect(response.body.error).toBe('NOT_A_MEMBER');
    });
  });

  describe('roles and permissions', () => {
    it('lists the permission catalogue with scopes', async () => {
      const response = await ctx.http().get('/api/v1/permissions').set(org.admin.headers).expect(200);
      expect(response.body).toContainEqual(
        expect.objectContaining({ key: 'lead.read', scopes: ['own', 'team', 'org'] }),
      );
      expect(response.body).toContainEqual(
        expect.objectContaining({ key: 'invoice.issue', scopes: ['org'] }),
      );
    });

    it('creates, updates and deletes a custom role with validated scopes', async () => {
      const created = await ctx
        .http()
        .post('/api/v1/roles')
        .set(org.admin.headers)
        .send({ name: 'Telecaller', permissions: [{ permission: 'lead.read', scope: 'own' }] })
        .expect(201);
      expect(created.body).toMatchObject({ key: 'telecaller', isSystem: false });

      const badScope = await ctx
        .http()
        .patch(`/api/v1/roles/${created.body.id}`)
        .set(org.admin.headers)
        .send({ permissions: [{ permission: 'invoice.issue', scope: 'own' }] })
        .expect(422);
      expect(badScope.body.error).toBe('INVALID_SCOPE');

      const unknown = await ctx
        .http()
        .post('/api/v1/roles')
        .set(org.admin.headers)
        .send({ name: 'Bad', permissions: [{ permission: 'everything.delete' }] })
        .expect(400);
      expect(unknown.body.error).toBe('VALIDATION_FAILED');

      await ctx.http().delete(`/api/v1/roles/${created.body.id}`).set(org.admin.headers).expect(204);
    });

    it('locks the administrator role and default roles', async () => {
      await ctx
        .http()
        .patch(`/api/v1/roles/${org.roleIds.admin}`)
        .set(org.admin.headers)
        .send({ name: 'Boss' })
        .expect(422);
      await ctx.http().delete(`/api/v1/roles/${org.roleIds.accounts}`).set(org.admin.headers).expect(422);
    });

    it('applies role changes to members immediately', async () => {
      await ctx.http().get('/api/v1/roles').set(executive.headers).expect(403);
      await ctx
        .http()
        .patch(`/api/v1/roles/${org.roleIds.sales_executive}`)
        .set(org.admin.headers)
        .send({
          permissions: [
            { permission: 'role.read', scope: 'org' },
            { permission: 'lead.read', scope: 'own' },
          ],
        })
        .expect(200);
      await ctx.http().get('/api/v1/roles').set(executive.headers).expect(200);
    });
  });

  describe('company settings and organisation', () => {
    it('derives state code and PAN from a valid GSTIN', async () => {
      const response = await ctx
        .http()
        .patch('/api/v1/settings/company')
        .set(org.admin.headers)
        .send({ legalName: 'Alpha Industries Pvt Ltd', gstin: '27aapfu0939f1zv', bankIfsc: 'hdfc0001234' })
        .expect(200);
      expect(response.body).toMatchObject({
        gstin: '27AAPFU0939F1ZV',
        stateCode: '27',
        pan: 'AAPFU0939F',
        bankIfsc: 'HDFC0001234',
      });
    });

    it('rejects invalid GSTINs and mismatching state codes', async () => {
      const invalid = await ctx
        .http()
        .patch('/api/v1/settings/company')
        .set(org.admin.headers)
        .send({ gstin: '27AAPFU0939F1ZA' })
        .expect(400);
      expect(invalid.body.details[0].path).toBe('gstin');
      const mismatch = await ctx
        .http()
        .patch('/api/v1/settings/company')
        .set(org.admin.headers)
        .send({ gstin: '27AAPFU0939F1ZV', stateCode: '29' })
        .expect(422);
      expect(mismatch.body.error).toBe('GSTIN_STATE_MISMATCH');
    });

    it('lets members read the organisation but only permitted users change settings', async () => {
      const organization = await ctx.http().get('/api/v1/organization').set(executive.headers).expect(200);
      expect(organization.body).toMatchObject({ name: 'Alpha Industries', timezone: 'Asia/Kolkata' });
      await ctx
        .http()
        .patch('/api/v1/settings/company')
        .set(executive.headers)
        .send({ legalName: 'Hack' })
        .expect(403);
      await ctx
        .http()
        .patch('/api/v1/organization')
        .set(org.admin.headers)
        .send({ timezone: 'Mars/Base' })
        .expect(400);
      const renamed = await ctx
        .http()
        .patch('/api/v1/organization')
        .set(org.admin.headers)
        .send({ name: 'Alpha Industries Ltd' })
        .expect(200);
      expect(renamed.body.name).toBe('Alpha Industries Ltd');
    });

    it('never shows another organisation its settings', async () => {
      const response = await ctx.http().get('/api/v1/settings/company').set(other.admin.headers).expect(200);
      expect(response.body.organizationId).toBe(other.organizationId);
      expect(response.body.gstin).toBeNull();
    });
  });

  describe('notifications', () => {
    it('shows only my notifications and marks them read', async () => {
      await ctx.db.notification.createMany({
        data: [
          {
            organizationId: org.organizationId,
            userId: executive.userId,
            type: 'test',
            title: 'For the executive',
          },
          {
            organizationId: org.organizationId,
            userId: org.admin.userId,
            type: 'test',
            title: 'For the admin',
          },
        ],
      });
      const mine = await ctx.http().get('/api/v1/notifications').set(executive.headers).expect(200);
      expect(mine.body.data.map((n: { title: string }) => n.title)).toEqual(['For the executive']);
      const count = await ctx
        .http()
        .get('/api/v1/notifications/unread-count')
        .set(executive.headers)
        .expect(200);
      expect(count.body.count).toBe(1);

      const adminNotification = await ctx.db.notification.findFirstOrThrow({
        where: { userId: org.admin.userId },
      });
      await ctx
        .http()
        .post(`/api/v1/notifications/${adminNotification.id}/read`)
        .set(executive.headers)
        .expect(404);

      await ctx.http().post('/api/v1/notifications/read-all').set(executive.headers).expect(204);
      const after = await ctx
        .http()
        .get('/api/v1/notifications/unread-count')
        .set(executive.headers)
        .expect(200);
      expect(after.body.count).toBe(0);
    });
  });

  describe('audit log', () => {
    it('records before/after values for settings changes and hides other organisations', async () => {
      const response = await ctx
        .http()
        .get('/api/v1/audit-logs?entityType=company_settings')
        .set(org.admin.headers)
        .expect(200);
      expect(response.body.data.length).toBeGreaterThan(0);
      expect(response.body.data[0].after.legalName).toBeDefined();
      const otherOrg = await ctx
        .http()
        .get('/api/v1/audit-logs?entityType=company_settings')
        .set(other.admin.headers)
        .expect(200);
      expect(otherOrg.body.data).toHaveLength(0);
      await ctx.http().get('/api/v1/audit-logs').set(executive.headers).expect(403);
    });
  });
});
