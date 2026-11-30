import { createHmac } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import { RequestMethod } from '@nestjs/common';
import { MetadataScanner, ModulesContainer, Reflector } from '@nestjs/core';
import { SignJWT, generateKeyPair } from 'jose';
import { ACCESS_POLICY, type AccessPolicy } from '../src/modules/access/access.decorators';
import { EmailTransport, type OutgoingEmail } from '../src/modules/email/email-transport';
import { ObjectStorage } from '../src/modules/files/files';
import {
  addMember,
  configureGst,
  createOrg,
  resetDatabase,
  type TestOrg,
  type TestUser,
} from './support/fixtures';
import { createTestApp, TEST_CLIENT_ID, TEST_ISSUER, type TestContext } from './support/test-app';

/** Stands in for the S3 bucket: what the API stores and deletes is visible to the test. */
class MemoryStorage extends ObjectStorage {
  readonly enabled = true;
  readonly objects = new Map<string, Buffer>();
  async put(key: string, body: Buffer) {
    this.objects.set(key, body);
  }
  async get(key: string) {
    const body = this.objects.get(key);
    if (!body) throw new Error('NoSuchKey');
    return body;
  }
  async remove(key: string) {
    this.objects.delete(key);
  }
}

class FakeEmail extends EmailTransport {
  configured = true;
  async send(_email: OutgoingEmail): Promise<string> {
    return 'ses-audit';
  }
}

/** A real 2x2 RGB PNG, built here so its chunks and checksums are exact. */
function makePng(): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(2, 0);
  header.writeUInt32BE(2, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.from([0, 255, 0, 0, 0, 0, 255, 0, 0, 255, 0, 255, 255, 255]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
const PNG = makePng();
/** Passes the type check (PNG signature) but is not a decodable image. */
const CORRUPT_PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(64),
]);
const APP_SECRET = 'meta-app-secret-audit-1';
let ipCounter = 1;
/** A different client address per request, so the rate limiter does not interfere with sweeps. */
const client = () => ({ 'X-Forwarded-For': `198.51.100.${(ipCounter++ % 250) + 1}` });

/**
 * Production-readiness audit: every protected route refuses anonymous and forged callers, every
 * record stays inside its organisation, roles are enforced, invalid input never causes a server
 * error, webhooks reject forged or malformed deliveries, files go through the bucket, and invoice
 * numbers stay gapless per organisation under concurrent load.
 */
