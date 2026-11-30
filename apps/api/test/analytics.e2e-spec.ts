import {
  addMember,
  configureGst,
  createOrg,
  resetDatabase,
  type TestOrg,
  type TestUser,
} from './support/fixtures';
import { createTestApp, type TestContext } from './support/test-app';

describe('Dashboard and reports (reconciled against known data)', () => {
  let ctx: TestContext;
  let org: TestOrg;
  let other: TestOrg;
  let execA: TestUser;
  let execB: TestUser;
  let accounts: TestUser;
  const today = () => new Date().toISOString().slice(0, 10);

  beforeAll(async () => {
    ctx = await createTestApp();
    await resetDatabase(ctx.db);
    org = await createOrg(ctx);
    other = await createOrg(ctx);
    await configureGst(ctx, org);
    execA = await addMember(ctx, org, ['sales_executive']);
    execB = await addMember(ctx, org, ['sales_executive']);
    accounts = await addMember(ctx, org, ['accounts']);

    // execA: 3 leads (1 won), execB: 1 lead; 1 unassigned lead
    for (const [user, name] of [
      [execA, 'A1'],
      [execA, 'A2'],
      [execA, 'A3'],
      [execB, 'B1'],
    ] as const) {
      await ctx
        .http()
        .post('/api/v1/leads')
        .set(user.headers)
        .send({
          contactName: name,
          mobile: `98000${String(Math.random()).slice(2, 7)}`,
          estimatedValue: '1000',
        })
        .expect(201);
    }
    await ctx
      .http()
      .post('/api/v1/leads')
      .set(org.admin.headers)
      .send({ contactName: 'Unassigned', email: 'u@example.test' })
      .expect(201);
    const a1 = await ctx.db.lead.findFirstOrThrow({ where: { contactName: 'A1' } });
    await ctx
      .http()
      .post(`/api/v1/leads/${a1.id}/status`)
      .set(execA.headers)
      .send({ status: 'won' })
      .expect(200);

    // Two issued invoices (intra-state): 10,000 + 18% and 5,000 + 18%; one payment of 5,000
    const customer = await ctx
      .http()
      .post('/api/v1/customers')
      .set(org.admin.headers)
      .send({ name: 'Report Co', stateCode: '27' })
      .expect(201);
    for (const price of ['10000', '5000']) {
      const draft = await ctx
        .http()
        .post('/api/v1/tax-invoices')
        .set(accounts.headers)
        .send({
          customerId: customer.body.id,
          items: [
            { description: `Item ${price}`, unitPrice: price, gstRate: '18', quantity: 1, hsnCode: '9506' },
          ],
        })
        .expect(201);
      await ctx
        .http()
        .post(`/api/v1/tax-invoices/${draft.body.id}/issue`)
        .set(accounts.headers)
        .send({})
        .expect(200);
    }
    const first = await ctx.db.taxInvoice.findFirstOrThrow({
      where: { organizationId: org.organizationId, grandTotal: 11800 },
    });
    await ctx
      .http()
      .post('/api/v1/payments')
      .set(accounts.headers)
      .send({ taxInvoiceId: first.id, amount: '5000', paidOn: today(), method: 'upi', reference: 'UPI-1' })
      .expect(201);
  });

  afterAll(() => ctx.close());

  it('shows organisation-wide figures to administrators, including finance', async () => {
    const response = await ctx.http().get('/api/v1/dashboard/summary').set(org.admin.headers).expect(200);
    expect(response.body).toMatchObject({
      scope: 'org',
      leads: { total: 5, createdInRange: 5, awaitingAssignment: 1, open: 4, assignedOpen: 3, wonInRange: 1 },
      followUps: { pending: 0 },
      financial: {
        invoicesIssuedInRange: 2,
        invoicedValue: '17700.00',
        collectedInRange: '5000.00',
        outstanding: '12700.00',
      },
    });
  });

  it('limits an executive to their own leads and hides finance', async () => {
    const response = await ctx.http().get('/api/v1/dashboard/summary').set(execA.headers).expect(200);
    expect(response.body).toMatchObject({
      scope: 'own',
      leads: { createdInRange: 3, awaitingAssignment: null, wonInRange: 1 },
      financial: null,
    });
    const charts = await ctx.http().get('/api/v1/dashboard/charts?months=3').set(execA.headers).expect(200);
    expect(charts.body.leadsByMonth).toHaveLength(3);
    expect(charts.body.leadsByMonth.at(-1)).toMatchObject({ created: 3, won: 1 });
    expect(charts.body.revenueByMonth).toBeNull();
  });

  it('shows invoiced figures but never collections to a role that cannot read payments', async () => {
    const role = await ctx
      .http()
      .post('/api/v1/roles')
      .set(org.admin.headers)
      .send({
        name: 'Billing viewer',
        permissions: [
          { permission: 'dashboard.read', scope: 'org' },
          { permission: 'invoice.read', scope: 'org' },
        ],
      })
      .expect(201);
    org.roleIds[role.body.key] = role.body.id;
    const viewer = await addMember(ctx, org, [role.body.key]);

    const summary = await ctx.http().get('/api/v1/dashboard/summary').set(viewer.headers).expect(200);
    expect(summary.body.financial).toMatchObject({ invoicedValue: '17700.00', collectedInRange: null });
    const charts = await ctx.http().get('/api/v1/dashboard/charts?months=1').set(viewer.headers).expect(200);
    expect(charts.body.revenueByMonth).toEqual([
      { month: expect.any(String), invoiced: '17700.00', collected: null },
    ]);
    const admin = await ctx
      .http()
      .get('/api/v1/dashboard/charts?months=1')
      .set(org.admin.headers)
      .expect(200);
    expect(admin.body.revenueByMonth[0]).toMatchObject({ invoiced: '17700.00', collected: '5000.00' });
  });

  it('reconciles the GST summary and sales register with the issued invoices', async () => {
    const gst = await ctx.http().get('/api/v1/reports/gst-summary').set(accounts.headers).expect(200);
    expect(gst.body.rows).toEqual([
      {
        category: 'B2C',
        gstRate: '18.00',
        taxableValue: '15000.00',
        cgst: '1350.00',
        sgst: '1350.00',
        igst: '0.00',
        cess: '0.00',
      },
    ]);
    const register = await ctx.http().get('/api/v1/reports/sales-register').set(accounts.headers).expect(200);
    expect(register.body.rows.map((r: { total: string }) => r.total).sort()).toEqual(['11800.00', '5900.00']);
    const outstanding = await ctx
      .http()
      .get('/api/v1/reports/outstanding-invoices')
      .set(accounts.headers)
      .expect(200);
    expect(outstanding.body.rows.map((r: { balance: string }) => r.balance).sort()).toEqual([
      '5900.00',
      '6800.00',
    ]);
  });

  it('scopes sales reports and refuses financial reports to sales roles', async () => {
    const mine = await ctx.http().get('/api/v1/reports/leads-by-status').set(execB.headers).expect(200);
    expect(mine.body.rows).toEqual([{ status: 'assigned', leads: 1, estimatedValue: '1000.00' }]);
    await ctx.http().get('/api/v1/reports/gst-summary').set(execA.headers).expect(403);
    const catalogue = await ctx.http().get('/api/v1/reports').set(execA.headers).expect(200);
    expect(catalogue.body.map((r: { type: string }) => r.type)).not.toContain('gst-summary');
  });

  it('exports CSV only with report.export and neutralises spreadsheet formulas', async () => {
    await ctx.http().get('/api/v1/reports/leads-by-source?format=csv').set(execA.headers).expect(403);
    await ctx.db.user.update({ where: { id: execB.userId }, data: { name: '=HYPERLINK("http://evil")' } });
    const csv = await ctx
      .http()
      .get('/api/v1/reports/executive-performance?format=csv')
      .set(org.admin.headers)
      .expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toMatch(/attachment; filename="executive-performance-/);
    expect(csv.text).toContain(`"'=HYPERLINK(""http://evil"")"`);
  });

  it('validates the date range and isolates organisations', async () => {
    await ctx
      .http()
      .get('/api/v1/reports/leads-by-source?from=2026-12-01&to=2026-01-01')
      .set(org.admin.headers)
      .expect(400);
    await ctx.http().get('/api/v1/reports/unknown-report').set(org.admin.headers).expect(400);
    const otherOrg = await ctx.http().get('/api/v1/dashboard/summary').set(other.admin.headers).expect(200);
    expect(otherOrg.body.leads.createdInRange).toBe(0);
    expect(otherOrg.body.financial.invoicedValue).toBe('0.00');
  });
});
