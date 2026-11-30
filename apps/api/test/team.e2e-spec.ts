import {
  addMember,
  configureGst,
  createOrg,
  resetDatabase,
  type TestOrg,
  type TestUser,
} from './support/fixtures';
import { createTestApp, type TestContext } from './support/test-app';

/**
 * User management, sales executives and roles: staff profiles, invitations that fit the user
 * pool, password resets through Cognito, privacy of personal details, no privilege escalation,
 * executive performance limited by scope, and the permissions history.
 */
describe('Users, executives and roles', () => {
  let ctx: TestContext;
  let org: TestOrg;
  let other: TestOrg;
  let manager: TestUser;
  let exec: TestUser;
  let peer: TestUser;
  let companyAdmin: TestUser;

  const http = () => ctx.http();

  beforeAll(async () => {
    ctx = await createTestApp();
    await resetDatabase(ctx.db);
    org = await createOrg(ctx);
    other = await createOrg(ctx);
    await configureGst(ctx, org);
    manager = await addMember(ctx, org, ['sales_manager'], { name: 'Meera Manager' });
    exec = await addMember(ctx, org, ['sales_executive'], {
      managerUserId: manager.userId,
      name: 'Arun Exec',
    });
    peer = await addMember(ctx, org, ['sales_executive'], { name: 'Pooja Peer' });
    companyAdmin = await addMember(ctx, org, ['company_admin'], { name: 'Chitra Company' });
    for (const [user, mobile] of [
      [exec, '+919800000001'],
      [peer, '+919800000002'],
    ] as const) {
      await ctx.db.user.update({ where: { id: user.userId }, data: { mobile } });
    }
  });

  afterAll(() => ctx.close());

  it('invites with a staff profile and passes the mobile number to the sign-in service', async () => {
    const invited = await http()
      .post('/api/v1/users')
      .set(org.admin.headers)
      .send({
        email: 'neha.sales@example.test',
        name: 'Neha Sales',
        mobile: '98123 45678',
        roleIds: [org.roleIds.sales_executive],
        managerUserId: manager.userId,
        employeeId: 'avn-014',
        designation: 'Sales Executive',
        department: 'Sales',
        territory: 'Pune, Nashik',
        joiningDate: '2026-11-01',
      })
      .expect(201);
    expect(invited.body).toMatchObject({
      employeeId: 'AVN-014',
      territory: 'Pune, Nashik',
      joiningDate: '2026-11-01',
      accountStatus: 'invited',
      identityInvitation: 'sent',
    });
    expect(ctx.identityAdmin.phones.get('neha.sales@example.test')).toBe('+919812345678');

    const clash = await http()
      .post('/api/v1/users')
      .set(org.admin.headers)
      .send({
        email: 'other@example.test',
        name: 'Other',
        roleIds: [org.roleIds.accounts],
        employeeId: 'AVN-014',
      })
      .expect(409);
    expect(clash.body.error).toBe('EMPLOYEE_ID_TAKEN');

    const resent = await http()
      .post(`/api/v1/users/${invited.body.id}/resend-invitation`)
      .set(org.admin.headers)
      .expect(200);
    expect(resent.body.identityInvitation).toBe('sent');
    expect(ctx.identityAdmin.resent).toContain('neha.sales@example.test');
    const notYet = await http()
      .post(`/api/v1/users/${invited.body.id}/reset-password`)
      .set(org.admin.headers)
      .expect(422);
    expect(notYet.body.error).toBe('NOT_SIGNED_IN_YET');
  });

  it('resets passwords only through Cognito, for people who have signed in', async () => {
    const reset = await http()
      .post(`/api/v1/users/${exec.userId}/reset-password`)
      .set(org.admin.headers)
      .expect(200);
    expect(reset.body.passwordReset).toBe('sent');
    expect(ctx.identityAdmin.resets).toContain(exec.sub);
    const signedIn = await http()
      .post(`/api/v1/users/${exec.userId}/resend-invitation`)
      .set(org.admin.headers)
      .expect(422);
    expect(signedIn.body.error).toBe('ALREADY_SIGNED_IN');
    await http().post(`/api/v1/users/${exec.userId}/reset-password`).set(exec.headers).expect(403);
    const audit = await ctx.db.auditLog.findFirst({
      where: { action: 'user.password_reset_requested', entityId: exec.userId },
    });
    expect(audit?.userId).toBe(org.admin.userId);
  });

  it('keeps mobile numbers and employee details private to managers and the person', async () => {
    await http()
      .patch(`/api/v1/users/${exec.userId}`)
      .set(org.admin.headers)
      .send({ employeeId: 'AVN-001', territory: 'Mumbai West', designation: 'Senior Executive' })
      .expect(200);

    const asPeer = await http().get('/api/v1/users').set(peer.headers).expect(200);
    const seenByPeer = asPeer.body.data.find((m: { id: string }) => m.id === exec.userId);
    expect(seenByPeer).toMatchObject({
      name: 'Arun Exec',
      mobile: null,
      employeeId: null,
      designation: 'Senior Executive',
    });
    const self = asPeer.body.data.find((m: { id: string }) => m.id === peer.userId);
    expect(self.mobile).toBe('+919800000002');

    const asManager = await http().get(`/api/v1/users/${exec.userId}`).set(manager.headers).expect(200);
    expect(asManager.body).toMatchObject({ mobile: '+919800000001', employeeId: 'AVN-001' });

    const search = await http()
      .get('/api/v1/users')
      .query({ q: 'avn-001' })
      .set(org.admin.headers)
      .expect(200);
    expect(search.body.data.map((m: { id: string }) => m.id)).toEqual([exec.userId]);
  });

  it('lets a company admin run the team but never hand out or touch the Administrator role', async () => {
    await http()
      .post('/api/v1/users')
      .set(companyAdmin.headers)
      .send({ email: 'raj.accounts@example.test', name: 'Raj Accounts', roleIds: [org.roleIds.accounts] })
      .expect(201);
    const promote = await http()
      .patch(`/api/v1/users/${peer.userId}`)
      .set(companyAdmin.headers)
      .send({ roleIds: [org.roleIds.admin] })
      .expect(403);
    expect(promote.body.error).toBe('ADMIN_ROLE_RESTRICTED');
    const touchAdmin = await http()
      .patch(`/api/v1/users/${org.admin.userId}`)
      .set(companyAdmin.headers)
      .send({ status: 'disabled' })
      .expect(403);
    expect(touchAdmin.body.error).toBe('ADMIN_ROLE_RESTRICTED');
    await http()
      .patch(`/api/v1/roles/${org.roleIds.sales_executive}`)
      .set(companyAdmin.headers)
      .send({ name: 'Renamed' })
      .expect(403);

    // A user manager without other rights cannot give a role carrying more than they hold.
    const role = await http()
      .post('/api/v1/roles')
      .set(org.admin.headers)
      .send({
        name: 'User desk',
        permissions: [
          { permission: 'user.read', scope: 'org' },
          { permission: 'user.manage', scope: 'org' },
        ],
      })
      .expect(201);
    org.roleIds[role.body.key] = role.body.id;
    const desk = await addMember(ctx, org, [role.body.key]);
    const escalate = await http()
      .patch(`/api/v1/users/${peer.userId}`)
      .set(desk.headers)
      .send({ roleIds: [org.roleIds.sales_manager] })
      .expect(403);
    expect(escalate.body.error).toBe('ROLE_EXCEEDS_YOUR_PERMISSIONS');
  });

  it('changes name and mobile only for people who belong to this organisation alone', async () => {
    const renamed = await http()
      .patch(`/api/v1/users/${peer.userId}`)
      .set(org.admin.headers)
      .send({ name: 'Pooja Patil', mobile: '9800000022' })
      .expect(200);
    expect(renamed.body).toMatchObject({ name: 'Pooja Patil', mobile: '+919800000022' });

    // The same person joins another organisation: their name is now theirs to change.
    await ctx.db.membership.create({
      data: { organizationId: other.organizationId, userId: peer.userId },
    });
    const shared = await http()
      .patch(`/api/v1/users/${peer.userId}`)
      .set(org.admin.headers)
      .send({ name: 'Someone Else' })
      .expect(422);
    expect(shared.body.error).toBe('SHARED_PERSON');
  });

  it('shows executive performance for the period, limited to what each viewer may see', async () => {
    const customer = await http()
      .post('/api/v1/customers')
      .set(org.admin.headers)
      .send({ name: 'Perf Gym', stateCode: '27' })
      .expect(201);
    const product = await http()
      .post('/api/v1/products')
      .set(org.admin.headers)
      .send({ sku: 'EX-1', name: 'Rower', sellingPrice: '20000', gstRate: '18', hsnCode: '95069110' })
      .expect(201);
    await http()
      .post('/api/v1/leads')
      .set(org.admin.headers)
      .send({ contactName: 'Perf Lead', mobile: '9876511111', assignedToId: exec.userId })
      .expect(201);
    const quotation = await http()
      .post('/api/v1/quotations')
      .set(exec.headers)
      .send({ customerId: customer.body.id, items: [{ productId: product.body.id, quantity: '1' }] })
      .expect(201);
    await http().post(`/api/v1/quotations/${quotation.body.id}/send`).set(exec.headers).expect(200);
    await http().post(`/api/v1/quotations/${quotation.body.id}/accept`).set(exec.headers).expect(200);
    const invoice = await http()
      .post(`/api/v1/quotations/${quotation.body.id}/convert-to-invoice`)
      .set(org.admin.headers)
      .expect(201);
    await http()
      .post(`/api/v1/tax-invoices/${invoice.body.id}/issue`)
      .set(org.admin.headers)
      .send({})
      .expect(200);

    const all = await http().get('/api/v1/executives').set(org.admin.headers).expect(200);
    const row = all.body.data.find((r: { id: string }) => r.id === exec.userId);
    expect(row).toMatchObject({
      employeeId: 'AVN-001',
      managerName: 'Meera Manager',
      leadsAssigned: 1,
      newLeads: 1,
      openLeads: 1,
      quotationsSent: 1,
      quotationValue: '23600.00',
      totalSales: '23600.00',
      conversionPercent: 0,
    });
    expect(all.body.data.map((r: { id: string }) => r.id)).toEqual(
      expect.arrayContaining([exec.userId, peer.userId, manager.userId]),
    );

    const own = await http().get('/api/v1/executives').set(exec.headers).expect(200);
    expect(own.body.data.map((r: { id: string }) => r.id)).toEqual([exec.userId]);
    const team = await http().get('/api/v1/executives').set(manager.headers).expect(200);
    const teamIds = team.body.data.map((r: { id: string }) => r.id);
    expect(teamIds).toEqual(expect.arrayContaining([exec.userId, manager.userId]));
    expect(teamIds).not.toContain(peer.userId);

    const lastYear = await http()
      .get('/api/v1/executives')
      .query({ from: '2025-01-01', to: '2025-01-31', userId: exec.userId })
      .set(org.admin.headers)
      .expect(200);
    expect(lastYear.body.data[0]).toMatchObject({ leadsAssigned: 0, quotationsSent: 0, totalSales: '0.00' });
  });

  it('records who changed which permissions and roles', async () => {
    await http()
      .patch(`/api/v1/roles/${org.roleIds.accounts}`)
      .set(org.admin.headers)
      .send({
        permissions: [
          { permission: 'invoice.read', scope: 'org' },
          { permission: 'report.read', scope: 'org' },
        ],
      })
      .expect(200);
    const history = await http().get('/api/v1/roles/history').set(org.admin.headers).expect(200);
    const roleChange = history.body.data.find(
      (e: { action: string; role: { id: string } | null }) =>
        e.action === 'role.updated' && e.role?.id === org.roleIds.accounts,
    );
    expect(roleChange.by.id).toBe(org.admin.userId);
    expect(roleChange.removed).toEqual(expect.arrayContaining(['payment.record (org)']));
    const memberChange = history.body.data.find(
      (e: { action: string; member: { id: string } | null }) =>
        e.action === 'member.invited' && e.member !== null,
    );
    expect(memberChange.added.length).toBeGreaterThan(0);

    await http().get('/api/v1/roles/history').set(exec.headers).expect(403);
    const theirs = await http().get('/api/v1/roles/history').set(other.admin.headers).expect(200);
    expect(
      theirs.body.data.some((e: { role: { id: string } | null }) => e.role?.id === org.roleIds.accounts),
    ).toBe(false);
  });
});