describe('Production-readiness audit', () => {
  let ctx: TestContext;
  let storage: MemoryStorage;
  let a: TestOrg;
  let b: TestOrg;
  let execA: TestUser;
  let accountsA: TestUser;
  let accountsB: TestUser;
  const ids: Record<string, string> = {};

  async function issuedInvoice(org: TestOrg, accounts: TestUser, customerId: string) {
    const draft = await ctx
      .http()
      .post('/api/v1/tax-invoices')
      .set(accounts.headers)
      .send({
        customerId,
        items: [
          { description: 'Service', unitPrice: '1000', gstRate: '18', quantity: '1', hsnCode: '998719' },
        ],
      })
      .expect(201);
    return ctx.http().post(`/api/v1/tax-invoices/${draft.body.id}/issue`).set(accounts.headers).send({});
  }

  beforeAll(async () => {
    storage = new MemoryStorage();
    ctx = await createTestApp((builder) =>
      builder
        .overrideProvider(ObjectStorage)
        .useValue(storage)
        .overrideProvider(EmailTransport)
        .useValue(new FakeEmail()),
    );
    await resetDatabase(ctx.db);
    a = await createOrg(ctx, 'Org A');
    b = await createOrg(ctx, 'Org B');
    await configureGst(ctx, a);
    await configureGst(ctx, b);
    execA = await addMember(ctx, a, ['sales_executive']);
    accountsA = await addMember(ctx, a, ['accounts']);
    accountsB = await addMember(ctx, b, ['accounts']);

    // One of each kind of record in organisation A.
    const lead = await ctx
      .http()
      .post('/api/v1/leads')
      .set(execA.headers)
      .send({ contactName: 'Audit Lead', mobile: '9811122233' })
      .expect(201);
    ids.lead = lead.body.id;
    const customer = await ctx
      .http()
      .post('/api/v1/customers')
      .set(a.admin.headers)
      .send({ name: 'Audit Customer', stateCode: '27', email: 'audit@customer.test', mobile: '9811122244' })
      .expect(201);
    ids.customer = customer.body.id;
    const product = await ctx
      .http()
      .post('/api/v1/products')
      .set(a.admin.headers)
      .send({ sku: 'AUD-1', name: 'Audit Product', sellingPrice: '1000', gstRate: '18', hsnCode: '95069110' })
      .expect(201);
    ids.product = product.body.id;
    const quotation = await ctx
      .http()
      .post('/api/v1/quotations')
      .set(a.admin.headers)
      .send({ customerId: ids.customer, items: [{ productId: ids.product, quantity: '1' }] })
      .expect(201);
    ids.quotation = quotation.body.id;
    const invoice = await issuedInvoice(a, accountsA, ids.customer);
    expect(invoice.status).toBe(200);
    ids.invoice = invoice.body.id;
    const payment = await ctx
      .http()
      .post('/api/v1/payments')
      .set(accountsA.headers)
      .send({
        taxInvoiceId: ids.invoice,
        amount: '100',
        paidOn: invoice.body.invoiceDate.slice(0, 10),
        method: 'upi',
        reference: 'UPI-A1',
      })
      .expect(201);
    ids.payment = payment.body.id;
    const followUp = await ctx
      .http()
      .post('/api/v1/follow-ups')
      .set(execA.headers)
      .send({ leadId: ids.lead, dueAt: new Date(Date.now() + 3_600_000).toISOString(), channel: 'call' })
      .expect(201);
    ids.followUp = followUp.body.id;
    const mail = await ctx
      .http()
      .post('/api/v1/emails')
      .set(a.admin.headers)
      .send({ to: ['x@a.test'], subject: 'Hi', text: 'Hello' })
      .expect(201);
    ids.email = mail.body.id;
    const campaign = await ctx
      .http()
      .post('/api/v1/qr-campaigns')
      .set(a.admin.headers)
      .send({ name: 'Audit Campaign', channel: 'exhibition' })
      .expect(201);
    ids.campaign = campaign.body.id;
    const file = await ctx
      .http()
      .post(`/api/v1/products/${ids.product}/files`)
      .set(a.admin.headers)
      .field('kind', 'image')
      .attach('file', PNG, 'photo.png')
      .expect(201);
    ids.file = file.body.id;
    const account = await ctx
      .http()
      .put('/api/v1/whatsapp/account')
      .set(a.admin.headers)
      .send({
        wabaId: '5550004',
        phoneNumberId: '1234567894',
        accessToken: 'EAAG-audit-token-0000001',
        appSecret: APP_SECRET,
        webhookVerifyToken: 'audit-verify-token-01',
      })
      .expect(200);
    ids.whatsappAccount = account.body.id;
    const conversation = await ctx.db.whatsappConversation.create({
      data: {
        organizationId: a.organizationId,
        whatsappAccountId: account.body.id,
        contactWaId: '919811122233',
        assignedToId: execA.userId,
      },
    });
    ids.conversation = conversation.id;
  });

  afterAll(() => ctx.close());

  /** A request with the HTTP method chosen at run time (get, post, patch, put or delete). */
  function call(method: string, path: string) {
    const http = ctx.http() as unknown as Record<string, (target: string) => import('supertest').Test>;
    return http[method](path);
  }

  function protectedRoutes() {
    const scanner = new MetadataScanner();
    const reflector = new Reflector();
    const routes: { method: string; path: string }[] = [];
    for (const module of ctx.app.get(ModulesContainer).values()) {
      for (const wrapper of module.controllers.values()) {
        const instance = wrapper.instance as Record<string, unknown> | undefined;
        if (!instance || !wrapper.metatype) continue;
        const base = String(Reflect.getMetadata('path', wrapper.metatype) ?? '');
        for (const name of scanner.getAllMethodNames(Object.getPrototypeOf(instance))) {
          const handler = instance[name] as (...args: unknown[]) => unknown;
          const method = Reflect.getMetadata('method', handler) as RequestMethod | undefined;
          if (method === undefined) continue;
          const policy = reflector.getAllAndOverride<AccessPolicy>(ACCESS_POLICY, [
            handler,
            wrapper.metatype,
          ]);
          if (policy?.kind === 'public') continue;
          const sub = String(Reflect.getMetadata('path', handler) ?? '');
          const path = `/api/v1/${[base, sub].filter((p) => p && p !== '/').join('/')}`
            .replace(/\/+/g, '/')
            .replace(/:[A-Za-z]+/g, '018f0000-0000-7000-8000-000000000000');
          routes.push({ method: RequestMethod[method].toLowerCase(), path });
        }
      }
    }
    return routes;
  }

  it('refuses every protected route without a token, with a forged token and with an expired token', async () => {
    const { privateKey: foreignKey } = await generateKeyPair('RS256');
    const forged = await new SignJWT({ token_use: 'access', client_id: TEST_CLIENT_ID })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setSubject(a.admin.sub)
      .setIssuer(TEST_ISSUER)
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(foreignKey);
    const expired = await ctx.signAccessToken(a.admin.sub, { exp: Math.floor(Date.now() / 1000) - 60 });
    const routes = protectedRoutes();
    expect(routes.length).toBeGreaterThan(170);
    const wrong: string[] = [];
    for (const route of routes) {
      for (const token of [undefined, forged, expired]) {
        const request = call(route.method, route.path).set(client());
        if (token) request.set('Authorization', `Bearer ${token}`);
        const response = await request;
        if (response.status !== 401)
          wrong.push(
            `${route.method.toUpperCase()} ${route.path} (${token ? 'bad token' : 'no token'}): ${response.status}`,
          );
      }
    }
    expect(wrong).toEqual([]);
  });

  it('keeps every record inside its organisation (reads and writes from another tenant get 404)', async () => {
    const reads = [
      `/api/v1/leads/${ids.lead}`,
      `/api/v1/leads/${ids.lead}/activities`,
      `/api/v1/customers/${ids.customer}`,
      `/api/v1/products/${ids.product}`,
      `/api/v1/products/${ids.product}/files/${ids.file}/content`,
      `/api/v1/quotations/${ids.quotation}`,
      `/api/v1/quotations/${ids.quotation}/pdf`,
      `/api/v1/tax-invoices/${ids.invoice}`,
      `/api/v1/tax-invoices/${ids.invoice}/pdf`,
      `/api/v1/tax-invoices/${ids.invoice}/reminders`,
      `/api/v1/payments/${ids.payment}`,
      `/api/v1/follow-ups/${ids.followUp}`,
      `/api/v1/emails/${ids.email}`,
      `/api/v1/qr-campaigns/${ids.campaign}`,
      `/api/v1/whatsapp/conversations/${ids.conversation}`,
      `/api/v1/whatsapp/conversations/${ids.conversation}/messages`,
    ];
    const leaks: string[] = [];
    for (const path of reads) {
      const response = await ctx.http().get(path).set(b.admin.headers).set(client());
      if (response.status !== 404) leaks.push(`GET ${path}: ${response.status}`);
    }
    const writes: [string, string, Record<string, unknown>][] = [
      ['patch', `/api/v1/leads/${ids.lead}`, { contactName: 'Hijacked' }],
      ['post', `/api/v1/leads/${ids.lead}/assign`, { userId: b.admin.userId }],
      ['patch', `/api/v1/customers/${ids.customer}`, { name: 'Hijacked' }],
      ['delete', `/api/v1/products/${ids.product}`, {}],
      ['post', `/api/v1/quotations/${ids.quotation}/send`, {}],
      ['post', `/api/v1/tax-invoices/${ids.invoice}/cancel`, { reason: 'Hijacking attempt' }],
      ['post', `/api/v1/tax-invoices/${ids.invoice}/reminders`, { channel: 'email' }],
      ['post', `/api/v1/payments/${ids.payment}/void`, { reason: 'Hijacking attempt' }],
      ['patch', `/api/v1/whatsapp/conversations/${ids.conversation}`, { assignedToId: b.admin.userId }],
    ];
    for (const [method, path, body] of writes) {
      const response = await call(method, path).set(b.admin.headers).set(client()).send(body);
      if (response.status !== 404) leaks.push(`${method.toUpperCase()} ${path}: ${response.status}`);
    }
    // Using another tenant's ids inside a request body is refused too.
    const payment = await ctx.http().post('/api/v1/payments').set(accountsB.headers).send({
      taxInvoiceId: ids.invoice,
      amount: '1',
      paidOn: '2026-11-28',
      method: 'upi',
      reference: 'X-1',
    });
    if (payment.status !== 404) leaks.push(`POST /payments with A's invoice: ${payment.status}`);
    const quotation = await ctx
      .http()
      .post('/api/v1/quotations')
      .set(b.admin.headers)
      .send({ customerId: ids.customer, items: [{ productId: ids.product, quantity: '1' }] });
    if (quotation.status !== 404) leaks.push(`POST /quotations with A's customer: ${quotation.status}`);
    expect(leaks).toEqual([]);
    const unchanged = await ctx.db.lead.findUniqueOrThrow({ where: { id: ids.lead } });
    expect(unchanged.contactName).toBe('Audit Lead');
  });

  it('enforces roles: executives cannot administer, issue invoices, record payments or upload files', async () => {
    const forbidden: [string, string, Record<string, unknown>][] = [
      ['post', '/api/v1/users', { email: 'x@a.test', name: 'X', roleIds: [] }],
      ['patch', '/api/v1/settings/company', { legalName: 'X' }],
      ['post', `/api/v1/tax-invoices/${ids.invoice}/cancel`, { reason: 'not allowed here' }],
      [
        'post',
        '/api/v1/payments',
        { taxInvoiceId: ids.invoice, amount: '1', paidOn: '2026-11-28', method: 'upi', reference: 'X' },
      ],
      ['put', '/api/v1/whatsapp/account', {}],
      ['get', '/api/v1/reports/gst-summary', {}],
      ['get', '/api/v1/audit-logs', {}],
      ['get', '/api/v1/emails', {}],
      ['post', `/api/v1/tax-invoices/${ids.invoice}/reminders`, { channel: 'email' }],
    ];
    const allowed: string[] = [];
    for (const [method, path, body] of forbidden) {
      const response = await call(method, path).set(execA.headers).set(client()).send(body);
      if (response.status !== 403) allowed.push(`${method.toUpperCase()} ${path}: ${response.status}`);
    }
    const upload = await ctx
      .http()
      .post(`/api/v1/products/${ids.product}/files`)
      .set(execA.headers)
      .field('kind', 'image')
      .attach('file', PNG, 'photo.png');
    if (upload.status !== 403) allowed.push(`upload as executive: ${upload.status}`);
    const transfer = await ctx
      .http()
      .post(`/api/v1/leads/${ids.lead}/transfer`)
      .set(accountsA.headers)
      .send({ toUserId: execA.userId, reason: 'test reason' });
    if (transfer.status !== 403) allowed.push(`transfer as accounts: ${transfer.status}`);
    expect(allowed).toEqual([]);
  });

  it('stores uploads in the bucket only, serves them to the owner and deletes the object with the file', async () => {
    const row = await ctx.db.storedFile.findFirstOrThrow({
      where: { organizationId: a.organizationId, purpose: 'product_image' },
    });
    expect(row.content).toBeNull();
    expect(row.storageKey).toMatch(new RegExp(`^${a.organizationId}/product_image/`));
    expect(storage.objects.get(row.storageKey!)).toEqual(PNG);
    const download = await ctx
      .http()
      .get(`/api/v1/products/${ids.product}/files/${ids.file}/content`)
      .set(execA.headers)
      .buffer(true)
      .expect(200);
    expect(Buffer.from(download.body)).toEqual(PNG);
    // The quotation PDF embeds the product image read from the bucket.
    const pdf = await ctx
      .http()
      .get(`/api/v1/quotations/${ids.quotation}/pdf`)
      .set(a.admin.headers)
      .buffer(true)
      .expect(200);
    expect(Buffer.from(pdf.body).subarray(0, 5).toString()).toBe('%PDF-');
    // Logo replacement removes the old object.
    const logo = async () =>
      ctx
        .http()
        .post('/api/v1/settings/company/logo')
        .set(a.admin.headers)
        .attach('file', PNG, 'logo.png')
        .expect(201);
    await logo();
    const firstLogo = await ctx.db.storedFile.findFirstOrThrow({
      where: { organizationId: a.organizationId, purpose: 'company_logo' },
    });
    await logo();
    expect(storage.objects.has(firstLogo.storageKey!)).toBe(false);
    await ctx
      .http()
      .delete(`/api/v1/products/${ids.product}/files/${ids.file}`)
      .set(a.admin.headers)
      .expect(204);
    expect(storage.objects.has(row.storageKey!)).toBe(false);
  });

  it('never lets an image the PDF engine cannot draw break documents', async () => {
    // Passes the type check, cannot be decoded: accepted as a product photo, skipped in PDFs.
    await ctx
      .http()
      .post(`/api/v1/products/${ids.product}/files`)
      .set(a.admin.headers)
      .field('kind', 'image')
      .attach('file', CORRUPT_PNG, 'broken.png')
      .expect(201);
    const pdf = await ctx
      .http()
      .get(`/api/v1/quotations/${ids.quotation}/pdf`)
      .set(a.admin.headers)
      .buffer(true)
      .expect(200);
    expect(Buffer.from(pdf.body).subarray(0, 5).toString()).toBe('%PDF-');
    // A logo exists to be printed: refused with an explanation.
    const logo = await ctx
      .http()
      .post('/api/v1/settings/company/logo')
      .set(a.admin.headers)
      .attach('file', CORRUPT_PNG, 'logo.png')
      .expect(422);
    expect(logo.body.error).toBe('UNPRINTABLE_IMAGE');
  });

  it('answers invalid input with 4xx, never with a server error', async () => {
    const cases: [string, string, unknown, number[]][] = [
      ['get', '/api/v1/leads/not-a-uuid', undefined, [400]],
      ['get', `/api/v1/leads?q=${encodeURIComponent("' OR 1=1; DROP TABLE leads; --")}`, undefined, [200]],
      ['get', '/api/v1/leads?sort=passwordHash', undefined, [400]],
      ['get', '/api/v1/leads?pageSize=100000', undefined, [400]],
      ['post', '/api/v1/leads', { contactName: '', mobile: 'abc' }, [400]],
      [
        'post',
        '/api/v1/leads',
        { contactName: 'X', mobile: '9811122233', __proto__: { isAdmin: true } },
        [409],
      ],
      ['post', '/api/v1/customers', { name: 'Bad GSTIN', gstin: '27AAPFD1234K1ZC' }, [400]],
      [
        'post',
        '/api/v1/quotations',
        { customerId: ids.customer, items: [{ productId: ids.product, quantity: '-1' }] },
        [400],
      ],
      [
        'post',
        '/api/v1/quotations',
        {
          customerId: ids.customer,
          items: [{ description: 'X', unitPrice: '1e5', gstRate: '18', quantity: '1' }],
        },
        [400],
      ],
      [
        'post',
        '/api/v1/quotations',
        {
          customerId: ids.customer,
          items: [{ description: 'X', unitPrice: '10.555', gstRate: '18', quantity: '1' }],
        },
        [400],
      ],
      [
        'post',
        '/api/v1/quotations',
        {
          customerId: ids.customer,
          items: [{ description: 'X', unitPrice: '100', gstRate: '19', quantity: '1' }],
        },
        [400],
      ],
      ['post', '/api/v1/quotations', { customerId: ids.customer, items: [] }, [400]],
      [
        'post',
        '/api/v1/payments',
        { taxInvoiceId: ids.invoice, amount: '0', paidOn: '2026-11-28', method: 'upi', reference: 'X' },
        [400],
      ],
      [
        'post',
        '/api/v1/payments',
        { taxInvoiceId: ids.invoice, amount: '-5', paidOn: '2026-11-28', method: 'upi', reference: 'X' },
        [400],
      ],
      [
        'post',
        '/api/v1/payments',
        { taxInvoiceId: ids.invoice, amount: '5', paidOn: 'yesterday', method: 'upi', reference: 'X' },
        [400],
      ],
      ['post', '/api/v1/leads', { contactName: 'x'.repeat(5000), mobile: '9811122299' }, [400]],
      [
        'post',
        '/api/v1/leads',
        { contactName: 'Huge', mobile: '9811122298', notes: 'y'.repeat(2_000_000) },
        [400, 413],
      ],
    ];
    const problems: string[] = [];
    for (const [method, path, body, expected] of cases) {
      const request = call(method, path).set(a.admin.headers).set(client());
      const response = await (body === undefined ? request : request.send(body as object));
      if (!expected.includes(response.status)) {
        problems.push(
          `${method.toUpperCase()} ${path.slice(0, 60)}: ${response.status} ${JSON.stringify(response.body).slice(0, 120)}`,
        );
      }
    }
    expect(problems).toEqual([]);
  });

  it('rejects forged, unknown and malformed WhatsApp webhook deliveries and ignores unknown statuses', async () => {
    const url = `/api/v1/webhooks/whatsapp/${ids.whatsappAccount}`;
    const sign = (raw: string) => `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`;
    const post = (path: string, raw: string, signature?: string) => {
      const request = ctx.http().post(path).set('Content-Type', 'application/json').set(client());
      if (signature) request.set('X-Hub-Signature-256', signature);
      return request.send(raw);
    };
    const valid = JSON.stringify({
      entry: [
        { changes: [{ value: { statuses: [{ id: 'wamid.unknown', status: 'read', timestamp: '1' }] } }] },
      ],
    });
    await post(url, valid).expect(401);
    await post(url, valid, 'sha256=00').expect(401);
    await post(url, valid, sign(`${valid} `)).expect(401);
    await post('/api/v1/webhooks/whatsapp/018f0000-0000-7000-8000-000000000000', valid, sign(valid)).expect(
      401,
    );
    await post(url, valid, sign(valid)).expect(200);
    expect(await ctx.db.whatsappMessage.count({ where: { wamid: 'wamid.unknown' } })).toBe(0);
    const again = await post(url, valid, sign(valid)).expect(200);
    expect(again.body).toEqual({ received: true, duplicate: true });
    await ctx
      .http()
      .post(url)
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', sign('{"entry": [}'))
      .send('{"entry": [}')
      .expect((r) => expect([400, 422]).toContain(r.status));
    await ctx
      .http()
      .get(`${url}?hub.mode=subscribe&hub.verify_token=wrong-token-123456&hub.challenge=1`)
      .expect(403);
  });

  it('numbers invoices gaplessly per organisation while both issue at the same time', async () => {
    const customerB = await ctx
      .http()
      .post('/api/v1/customers')
      .set(b.admin.headers)
      .send({ name: 'B Customer', stateCode: '27' })
      .expect(201);
    const results = await Promise.all([
      ...Array.from({ length: 8 }, () => issuedInvoice(a, accountsA, ids.customer)),
      ...Array.from({ length: 8 }, () => issuedInvoice(b, accountsB, customerB.body.id)),
    ]);
    expect(results.every((r) => r.status === 200)).toBe(true);
    const numbers = (org: TestOrg) =>
      ctx.db.taxInvoice
        .findMany({
          where: { organizationId: org.organizationId, status: 'issued' },
          select: { invoiceNumber: true },
        })
        .then((rows) => rows.map((r) => Number(r.invoiceNumber!.split('/').pop())).sort((x, y) => x - y));
    expect(await numbers(a)).toEqual(Array.from({ length: 9 }, (_, i) => i + 1));
    expect(await numbers(b)).toEqual(Array.from({ length: 8 }, (_, i) => i + 1));
  });

  it('rate-limits each signed-in user separately, even when everyone shares one address', async () => {
    // Every page the web server renders reaches the API from the same place (or one office IP).
    const office = { 'X-Forwarded-For': '203.0.113.50' };
    const busy = await addMember(ctx, a, ['sales_executive']);
    const colleague = await addMember(ctx, a, ['sales_executive']);
    const statuses: number[] = [];
    for (let i = 0; i < 121; i++) {
      statuses.push((await ctx.http().get('/api/v1/auth/session').set(busy.headers).set(office)).status);
    }
    expect(statuses.slice(0, 120).every((status) => status === 200)).toBe(true);
    expect(statuses[120]).toBe(429);
    await ctx.http().get('/api/v1/auth/session').set(colleague.headers).set(office).expect(200);
    await ctx.http().get('/api/v1/auth/session').set(accountsB.headers).set(office).expect(200);
  });

  it('counts anonymous callers by the address the trusted proxy saw, not by what they wrote in front of it', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const response = await ctx
        .http()
        .post('/api/v1/auth/refresh')
        .set({ 'X-Forwarded-For': `192.0.2.${i + 1}, 198.51.100.77` })
        .send({});
      statuses.push(response.status);
    }
    expect(statuses.slice(0, 10)).not.toContain(429);
    expect(statuses[10]).toBe(429);
  });
});
