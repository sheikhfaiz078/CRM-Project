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
 * Customer Management additions: list totals with permission-aware visibility, deactivation
 * (no new documents, history untouched), duplicate protection on edit, CSV export with its own
 * permission, and a validated CSV import that never overwrites or duplicates.
 */
describe('Customer management', () => {
  let ctx: TestContext;
  let org: TestOrg;
  let other: TestOrg;
  let manager: TestUser;
  let exec: TestUser;
  let accounts: TestUser;
  let customerId: string;
  let productId: string;
  let invoiceId: string;

  const http = () => ctx.http();

  beforeAll(async () => {
    ctx = await createTestApp();
    await resetDatabase(ctx.db);
    org = await createOrg(ctx);
    other = await createOrg(ctx);
    await configureGst(ctx, org);
    manager = await addMember(ctx, org, ['sales_manager']);
    exec = await addMember(ctx, org, ['sales_executive'], { managerUserId: manager.userId });
    accounts = await addMember(ctx, org, ['accounts']);

    const customer = await http()
      .post('/api/v1/customers')
      .set(org.admin.headers)
      .send({
        name: 'Iron Temple Gym',
        companyName: 'Iron Temple LLP',
        mobile: '9812300001',
        email: 'owner@irontemple.test',
        stateCode: '27',
      })
      .expect(201);
    customerId = customer.body.id;
    const product = await http()
      .post('/api/v1/products')
      .set(org.admin.headers)
      .send({ sku: 'CU-1', name: 'Spin Bike', sellingPrice: '10000', gstRate: '18', hsnCode: '95069110' })
      .expect(201);
    productId = product.body.id;
    await http()
      .post('/api/v1/quotations')
      .set(org.admin.headers)
      .send({ customerId, items: [{ productId, quantity: '1' }] })
      .expect(201);
    const draft = await http()
      .post('/api/v1/tax-invoices')
      .set(accounts.headers)
      .send({ customerId, items: [{ productId, quantity: '1' }] })
      .expect(201);
    const issued = await http()
      .post(`/api/v1/tax-invoices/${draft.body.id}/issue`)
      .set(accounts.headers)
      .send({})
      .expect(200);
    invoiceId = issued.body.id;
    await http()
      .post('/api/v1/payments')
      .set(accounts.headers)
      .send({
        taxInvoiceId: invoiceId,
        amount: '5000',
        paidOn: issued.body.invoiceDate.slice(0, 10),
        method: 'upi',
        reference: 'UPI-C1',
      })
      .expect(201);
  });

  afterAll(() => ctx.close());

  it('shows quotation, invoice and outstanding totals only to those allowed to see them', async () => {
    const admin = await http().get('/api/v1/customers').set(org.admin.headers).expect(200);
    expect(admin.body.data[0]).toMatchObject({
      isActive: true,
      totals: { quotations: 1, invoices: 1, outstanding: '6800.00' },
    });
    // The executive owns none of the quotations and cannot read invoices.
    const own = await http().get('/api/v1/customers').set(exec.headers).expect(200);
    expect(own.body.data[0].totals).toEqual({ quotations: 0, invoices: null, outstanding: null });
  });

  it('deactivates a customer: no new quotation, history and issued invoice untouched, then reactivates', async () => {
    const off = await http()
      .post(`/api/v1/customers/${customerId}/deactivate`)
      .set(manager.headers)
      .expect(200);
    expect(off.body.isActive).toBe(false);
    const inactive = await http().get('/api/v1/customers?status=inactive').set(manager.headers).expect(200);
    expect(inactive.body.data.map((c: { id: string }) => c.id)).toEqual([customerId]);
    expect(
      (await http().get('/api/v1/customers?status=active').set(manager.headers).expect(200)).body.data,
    ).toHaveLength(0);

    const refused = await http()
      .post('/api/v1/quotations')
      .set(org.admin.headers)
      .send({ customerId, items: [{ productId, quantity: '1' }] })
      .expect(422);
    expect(refused.body.error).toBe('CUSTOMER_INACTIVE');
    const timeline = await http()
      .get(`/api/v1/customers/${customerId}/timeline`)
      .set(manager.headers)
      .expect(200);
    expect(timeline.body.map((e: { type: string }) => e.type)).toEqual(
      expect.arrayContaining(['quotation', 'tax_invoice', 'payment']),
    );

    await http().post(`/api/v1/customers/${customerId}/deactivate`).set(manager.headers).expect(422);
    await http().post(`/api/v1/customers/${customerId}/activate`).set(manager.headers).expect(200);
    await http()
      .post('/api/v1/quotations')
      .set(org.admin.headers)
      .send({ customerId, items: [{ productId, quantity: '1' }] })
      .expect(201);
    const audit = await ctx.db.auditLog.findMany({
      where: { entityId: customerId, action: { in: ['customer.deactivated', 'customer.activated'] } },
    });
    expect(audit).toHaveLength(2);
  });

  it('keeps the issued invoice details when the customer is edited, and refuses duplicates on edit', async () => {
    await http()
      .patch(`/api/v1/customers/${customerId}`)
      .set(manager.headers)
      .send({ name: 'Iron Temple Fitness' })
      .expect(200);
    const invoice = await ctx.db.taxInvoice.findUniqueOrThrow({ where: { id: invoiceId } });
    expect(JSON.stringify(invoice.billToSnapshot)).toContain('Iron Temple Gym');
    expect(JSON.stringify(invoice.billToSnapshot)).not.toContain('Iron Temple Fitness');

    const second = await http()
      .post('/api/v1/customers')
      .set(manager.headers)
      .send({ name: 'Second Gym', mobile: '9812300002' })
      .expect(201);
    const clash = await http()
      .patch(`/api/v1/customers/${second.body.id}`)
      .set(manager.headers)
      .send({ mobile: '9812300001' })
      .expect(409);
    expect(clash.body.error).toBe('DUPLICATE_CUSTOMER');
    await http()
      .patch(`/api/v1/customers/${second.body.id}`)
      .set(manager.headers)
      .send({ mobile: '9812300001', allowDuplicate: true })
      .expect(200);
    // Editing other fields of a customer that already has an allowed duplicate still works.
    await http()
      .patch(`/api/v1/customers/${second.body.id}`)
      .set(manager.headers)
      .send({ notes: 'Shared number' })
      .expect(200);
  });

  it('exports customers as CSV only with the export permission', async () => {
    await http().get('/api/v1/customers/export').set(exec.headers).expect(403);
    const csv = await http().get('/api/v1/customers/export?q=Iron').set(manager.headers).expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    const lines = csv.text.replace(String.fromCharCode(0xfeff), '').trim().split('\r\n');
    expect(lines[0]).toContain('Customer ID,Name,Company');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('Iron Temple Fitness');
    expect(await ctx.db.auditLog.count({ where: { action: 'customer.exported' } })).toBe(1);
  });

  it('previews and imports customers from CSV without duplicates or overwrites', async () => {
    const csv = [
      'Name,Company,Type,Contact person,Mobile,Email,GSTIN,State,Address,City,PIN code',
      'Pune Fitness Hub,Pune Fitness Pvt Ltd,b2b,Rahul Patil,9812300010,rahul@punefit.test,,Maharashtra,"12, FC Road",Pune,411004',
      'Bad Gstin Gym,,b2b,,9812300011,,27AAPFU0939F1ZX,,,,',
      'Copy Of Iron Temple,,b2b,,9812300001,,,,,,',
      'Repeat Row,,b2b,,9812300010,,,,,,',
      'Unknown Type,,shop,,9812300012,,,,,,',
    ].join('\r\n');

    const preview = await http()
      .post('/api/v1/customers/import')
      .set(manager.headers)
      .send({ csv, mode: 'preview' })
      .expect(200);
    expect(preview.body).toMatchObject({ total: 5, valid: 1, imported: 0, invalid: 2, duplicates: 2 });
    const byLine = Object.fromEntries(
      preview.body.rows.map((r: { line: number; status: string }) => [r.line, r.status]),
    );
    expect(byLine).toEqual({ 2: 'valid', 3: 'invalid', 4: 'duplicate', 5: 'duplicate', 6: 'invalid' });
    expect(await ctx.db.customer.count({ where: { name: 'Pune Fitness Hub' } })).toBe(0);

    const done = await http()
      .post('/api/v1/customers/import')
      .set(manager.headers)
      .send({ csv, mode: 'import' })
      .expect(200);
    expect(done.body).toMatchObject({ imported: 1, invalid: 2, duplicates: 2 });
    const imported = await ctx.db.customer.findFirstOrThrow({
      where: { name: 'Pune Fitness Hub' },
      include: { contacts: true, addresses: true },
    });
    expect(imported).toMatchObject({
      stateCode: '27',
      mobileE164: '+919812300010',
      companyName: 'Pune Fitness Pvt Ltd',
    });
    expect(imported.contacts[0]).toMatchObject({ name: 'Rahul Patil', isPrimary: true });
    expect(imported.addresses[0]).toMatchObject({
      type: 'billing',
      line1: '12, FC Road',
      city: 'Pune',
      pincode: '411004',
    });

    // The same file again: everything is now a duplicate; nothing is overwritten.
    const again = await http()
      .post('/api/v1/customers/import')
      .set(manager.headers)
      .send({ csv, mode: 'import' })
      .expect(200);
    expect(again.body.imported).toBe(0);
    expect(await ctx.db.customer.count({ where: { name: 'Pune Fitness Hub' } })).toBe(1);

    const broken = await http()
      .post('/api/v1/customers/import')
      .set(manager.headers)
      .send({ csv: 'Company\nNo name column', mode: 'preview' })
      .expect(422);
    expect(broken.body.error).toBe('IMPORT_FILE_INVALID');
  });

  it('keeps every action inside the organisation', async () => {
    await http().post(`/api/v1/customers/${customerId}/deactivate`).set(other.admin.headers).expect(404);
    const foreign = await http().get('/api/v1/customers/export').set(other.admin.headers).expect(200);
    expect(foreign.text).not.toContain('Iron Temple');
  });
});
