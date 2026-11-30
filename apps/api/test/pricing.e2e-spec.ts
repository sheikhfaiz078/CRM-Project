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
 * Product pricing: price limits and pricing rules (customer, customer type, category, quantity,
 * promotions with dates), the best-price lookup, quotations that default to it, the approval rule
 * for prices outside the limits, cost confidentiality, history, and issued documents that never
 * change when prices do.
 */
describe('Product pricing', () => {
  let ctx: TestContext;
  let org: TestOrg;
  let other: TestOrg;
  let manager: TestUser;
  let exec: TestUser;
  let accounts: TestUser;
  let productId: string;
  let subProductId: string;
  let categoryId: string;
  let dealerId: string;
  let gymId: string;

  const http = () => ctx.http();
  const today = () => new Date().toISOString().slice(0, 10);
  const daysFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const resolve = (user: TestUser, query: Record<string, string>) =>
    http().get('/api/v1/pricing/resolve').query(query).set(user.headers).expect(200);

  beforeAll(async () => {
    ctx = await createTestApp();
    await resetDatabase(ctx.db);
    org = await createOrg(ctx);
    other = await createOrg(ctx);
    await configureGst(ctx, org);
    manager = await addMember(ctx, org, ['sales_manager']);
    exec = await addMember(ctx, org, ['sales_executive'], { managerUserId: manager.userId });
    accounts = await addMember(ctx, org, ['accounts']);

    const parent = await http()
      .post('/api/v1/product-categories')
      .set(org.admin.headers)
      .send({ name: 'Cardio' })
      .expect(201);
    categoryId = parent.body.id;
    const child = await http()
      .post('/api/v1/product-categories')
      .set(org.admin.headers)
      .send({ name: 'Treadmills', parentId: categoryId })
      .expect(201);

    const product = await http()
      .post('/api/v1/products')
      .set(org.admin.headers)
      .send({
        sku: 'PR-1',
        name: 'Spin Bike',
        sellingPrice: '10000',
        purchasePrice: '6500',
        minSellingPrice: '9000',
        maxSellingPrice: '12000',
        gstRate: '18',
        hsnCode: '95069110',
      })
      .expect(201);
    productId = product.body.id;
    const sub = await http()
      .post('/api/v1/products')
      .set(org.admin.headers)
      .send({
        sku: 'PR-2',
        name: 'Treadmill T1',
        categoryId: child.body.id,
        sellingPrice: '50000',
        gstRate: '18',
      })
      .expect(201);
    subProductId = sub.body.id;

    const dealer = await http()
      .post('/api/v1/customers')
      .set(org.admin.headers)
      .send({ name: 'Fit Dealer', customerType: 'dealer', stateCode: '27' })
      .expect(201);
    dealerId = dealer.body.id;
    const gym = await http()
      .post('/api/v1/customers')
      .set(org.admin.headers)
      .send({ name: 'Iron Gym', customerType: 'b2b', stateCode: '27' })
      .expect(201);
    gymId = gym.body.id;
  });

  afterAll(() => ctx.close());

  it('lets only pricing managers set price limits and rules; executives can look prices up', async () => {
    // A catalogue editor (product.manage without pricing.manage) cannot touch price limits.
    const role = await http()
      .post('/api/v1/roles')
      .set(org.admin.headers)
      .send({
        name: 'Catalogue editor',
        permissions: [
          { permission: 'product.read', scope: 'org' },
          { permission: 'product.manage', scope: 'org' },
        ],
      })
      .expect(201);
    org.roleIds[role.body.key] = role.body.id;
    const editor = await addMember(ctx, org, [role.body.key]);
    const refused = await http()
      .post('/api/v1/products')
      .set(editor.headers)
      .send({ sku: 'PR-X', name: 'X', sellingPrice: '100', minSellingPrice: '90', gstRate: '18' })
      .expect(403);
    expect(refused.body.error).toBe('PRICING_PERMISSION_REQUIRED');
    await http()
      .patch(`/api/v1/products/${productId}`)
      .set(editor.headers)
      .send({ name: 'Spin Bike Pro' })
      .expect(200);

    const outside = await http()
      .patch(`/api/v1/products/${productId}`)
      .set(org.admin.headers)
      .send({ minSellingPrice: '10500' })
      .expect(422);
    expect(outside.body.error).toBe('INVALID_PRICE_LIMITS');

    await http()
      .post('/api/v1/price-rules')
      .set(exec.headers)
      .send({ name: 'Mine', productId, discountPercent: '5' })
      .expect(403);
    await http().get('/api/v1/price-rules').set(exec.headers).expect(200);

    const asExec = await http().get(`/api/v1/products/${productId}`).set(exec.headers).expect(200);
    expect(asExec.body.purchasePrice).toBeUndefined();
    expect(asExec.body.minSellingPrice).toBe('9000');

    const price = await resolve(exec, { productId, customerId: gymId, quantity: '1' });
    expect(price.body).toMatchObject({
      listPrice: '10000.00',
      unitPrice: '10000.00',
      reason: 'List price',
      rule: null,
    });
  });

  it('validates rules the same way as the database does', async () => {
    const both = await http()
      .post('/api/v1/price-rules')
      .set(manager.headers)
      .send({ name: 'Bad', productId, price: '9000', discountPercent: '5' })
      .expect(422);
    expect(both.body.error).toBe('INVALID_PRICE_RULE');
    const scope = await http()
      .post('/api/v1/price-rules')
      .set(manager.headers)
      .send({ name: 'Bad', productId, categoryId, discountPercent: '5' })
      .expect(422);
    expect(scope.body.error).toBe('INVALID_PRICE_RULE');
    const dates = await http()
      .post('/api/v1/price-rules')
      .set(manager.headers)
      .send({
        name: 'Bad',
        productId,
        discountPercent: '5',
        startsOn: daysFromNow(5),
        endsOn: daysFromNow(1),
      })
      .expect(422);
    expect(dates.body.error).toBe('INVALID_PRICE_RULE');
  });

  it('picks the lowest applicable price: customer type, customer, quantity band, promotion dates, category', async () => {
    const make = (body: Record<string, unknown>) =>
      http().post('/api/v1/price-rules').set(manager.headers).send(body).expect(201);
    await make({ name: 'Dealer price', productId, customerType: 'dealer', discountPercent: '5' });
    await make({ name: 'Bulk 10+', productId, minQuantity: '10', discountPercent: '8' });
    await make({ name: 'Iron Gym contract', productId, customerId: gymId, price: '9600' });
    await make({
      name: 'Last month sale',
      productId,
      discountPercent: '30',
      isPromotion: true,
      startsOn: daysFromNow(-40),
      endsOn: daysFromNow(-10),
    });
    await make({
      name: 'Cardio week',
      categoryId,
      discountPercent: '4',
      isPromotion: true,
      startsOn: today(),
    });

    const dealerOne = await resolve(exec, { productId, customerId: dealerId, quantity: '1' });
    expect(dealerOne.body).toMatchObject({ unitPrice: '9500.00', discountPercent: '5.00' });
    expect(dealerOne.body.rule.name).toBe('Dealer price');

    const dealerBulk = await resolve(exec, { productId, customerId: dealerId, quantity: '12' });
    expect(dealerBulk.body).toMatchObject({ unitPrice: '9200.00' });
    expect(dealerBulk.body.rule.name).toBe('Bulk 10+');

    const gym = await resolve(exec, { productId, customerId: gymId, quantity: '1' });
    expect(gym.body).toMatchObject({ unitPrice: '9600.00', reason: 'Price rule: Iron Gym contract' });

    // The expired 30% promotion would win if it were still running.
    const lastMonth = await resolve(exec, { productId, customerId: gymId, date: daysFromNow(-20) });
    expect(lastMonth.body.unitPrice).toBe('7000.00');
    expect(lastMonth.body.rule.isPromotion).toBe(true);

    // A category rule reaches products in its subcategories.
    const treadmill = await resolve(exec, { productId: subProductId, customerId: gymId });
    expect(treadmill.body).toMatchObject({ unitPrice: '48000.00', reason: 'Promotion: Cardio week' });

    const current = await http()
      .get('/api/v1/price-rules')
      .query({ productId, active: 'true' })
      .set(exec.headers)
      .expect(200);
    expect(current.body.data.map((r: { name: string }) => r.name).sort()).toEqual(
      ['Bulk 10+', 'Dealer price', 'Iron Gym contract'].sort(),
    );
  });

  it('fills quotation prices from the rules and needs a manager for prices outside the limits', async () => {
    const draft = await http()
      .post('/api/v1/quotations')
      .set(exec.headers)
      .send({ customerId: dealerId, items: [{ productId, quantity: '2' }] })
      .expect(201);
    expect(draft.body.items[0].unitPrice).toBe('9500');

    const preview = await http()
      .post('/api/v1/quotations/preview')
      .set(exec.headers)
      .send({ customerId: dealerId, items: [{ productId, quantity: '1', unitPrice: '8500' }] })
      .expect(200);
    expect(preview.body.pricing[0]).toMatchObject({ status: 'below_minimum', needsApproval: true });

    const below = await http()
      .post('/api/v1/quotations')
      .set(exec.headers)
      .send({ customerId: dealerId, items: [{ productId, quantity: '1', unitPrice: '8500' }] })
      .expect(422);
    expect(below.body.error).toBe('PRICE_APPROVAL_REQUIRED');
    // A large overall discount is caught too: the check uses the net price per unit.
    const overall = await http()
      .post('/api/v1/quotations')
      .set(exec.headers)
      .send({
        customerId: dealerId,
        items: [{ productId, quantity: '1' }],
        overallDiscountType: 'percent',
        overallDiscountValue: '20',
      })
      .expect(422);
    expect(overall.body.error).toBe('PRICE_APPROVAL_REQUIRED');
    const above = await http()
      .post('/api/v1/quotations')
      .set(exec.headers)
      .send({ customerId: dealerId, items: [{ productId, quantity: '1', unitPrice: '15000' }] })
      .expect(422);
    expect(above.body.error).toBe('PRICE_APPROVAL_REQUIRED');

    // The manager approves by quoting the price; the exception is audited.
    const approved = await http()
      .post('/api/v1/quotations')
      .set(manager.headers)
      .send({
        customerId: dealerId,
        ownerId: exec.userId,
        items: [{ productId, quantity: '1', unitPrice: '8500' }],
      })
      .expect(201);
    const audit = await ctx.db.auditLog.findFirst({
      where: { action: 'quotation.price_exception_approved', entityId: approved.body.id },
    });
    expect(audit?.userId).toBe(manager.userId);

    // The executive can still edit the approved draft, but not lower the price further.
    await http()
      .patch(`/api/v1/quotations/${approved.body.id}`)
      .set(exec.headers)
      .send({ notes: 'Delivery in two weeks' })
      .expect(200);
    const lower = await http()
      .patch(`/api/v1/quotations/${approved.body.id}`)
      .set(exec.headers)
      .send({ items: [{ productId, quantity: '1', unitPrice: '8000' }] })
      .expect(422);
    expect(lower.body.error).toBe('PRICE_APPROVAL_REQUIRED');
  });

  it('never changes issued documents when prices or rules change, and keeps the history', async () => {
    const draft = await http()
      .post('/api/v1/tax-invoices')
      .set(accounts.headers)
      .send({ customerId: gymId, items: [{ productId, quantity: '1' }] })
      .expect(201);
    expect(draft.body.items[0].unitPrice).toBe('9600');
    const issued = await http()
      .post(`/api/v1/tax-invoices/${draft.body.id}/issue`)
      .set(accounts.headers)
      .send({})
      .expect(200);

    await http()
      .patch(`/api/v1/products/${productId}`)
      .set(org.admin.headers)
      .send({ sellingPrice: '11000', purchasePrice: '7000' })
      .expect(200);
    const rules = await http()
      .get('/api/v1/price-rules')
      .query({ customerId: gymId })
      .set(manager.headers)
      .expect(200);
    await http().delete(`/api/v1/price-rules/${rules.body.data[0].id}`).set(manager.headers).expect(204);

    const after = await http()
      .get(`/api/v1/tax-invoices/${issued.body.id}`)
      .set(accounts.headers)
      .expect(200);
    expect(after.body.items[0].unitPrice).toBe('9600');
    expect(after.body.grandTotal).toBe(issued.body.grandTotal);

    const asManager = await http()
      .get('/api/v1/pricing/history')
      .query({ productId })
      .set(org.admin.headers)
      .expect(200);
    const fields = asManager.body.data.flatMap((e: { changes: { field: string }[] }) =>
      e.changes.map((c) => c.field),
    );
    expect(fields).toEqual(expect.arrayContaining(['sellingPrice', 'purchasePrice']));
    expect(asManager.body.data.some((e: { action: string }) => e.action === 'price_rule.deleted')).toBe(true);

    const asExec = await http()
      .get('/api/v1/pricing/history')
      .query({ productId })
      .set(exec.headers)
      .expect(200);
    const execFields = asExec.body.data.flatMap((e: { changes: { field: string }[] }) =>
      e.changes.map((c) => c.field),
    );
    expect(execFields).toContain('sellingPrice');
    expect(execFields).not.toContain('purchasePrice');
  });

  it('keeps pricing rules inside their organisation', async () => {
    const mine = await http().get('/api/v1/price-rules').set(org.admin.headers).expect(200);
    const theirs = await http().get('/api/v1/price-rules').set(other.admin.headers).expect(200);
    expect(mine.body.meta.total).toBeGreaterThan(0);
    expect(theirs.body.meta.total).toBe(0);
    await http()
      .patch(`/api/v1/price-rules/${mine.body.data[0].id}`)
      .set(other.admin.headers)
      .send({ name: 'Taken over' })
      .expect(404);
    await http().get('/api/v1/pricing/resolve').query({ productId }).set(other.admin.headers).expect(404);
  });
});
