import { gstinCheckCharacter } from '../src/common/india';
import { addMember, createOrg, resetDatabase, type TestOrg, type TestUser } from './support/fixtures';
import { createTestApp, type TestContext } from './support/test-app';

const gstinFor = (state: string, pan: string) => {
  const first14 = `${state}${pan}1Z`;
  return first14 + gstinCheckCharacter(first14);
};

describe('Customers and products', () => {
  let ctx: TestContext;
  let org: TestOrg;
  let other: TestOrg;
  let executive: TestUser;
  let accounts: TestUser;

  beforeAll(async () => {
    ctx = await createTestApp();
    await resetDatabase(ctx.db);
    org = await createOrg(ctx);
    other = await createOrg(ctx);
    executive = await addMember(ctx, org, ['sales_executive']);
    accounts = await addMember(ctx, org, ['accounts']);
  });

  afterAll(() => ctx.close());

  describe('customers', () => {
    let customerId: string;

    it('creates a customer with normalised phone, GSTIN-derived state, contacts and addresses', async () => {
      const gstin = gstinFor('29', 'AABCT1234F');
      const response = await ctx
        .http()
        .post('/api/v1/customers')
        .set(executive.headers)
        .send({
          name: 'Bangalore Gym Equipments',
          mobile: '98450 12345',
          email: 'Purchase@BGE.example',
          gstin,
          contacts: [
            { name: 'Ravi', mobile: '9845000001' },
            { name: 'Asha', isPrimary: true },
          ],
          addresses: [
            { type: 'billing', line1: '12 MG Road', city: 'Bengaluru', stateCode: '29', pincode: '560001' },
            { type: 'shipping', line1: 'Warehouse 4', city: 'Hosur', stateCode: '33' },
          ],
        })
        .expect(201);
      customerId = response.body.id;
      expect(response.body).toMatchObject({
        customerNumber: 'CUS-000001',
        mobileE164: '+919845012345',
        email: 'purchase@bge.example',
        gstin,
        stateCode: '29',
        pan: 'AABCT1234F',
      });
      expect(response.body.contacts.find((c: { isPrimary: boolean }) => c.isPrimary).name).toBe('Asha');
      expect(response.body.addresses.every((a: { isDefault: boolean }) => a.isDefault)).toBe(true);
    });

    it('detects duplicates by mobile and allows an explicit override', async () => {
      const duplicate = await ctx
        .http()
        .post('/api/v1/customers')
        .set(executive.headers)
        .send({ name: 'Same phone', mobile: '+91 98450 12345' })
        .expect(409);
      expect(duplicate.body).toMatchObject({
        error: 'DUPLICATE_CUSTOMER',
        details: { customerId, matchedOn: 'mobile' },
      });
      await ctx
        .http()
        .post('/api/v1/customers')
        .set(executive.headers)
        .send({ name: 'Same phone', mobile: '+91 98450 12345', allowDuplicate: true })
        .expect(201);
    });

    it('rejects invalid GSTIN, phone and state mismatch', async () => {
      const invalid = await ctx
        .http()
        .post('/api/v1/customers')
        .set(executive.headers)
        .send({ name: 'Bad', gstin: '29AABCT1234F1ZA', mobile: '123' })
        .expect(400);
      expect(invalid.body.details.map((d: { path: string }) => d.path).sort()).toEqual(['gstin', 'mobile']);
      const mismatch = await ctx
        .http()
        .post('/api/v1/customers')
        .set(executive.headers)
        .send({ name: 'Bad', gstin: gstinFor('27', 'AABCX1234F'), stateCode: '29' })
        .expect(422);
      expect(mismatch.body.error).toBe('GSTIN_STATE_MISMATCH');
    });

    it('searches, paginates and sorts', async () => {
      const response = await ctx
        .http()
        .get('/api/v1/customers?q=bangalore&sort=-createdAt')
        .set(executive.headers)
        .expect(200);
      expect(response.body.data).toHaveLength(1);
      await ctx.http().get('/api/v1/customers?sort=password').set(executive.headers).expect(400);
    });

    it('manages contacts and addresses with a single default', async () => {
      const added = await ctx
        .http()
        .post(`/api/v1/customers/${customerId}/addresses`)
        .set(executive.headers)
        .send({ type: 'billing', line1: 'New HQ', city: 'Mysuru', stateCode: '29', isDefault: true })
        .expect(201);
      const customer = await ctx
        .http()
        .get(`/api/v1/customers/${customerId}`)
        .set(executive.headers)
        .expect(200);
      const billing = customer.body.addresses.filter((a: { type: string }) => a.type === 'billing');
      expect(
        billing.filter((a: { isDefault: boolean }) => a.isDefault).map((a: { id: string }) => a.id),
      ).toEqual([added.body.id]);
      await ctx
        .http()
        .delete(`/api/v1/customers/${customerId}/addresses/${added.body.id}`)
        .set(executive.headers)
        .expect(204);
    });

    it('keeps customers private to their organisation and requires permissions', async () => {
      await ctx.http().get(`/api/v1/customers/${customerId}`).set(other.admin.headers).expect(404);
      await ctx
        .http()
        .patch(`/api/v1/customers/${customerId}`)
        .set(other.admin.headers)
        .send({ name: 'Hijack' })
        .expect(404);
      await ctx.http().delete(`/api/v1/customers/${customerId}`).set(executive.headers).expect(403);
      const list = await ctx.http().get('/api/v1/customers').set(other.admin.headers).expect(200);
      expect(list.body.meta.total).toBe(0);
    });
  });

  describe('products and specifications', () => {
    let productId: string;
    let categoryId: string;

    it('creates categories and a product with specifications', async () => {
      const parent = await ctx
        .http()
        .post('/api/v1/product-categories')
        .set(org.admin.headers)
        .send({ name: 'Cardio' })
        .expect(201);
      const child = await ctx
        .http()
        .post('/api/v1/product-categories')
        .set(org.admin.headers)
        .send({ name: 'Treadmills', parentId: parent.body.id })
        .expect(201);
      categoryId = child.body.id;
      const response = await ctx
        .http()
        .post('/api/v1/products')
        .set(org.admin.headers)
        .send({
          sku: 'TM-200',
          name: 'Commercial Treadmill 200',
          categoryId,
          sellingPrice: '185000',
          purchasePrice: 120000.5,
          gstRate: 18,
          hsnCode: '95069110',
          specifications: [
            { attribute: 'Motor', value: '4', unit: 'HP' },
            { attribute: 'Max user weight', value: '180', unit: 'kg', sortOrder: 2 },
          ],
        })
        .expect(201);
      productId = response.body.id;
      expect(response.body).toMatchObject({
        sellingPrice: '185000',
        purchasePrice: '120000.5',
        gstRate: '18',
      });
      expect(response.body.specifications).toHaveLength(2);

      await ctx
        .http()
        .patch(`/api/v1/product-categories/${parent.body.id}`)
        .set(org.admin.headers)
        .send({ parentId: categoryId })
        .expect(422);
    });

    it('hides the purchase price from roles without product.cost.read', async () => {
      const asExecutive = await ctx
        .http()
        .get(`/api/v1/products/${productId}`)
        .set(executive.headers)
        .expect(200);
      expect(asExecutive.body).not.toHaveProperty('purchasePrice');
      const list = await ctx.http().get('/api/v1/products?q=TM-').set(executive.headers).expect(200);
      expect(list.body.data[0]).not.toHaveProperty('purchasePrice');
      const asAccounts = await ctx
        .http()
        .get(`/api/v1/products/${productId}`)
        .set(accounts.headers)
        .expect(200);
      expect(asAccounts.body.purchasePrice).toBe('120000.5');
    });

    it('rejects duplicate SKUs, bad GST rates and writes by read-only roles', async () => {
      const duplicate = await ctx
        .http()
        .post('/api/v1/products')
        .set(org.admin.headers)
        .send({ sku: 'TM-200', name: 'Copy', sellingPrice: 1, gstRate: 18 })
        .expect(409);
      expect(duplicate.body.error).toBe('DUPLICATE_SKU');
      await ctx
        .http()
        .post('/api/v1/products')
        .set(org.admin.headers)
        .send({ sku: 'X', name: 'X', sellingPrice: 1, gstRate: 45 })
        .expect(400);
      await ctx
        .http()
        .post('/api/v1/products')
        .set(executive.headers)
        .send({ sku: 'Y', name: 'Y', sellingPrice: 1, gstRate: 5 })
        .expect(403);
    });

    it('replaces and edits specifications', async () => {
      const replaced = await ctx
        .http()
        .put(`/api/v1/products/${productId}/specifications`)
        .set(org.admin.headers)
        .send([{ attribute: 'Belt size', value: '150 x 55', unit: 'cm' }])
        .expect(200);
      expect(replaced.body).toHaveLength(1);
      const updated = await ctx
        .http()
        .patch(`/api/v1/products/${productId}/specifications/${replaced.body[0].id}`)
        .set(org.admin.headers)
        .send({ value: '152 x 56' })
        .expect(200);
      expect(updated.body.value).toBe('152 x 56');
      await ctx
        .http()
        .put(`/api/v1/products/${productId}/specifications`)
        .set(org.admin.headers)
        .send([
          { attribute: 'A', value: '1' },
          { attribute: 'a', value: '2' },
        ])
        .expect(422);
    });

    it('filters by price and category and isolates organisations', async () => {
      const cheap = await ctx
        .http()
        .get(`/api/v1/products?maxPrice=1000&categoryId=${categoryId}`)
        .set(executive.headers)
        .expect(200);
      expect(cheap.body.meta.total).toBe(0);
      await ctx.http().get(`/api/v1/products/${productId}`).set(other.admin.headers).expect(404);
      await ctx.http().delete(`/api/v1/product-categories/${categoryId}`).set(org.admin.headers).expect(409);
      await ctx.http().delete(`/api/v1/products/${productId}`).set(org.admin.headers).expect(204);
      await ctx.http().get(`/api/v1/products/${productId}`).set(org.admin.headers).expect(404);
    });
  });
});
