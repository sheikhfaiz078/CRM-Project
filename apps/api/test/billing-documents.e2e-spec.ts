/**
 * Products (attributes, categories, images, documents), quotation → proforma → GST tax invoice
 * without re-entering data, payments, credit and debit notes, branded PDFs and sending them by
 * e-mail and WhatsApp. Runs against real PostgreSQL with a stand-in for Meta and Amazon SES.
 */
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { EmailTransport, type OutgoingEmail } from '../src/modules/email/email-transport';
import {
  addMember,
  configureGst,
  createOrg,
  resetDatabase,
  type TestOrg,
  type TestUser,
} from './support/fixtures';
import { createTestApp, type TestContext } from './support/test-app';

/** 1x1 PNG and a minimal PDF: real file signatures, as the API detects types from content. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const HTML = Buffer.from('<html><script>alert(1)</script></html>');
const META_TOKEN = 'EAAG-test-access-token-123';

async function startFakeMeta() {
  const requests: { path: string; contentType?: string; body: unknown }[] = [];
  let counter = 0;
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks);
      const path = (req.url ?? '').replace(/^\/v[\d.]+\//, '');
      const contentType = req.headers['content-type'];
      const isJson = contentType?.includes('application/json');
      requests.push({
        path,
        contentType,
        body: isJson && raw.length ? JSON.parse(raw.toString()) : raw.toString('latin1'),
      });
      const json = (status: number, body: unknown) =>
        res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
      if (req.headers.authorization !== `Bearer ${META_TOKEN}`)
        return json(401, { error: { code: 190, message: 'bad token' } });
      if (path.startsWith('5550001/message_templates')) {
        return json(200, {
          data: [
            {
              id: 't1',
              name: 'invoice_pdf',
              language: 'en',
              status: 'APPROVED',
              category: 'UTILITY',
              components: [
                { type: 'HEADER', format: 'DOCUMENT' },
                { type: 'BODY', text: 'Your document {{1}}' },
              ],
            },
            {
              id: 't2',
              name: 'plain_update',
              language: 'en',
              status: 'APPROVED',
              category: 'UTILITY',
              components: [{ type: 'BODY', text: 'Hello' }],
            },
          ],
        });
      }
      if (path === '1234567890/media') return json(200, { id: `media-${++counter}` });
      if (path === '1234567890/messages') return json(200, { messages: [{ id: `wamid.DOC${++counter}` }] });
      return json(404, { error: { code: 100, message: 'Unknown path' } });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

class FakeEmail extends EmailTransport {
  configured = true;
  readonly sent: OutgoingEmail[] = [];
  async send(email: OutgoingEmail): Promise<string> {
    this.sent.push(email);
    return `ses-${this.sent.length}`;
  }
}

describe('Products, quotations, proforma and GST tax invoices end to end', () => {
  let ctx: TestContext;
  let meta: Awaited<ReturnType<typeof startFakeMeta>>;
  let org: TestOrg;
  let manager: TestUser;
  let exec: TestUser;
  let accounts: TestUser;
  let productId: string;
  let cardioId: string;
  let localCustomer: string;
  let remoteCustomer: string;
  let quotationId: string;
  let proformaId: string;
  let invoiceId: string;
  let treadmillLine: string;
  let chargeLine: string;
  const email = new FakeEmail();
  const pdfOf = (response: { headers: Record<string, string>; body: Buffer }) => {
    expect(response.headers['content-type']).toMatch(/^application\/pdf/);
    expect(response.body.subarray(0, 5).toString()).toBe('%PDF-');
    return response.body;
  };
  /** Collects a binary response body (supertest parses only text and JSON by itself). */
  const binary = (res: unknown, done: (error: Error | null, body: Buffer) => void) => {
    const stream = res as IncomingMessage;
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
    stream.on('end', () => done(null, Buffer.concat(chunks)));
  };

  beforeAll(async () => {
    meta = await startFakeMeta();
    ctx = await createTestApp((builder) => builder.overrideProvider(EmailTransport).useValue(email), {
      WHATSAPP_GRAPH_BASE_URL: meta.url,
    });
    await resetDatabase(ctx.db);
    org = await createOrg(ctx, 'Billing Fitness');
    await configureGst(ctx, org, '27');
    manager = await addMember(ctx, org, ['sales_manager']);
    exec = await addMember(ctx, org, ['sales_executive']);
    accounts = await addMember(ctx, org, ['accounts']);
    localCustomer = (
      await ctx
        .http()
        .post('/api/v1/customers')
        .set(org.admin.headers)
        .send({ name: 'Pune Fitness', stateCode: '27', email: 'buyer@pune.test', mobile: '9876500001' })
        .expect(201)
    ).body.id;
    remoteCustomer = (
      await ctx
        .http()
        .post('/api/v1/customers')
        .set(org.admin.headers)
        .send({
          name: 'Bengaluru Gyms',
          addresses: [{ type: 'billing', line1: '1 MG Road', city: 'Bengaluru', stateCode: '29' }],
        })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await ctx.close();
    await meta.close();
  });

  describe('company set-up', () => {
    it('passes the GST readiness check and stores a logo checked by its content', async () => {
      await ctx
        .http()
        .patch('/api/v1/settings/company')
        .set(org.admin.headers)
        .send({ signatoryName: 'Asha Rao', brandColor: '#0f766e' })
        .expect(200);
      const readiness = await ctx
        .http()
        .get('/api/v1/settings/gst-readiness')
        .set(org.admin.headers)
        .expect(200);
      expect(readiness.body.ready).toBe(true);
      const keys = readiness.body.checks.map((check: { key: string }) => check.key);
      expect(keys).toEqual(
        expect.arrayContaining(['gstin', 'address', 'invoice_prefix', 'credit_note_prefix', 'e_invoice']),
      );

      const rejected = await ctx
        .http()
        .post('/api/v1/settings/company/logo')
        .set(org.admin.headers)
        .attach('file', HTML, { filename: 'logo.png', contentType: 'image/png' })
        .expect(422);
      expect(rejected.body.error).toBe('UNSUPPORTED_FILE_TYPE');
      await ctx
        .http()
        .post('/api/v1/settings/company/logo')
        .set(org.admin.headers)
        .attach('file', PNG, { filename: 'Logo Final.png', contentType: 'image/png' })
        .expect(201);
      const logo = await ctx
        .http()
        .get('/api/v1/settings/company/logo')
        .set(exec.headers)
        .buffer(true)
        .parse(binary)
        .expect(200);
      expect(logo.headers['content-type']).toBe('image/png');
      expect(logo.headers['x-content-type-options']).toBe('nosniff');
      expect(Buffer.compare(logo.body as Buffer, PNG)).toBe(0);
    });
  });

  describe('product management', () => {
    it('defines custom attributes and category trees', async () => {
      await ctx
        .http()
        .post('/api/v1/product-attributes')
        .set(org.admin.headers)
        .send({ key: 'colour', label: 'Colour', type: 'select', options: ['Black', 'Silver'] })
        .expect(201);
      await ctx
        .http()
        .post('/api/v1/product-attributes')
        .set(org.admin.headers)
        .send({ key: 'warranty_months', label: 'Warranty', type: 'number', unit: 'months', isRequired: true })
        .expect(201);
      await ctx
        .http()
        .post('/api/v1/product-attributes')
        .set(org.admin.headers)
        .send({ key: 'colour', label: 'Again', type: 'text' })
        .expect(409);
      cardioId = (
        await ctx
          .http()
          .post('/api/v1/product-categories')
          .set(org.admin.headers)
          .send({ name: 'Cardio' })
          .expect(201)
      ).body.id;
      await ctx
        .http()
        .post('/api/v1/product-categories')
        .set(org.admin.headers)
        .send({ name: 'Treadmills', parentId: cardioId })
        .expect(201);
    });

    it('creates a product with code, GST unit, rate, HSN and validated attributes', async () => {
      const categories = await ctx
        .http()
        .get('/api/v1/product-categories')
        .set(org.admin.headers)
        .expect(200);
      const treadmills = categories.body.find((c: { name: string }) => c.name === 'Treadmills');
      const base = {
        sku: 'TM-900',
        productCode: 'MX-T9',
        name: 'Commercial Treadmill T9',
        categoryId: treadmills.id,
        unit: 'nos',
        sellingPrice: '185000',
        gstRate: '18',
        hsnCode: '95069110',
      };
      const missing = await ctx.http().post('/api/v1/products').set(org.admin.headers).send(base).expect(422);
      expect(missing.body).toMatchObject({ error: 'INVALID_ATTRIBUTES' });
      expect(missing.body.details).toEqual([
        { path: 'customAttributes.warranty_months', message: 'is required' },
      ]);
      await ctx
        .http()
        .post('/api/v1/products')
        .set(org.admin.headers)
        .send({ ...base, customAttributes: { warranty_months: 24, colour: 'Gold' } })
        .expect(422);
      await ctx
        .http()
        .post('/api/v1/products')
        .set(org.admin.headers)
        .send({ ...base, gstRate: '14', customAttributes: { warranty_months: 24 } })
        .expect(400);
      const created = await ctx
        .http()
        .post('/api/v1/products')
        .set(org.admin.headers)
        .send({ ...base, customAttributes: { warranty_months: '24', colour: 'Black' } })
        .expect(201);
      productId = created.body.id;
      expect(created.body).toMatchObject({
        unit: 'NOS',
        productCode: 'MX-T9',
        customAttributes: { warranty_months: 24, colour: 'Black' },
      });
      const duplicate = await ctx
        .http()
        .post('/api/v1/products')
        .set(org.admin.headers)
        .send({ ...base, sku: 'TM-901', customAttributes: { warranty_months: 12 } })
        .expect(409);
      expect(duplicate.body.error).toBe('DUPLICATE_PRODUCT_CODE');
    });

    it('searches by product code, parent category, GST rate and attributes', async () => {
      const find = async (query: Record<string, string>) =>
        (await ctx.http().get('/api/v1/products').query(query).set(exec.headers).expect(200)).body.data.map(
          (p: { id: string }) => p.id,
        );
      expect(await find({ q: 'MX-T9' })).toEqual([productId]);
      expect(await find({ categoryId: cardioId })).toEqual([productId]);
      expect(await find({ categoryId: cardioId, includeSubcategories: 'false' })).toEqual([]);
      expect(await find({ gstRate: '18', hsnCode: '9506' })).toEqual([productId]);
      expect(await find({ attributes: 'colour:Black,warranty_months:24' })).toEqual([productId]);
      expect(await find({ attributes: 'colour:Silver' })).toEqual([]);
      await ctx.http().get('/api/v1/products').query({ attributes: 'nope:1' }).set(exec.headers).expect(422);
    });

    it('stores images and PDF documents, detected by content, and orders the main image', async () => {
      const upload = (file: Buffer, kind: string, filename: string, contentType: string) =>
        ctx
          .http()
          .post(`/api/v1/products/${productId}/files`)
          .set(org.admin.headers)
          .field('kind', kind)
          .field('title', `${kind} ${filename}`)
          .attach('file', file, { filename, contentType });
      expect((await upload(HTML, 'image', 'photo.png', 'image/png').expect(422)).body.error).toBe(
        'UNSUPPORTED_FILE_TYPE',
      );
      expect((await upload(PNG, 'document', 'brochure.pdf', 'application/pdf').expect(422)).body.error).toBe(
        'UNSUPPORTED_FILE_TYPE',
      );
      await ctx
        .http()
        .post(`/api/v1/products/${productId}/files`)
        .set(exec.headers)
        .field('kind', 'image')
        .attach('file', PNG, { filename: 'x.png', contentType: 'image/png' })
        .expect(403);
      const first = (await upload(PNG, 'image', 'front.png', 'image/png').expect(201)).body;
      const second = (await upload(PNG, 'image', 'side.png', 'image/png').expect(201)).body;
      const brochure = (
        await upload(PDF, 'document', '../../Brochure 2026.pdf', 'application/pdf').expect(201)
      ).body;
      expect(brochure.file).toMatchObject({
        fileName: 'Brochure-2026.pdf',
        contentType: 'application/pdf',
        byteSize: PDF.length,
      });

      const content = await ctx
        .http()
        .get(`/api/v1/products/${productId}/files/${brochure.id}/content`)
        .set(exec.headers)
        .buffer(true)
        .parse(binary)
        .expect(200);
      expect(Buffer.compare(content.body as Buffer, PDF)).toBe(0);
      expect(content.headers['x-content-type-options']).toBe('nosniff');

      await ctx
        .http()
        .patch(`/api/v1/products/${productId}/files/${second.id}`)
        .set(org.admin.headers)
        .send({ sortOrder: 0 })
        .expect(200);
      const list = await ctx
        .http()
        .get('/api/v1/products')
        .query({ q: 'MX-T9' })
        .set(exec.headers)
        .expect(200);
      expect(list.body.data[0].imageId).toBe(second.id);
      await ctx
        .http()
        .delete(`/api/v1/products/${productId}/files/${first.id}`)
        .set(org.admin.headers)
        .expect(204);
      const detail = await ctx.http().get(`/api/v1/products/${productId}`).set(exec.headers).expect(200);
      expect(detail.body.files.map((f: { id: string; sortOrder: number }) => [f.id, f.sortOrder])).toEqual([
        [second.id, 0],
        [brochure.id, 0],
      ]);
    });
  });

  describe('quotation to tax invoice', () => {
    it('builds a quotation with server-side GST and a branded PDF', async () => {
      const created = await ctx
        .http()
        .post('/api/v1/quotations')
        .set(manager.headers)
        .send({
          customerId: localCustomer,
          items: [
            { productId, quantity: '2' },
            {
              itemType: 'charge',
              description: 'Installation',
              unitPrice: '5000',
              gstRate: '18',
              quantity: '1',
              hsnCode: '998729',
            },
          ],
          terms: 'Delivery in 2 weeks.',
        })
        .expect(201);
      quotationId = created.body.id;
      expect(created.body).toMatchObject({
        status: 'draft',
        supplyType: 'intra',
        taxableTotal: '375000',
        cgstTotal: '33750',
        sgstTotal: '33750',
        igstTotal: '0',
        grandTotal: '442500',
      });
      pdfOf(
        await ctx
          .http()
          .get(`/api/v1/quotations/${quotationId}/pdf`)
          .set(manager.headers)
          .buffer(true)
          .parse(binary)
          .expect(200),
      );
      // Executives only see their own quotations, also as PDF.
      await ctx.http().get(`/api/v1/quotations/${quotationId}/pdf`).set(exec.headers).expect(404);
    });

    it('e-mails the quotation with the PDF attached and marks it sent', async () => {
      await ctx
        .http()
        .post('/api/v1/emails/documents')
        .set(manager.headers)
        .send({ documentType: 'quotation', documentId: quotationId, message: 'As discussed.' })
        .expect(201);
      const sent = email.sent.at(-1)!;
      expect(sent.to).toEqual(['buyer@pune.test']);
      // The logo is shown inside the branded HTML (inline); the PDF is the only real attachment.
      const files = sent.attachments!.filter((file) => !file.contentId);
      expect(files).toHaveLength(1);
      expect(files[0].fileName).toMatch(/^Quotation-QT-\d{2}-\d{2}-0001\.pdf$/);
      expect(files[0].content.subarray(0, 5).toString()).toBe('%PDF-');
      expect(sent.attachments!.find((file) => file.contentId)).toMatchObject({ contentId: 'company-logo' });
      expect(sent.html).toContain('src="cid:company-logo"');
      expect(sent.html).toContain('As discussed.');
      const quotation = await ctx
        .http()
        .get(`/api/v1/quotations/${quotationId}`)
        .set(manager.headers)
        .expect(200);
      expect(quotation.body.status).toBe('sent');
    });

    it('converts the accepted quotation into a proforma and takes an advance', async () => {
      await ctx.http().post(`/api/v1/quotations/${quotationId}/accept`).set(manager.headers).expect(200);
      const draft = await ctx
        .http()
        .post(`/api/v1/quotations/${quotationId}/convert-to-proforma`)
        .set(accounts.headers)
        .expect(201);
      proformaId = draft.body.id;
      expect(draft.body).toMatchObject({ customerId: localCustomer, grandTotal: '442500', status: 'draft' });
      expect(draft.body.items).toHaveLength(2);
      pdfOf(
        await ctx
          .http()
          .get(`/api/v1/proforma-invoices/${proformaId}/pdf`)
          .set(accounts.headers)
          .buffer(true)
          .parse(binary)
          .expect(200),
      );
      const issued = await ctx
        .http()
        .post(`/api/v1/proforma-invoices/${proformaId}/issue`)
        .set(accounts.headers)
        .send({})
        .expect(200);
      expect(issued.body.proformaNumber).toMatch(/^PI\/\d{2}-\d{2}\/0001$/);
      await ctx
        .http()
        .post('/api/v1/payments')
        .set(accounts.headers)
        .send({
          proformaInvoiceId: proformaId,
          amount: '50000',
          paidOn: issued.body.proformaDate.slice(0, 10),
          method: 'upi',
          reference: 'UTR123',
        })
        .expect(201);
    });

    it('creates and issues the tax invoice from the proforma with the advance applied', async () => {
      const preview = await ctx
        .http()
        .post('/api/v1/tax-invoices/preview')
        .set(accounts.headers)
        .send({ customerId: remoteCustomer, items: [{ productId, quantity: '1' }] })
        .expect(200);
      expect(preview.body).toMatchObject({
        supplyType: 'inter',
        totals: { igstTotal: '33300.00', grandTotal: '218300.00' },
      });

      const draft = await ctx
        .http()
        .post(`/api/v1/proforma-invoices/${proformaId}/convert-to-invoice`)
        .set(accounts.headers)
        .expect(201);
      invoiceId = draft.body.id;
      const issued = await ctx
        .http()
        .post(`/api/v1/tax-invoices/${invoiceId}/issue`)
        .set(accounts.headers)
        .send({})
        .expect(200);
      expect(issued.body).toMatchObject({
        invoiceNumber: expect.stringMatching(/^INV\/\d{2}-\d{2}\/0001$/),
        grandTotal: '442500',
        amountPaid: '50000',
        paymentStatus: 'partial',
        amountInWords: 'Four Lakh Forty Two Thousand Five Hundred Rupees Only',
      });
      treadmillLine = issued.body.items[0].id;
      chargeLine = issued.body.items[1].id;
      for (const copy of ['original', 'duplicate', 'triplicate']) {
        pdfOf(
          await ctx
            .http()
            .get(`/api/v1/tax-invoices/${invoiceId}/pdf?copy=${copy}`)
            .set(accounts.headers)
            .buffer(true)
            .parse(binary)
            .expect(200),
        );
      }
    });
  });

  describe('credit and debit notes', () => {
    let creditId: string;
    let debitId: string;

    it('issues a credit note for a returned unit at the line rate and reduces the balance', async () => {
      await ctx
        .http()
        .post('/api/v1/credit-notes')
        .set(accounts.headers)
        .send({
          taxInvoiceId: invoiceId,
          noteDate: '2020-01-01',
          reason: 'goods_returned',
          items: [{ invoiceItemId: treadmillLine, taxableValue: '1' }],
        })
        .expect(422)
        .expect((r) => expect(r.body.error).toBe('NOTE_DATE_BEFORE_INVOICE'));
      const credit = await ctx
        .http()
        .post('/api/v1/credit-notes')
        .set(accounts.headers)
        .send({
          taxInvoiceId: invoiceId,
          reason: 'goods_returned',
          reasonText: 'One treadmill returned unused',
          items: [{ invoiceItemId: treadmillLine, taxableValue: '185000', quantity: '1' }],
        })
        .expect(201);
      creditId = credit.body.id;
      expect(credit.body).toMatchObject({
        noteType: 'credit',
        noteNumber: expect.stringMatching(/^CN\/\d{2}-\d{2}\/0001$/),
        supplyType: 'intra',
        taxableTotal: '185000',
        cgstTotal: '16650',
        sgstTotal: '16650',
        igstTotal: '0',
        grandTotal: '218300',
        amountInWords: 'Two Lakh Eighteen Thousand Three Hundred Rupees Only',
      });
      const invoice = await ctx
        .http()
        .get(`/api/v1/tax-invoices/${invoiceId}`)
        .set(accounts.headers)
        .expect(200);
      expect(invoice.body).toMatchObject({
        creditTotal: '218300',
        netTotal: '224200.00',
        balanceDue: '174200.00',
        paymentStatus: 'partial',
      });
      pdfOf(
        await ctx
          .http()
          .get(`/api/v1/credit-notes/${creditId}/pdf`)
          .set(accounts.headers)
          .buffer(true)
          .parse(binary)
          .expect(200),
      );
    });

    it('never credits more than was billed', async () => {
      const over = await ctx
        .http()
        .post('/api/v1/credit-notes')
        .set(accounts.headers)
        .send({
          taxInvoiceId: invoiceId,
          reason: 'price_reduction',
          items: [{ invoiceItemId: treadmillLine, taxableValue: '185000.01' }],
        })
        .expect(422);
      expect(over.body.error).toBe('CREDIT_EXCEEDS_INVOICE');
      const quantity = await ctx
        .http()
        .post('/api/v1/credit-notes')
        .set(accounts.headers)
        .send({
          taxInvoiceId: invoiceId,
          reason: 'goods_returned',
          items: [{ invoiceItemId: treadmillLine, taxableValue: '1', quantity: '2' }],
        })
        .expect(422);
      expect(quantity.body.error).toBe('QUANTITY_EXCEEDS_INVOICE');
    });

    it('issues a debit note, then cancels it and restores the balance', async () => {
      const debit = await ctx
        .http()
        .post('/api/v1/debit-notes')
        .set(accounts.headers)
        .send({
          taxInvoiceId: invoiceId,
          reason: 'price_increase',
          items: [{ invoiceItemId: chargeLine, taxableValue: '1000' }],
        })
        .expect(201);
      debitId = debit.body.id;
      expect(debit.body).toMatchObject({
        noteNumber: expect.stringMatching(/^DN\/\d{2}-\d{2}\/0001$/),
        cgstTotal: '90',
        sgstTotal: '90',
        grandTotal: '1180',
      });
      let invoice = await ctx
        .http()
        .get(`/api/v1/tax-invoices/${invoiceId}`)
        .set(accounts.headers)
        .expect(200);
      expect(invoice.body).toMatchObject({ debitTotal: '1180', balanceDue: '175380.00' });

      const overpay = await ctx
        .http()
        .post('/api/v1/payments')
        .set(accounts.headers)
        .send({
          taxInvoiceId: invoiceId,
          amount: '175380.01',
          paidOn: invoice.body.invoiceDate.slice(0, 10),
          method: 'cash',
        })
        .expect(422);
      expect(overpay.body.error).toBe('OVERPAYMENT');

      await ctx
        .http()
        .post(`/api/v1/debit-notes/${debitId}/cancel`)
        .set(accounts.headers)
        .send({ reason: 'Raised by mistake' })
        .expect(201);
      invoice = await ctx.http().get(`/api/v1/tax-invoices/${invoiceId}`).set(accounts.headers).expect(200);
      expect(invoice.body).toMatchObject({ debitTotal: '0', balanceDue: '174200.00' });
      const again = await ctx
        .http()
        .post(`/api/v1/debit-notes/${debitId}/cancel`)
        .set(accounts.headers)
        .send({ reason: 'Twice' })
        .expect(409);
      expect(again.body.error).toBe('INVALID_STATUS');
    });

    it('keeps issued notes immutable in the database itself', async () => {
      await expect(
        ctx.db.gstNote.update({ where: { id: creditId }, data: { grandTotal: 1 } }),
      ).rejects.toThrow(/IMMUTABLE_DOCUMENT/);
      await expect(ctx.db.gstNote.delete({ where: { id: creditId } })).rejects.toThrow(/IMMUTABLE_DOCUMENT/);
      const line = await ctx.db.gstNoteItem.findFirstOrThrow({ where: { gstNoteId: creditId } });
      await expect(
        ctx.db.gstNoteItem.update({ where: { id: line.id }, data: { taxableValue: 1 } }),
      ).rejects.toThrow(/IMMUTABLE_DOCUMENT/);
      const { id: _id, ...copy } = line;
      await expect(ctx.db.gstNoteItem.create({ data: { ...copy, lineNo: 9 } })).rejects.toThrow(
        /IMMUTABLE_DOCUMENT/,
      );
    });

    it('blocks cancelling an invoice that has notes, and e-mails a note as PDF', async () => {
      const cancel = await ctx
        .http()
        .post(`/api/v1/tax-invoices/${invoiceId}/cancel`)
        .set(org.admin.headers)
        .send({ reason: 'Customer cancelled the order' })
        .expect(409);
      expect(['INVOICE_HAS_PAYMENTS', 'INVOICE_HAS_NOTES']).toContain(cancel.body.error);
      await ctx
        .http()
        .post('/api/v1/emails/documents')
        .set(accounts.headers)
        .send({ documentType: 'credit_note', documentId: creditId })
        .expect(201);
      expect(email.sent.at(-1)!.attachments!.find((file) => !file.contentId)?.fileName).toMatch(
        /^Credit-note-CN-\d{2}-\d{2}-0001\.pdf$/,
      );
    });

    it('splits IGST on notes against an inter-state invoice', async () => {
      const draft = await ctx
        .http()
        .post('/api/v1/tax-invoices')
        .set(accounts.headers)
        .send({ customerId: remoteCustomer, items: [{ productId, quantity: '1' }] })
        .expect(201);
      const issued = await ctx
        .http()
        .post(`/api/v1/tax-invoices/${draft.body.id}/issue`)
        .set(accounts.headers)
        .send({})
        .expect(200);
      expect(issued.body).toMatchObject({ supplyType: 'inter', igstTotal: '33300', grandTotal: '218300' });
      const note = await ctx
        .http()
        .post('/api/v1/credit-notes')
        .set(accounts.headers)
        .send({
          taxInvoiceId: draft.body.id,
          reason: 'discount_after_sale',
          items: [{ invoiceItemId: issued.body.items[0].id, taxableValue: '1000' }],
        })
        .expect(201);
      expect(note.body).toMatchObject({
        supplyType: 'inter',
        igstTotal: '180',
        cgstTotal: '0',
        grandTotal: '1180',
      });
    });
  });

  describe('WhatsApp documents', () => {
    beforeAll(async () => {
      await ctx
        .http()
        .put('/api/v1/whatsapp/account')
        .set(org.admin.headers)
        .send({
          wabaId: '5550001',
          phoneNumberId: '1234567890',
          accessToken: META_TOKEN,
          appSecret: 'meta-app-secret-for-tests',
          webhookVerifyToken: 'my-webhook-verify-token',
        })
        .expect(200);
      await ctx.http().post('/api/v1/whatsapp/templates/sync').set(org.admin.headers).expect(200);
    });

    it('needs an approved template with a document header outside the 24-hour window', async () => {
      const send = (body: Record<string, unknown>) =>
        ctx
          .http()
          .post('/api/v1/whatsapp/documents')
          .set(manager.headers)
          .send({ documentType: 'tax_invoice', documentId: invoiceId, ...body });
      expect((await send({}).expect(422)).body.error).toBe('OUTSIDE_SERVICE_WINDOW');
      // Business-initiated templates need the customer's recorded opt-in.
      expect(
        (
          await send({ template: { name: 'invoice_pdf', language: 'en', bodyParameters: ['INV'] } }).expect(
            422,
          )
        ).body.error,
      ).toBe('OPT_IN_REQUIRED');
      await ctx
        .http()
        .post('/api/v1/consents')
        .set(manager.headers)
        .send({ channel: 'whatsapp', contact: '9876500001', status: 'opted_in', note: 'Agreed on a call' })
        .expect(201);
      expect(
        (await send({ template: { name: 'plain_update', language: 'en' } }).expect(422)).body.error,
      ).toBe('TEMPLATE_NEEDS_DOCUMENT_HEADER');
      expect(
        (await send({ template: { name: 'invoice_pdf', language: 'en', bodyParameters: [] } }).expect(422))
          .body,
      ).toMatchObject({ error: 'TEMPLATE_PARAMETERS', message: expect.stringContaining('needs 1 value') });
      const sent = await send({
        template: { name: 'invoice_pdf', language: 'en', bodyParameters: ['INV'] },
      }).expect(201);
      expect(sent.body).toMatchObject({ type: 'document', status: 'sent' });
      const upload = meta.requests.find((r) => r.path === '1234567890/media');
      expect(upload?.contentType).toMatch(/^multipart\/form-data/);
      expect(String(upload?.body)).toContain('%PDF-');
      const message = meta.requests.filter((r) => r.path === '1234567890/messages').at(-1)!.body as {
        to: string;
        type: string;
        template: {
          name: string;
          components: { type: string; parameters: { type: string; document?: { id: string } }[] }[];
        };
      };
      expect(message).toMatchObject({
        to: '919876500001',
        type: 'template',
        template: { name: 'invoice_pdf' },
      });
      expect(message.template.components[0]).toMatchObject({
        type: 'header',
        parameters: [{ type: 'document', document: { id: expect.stringMatching(/^media-/) } }],
      });
    });

    it('sends a document message inside the window and refuses people who cannot see the document', async () => {
      await ctx.db.whatsappConversation.updateMany({
        where: { contactWaId: '919876500001' },
        data: { lastInboundAt: new Date() },
      });
      await ctx
        .http()
        .post('/api/v1/whatsapp/documents')
        .set(manager.headers)
        .send({ documentType: 'tax_invoice', documentId: invoiceId, caption: 'Your invoice' })
        .expect(201);
      const message = meta.requests.filter((r) => r.path === '1234567890/messages').at(-1)!.body;
      expect(message).toMatchObject({
        type: 'document',
        document: { caption: 'Your invoice', filename: expect.stringMatching(/^Invoice-INV-/) },
      });
      // Sales executives may send WhatsApp messages but cannot see tax invoices.
      await ctx
        .http()
        .post('/api/v1/whatsapp/documents')
        .set(exec.headers)
        .send({ documentType: 'tax_invoice', documentId: invoiceId })
        .expect(403);
    });
  });
});
