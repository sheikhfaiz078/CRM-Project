import {
  addMember,
  configureGst,
  createOrg,
  resetDatabase,
  type TestOrg,
  type TestUser,
} from './support/fixtures';
import { createTestApp, type TestContext } from './support/test-app';

describe('Quotations, proforma invoices, GST tax invoices and payments', () => {
  let ctx: TestContext;
  let org: TestOrg;
  let other: TestOrg;
  let execA: TestUser;
  let execB: TestUser;
  let accounts: TestUser;
  let localCustomer: string; // Maharashtra (same state) → CGST + SGST
  let remoteCustomer: string; // Karnataka → IGST
  let productId: string;

  const item = (quantity = 2) => ({ productId, quantity });

  beforeAll(async () => {
    ctx = await createTestApp();
    await resetDatabase(ctx.db);
    org = await createOrg(ctx);
    other = await createOrg(ctx);
    await configureGst(ctx, org, '27');
    execA = await addMember(ctx, org, ['sales_executive']);
    execB = await addMember(ctx, org, ['sales_executive']);
    accounts = await addMember(ctx, org, ['accounts']);

    const product = await ctx
      .http()
      .post('/api/v1/products')
      .set(org.admin.headers)
      .send({
        sku: 'TM-200',
        name: 'Commercial Treadmill',
        sellingPrice: '185000',
        gstRate: '18',
        hsnCode: '95069110',
        unit: 'nos',
      })
      .expect(201);
    productId = product.body.id;
    localCustomer = (
      await ctx
        .http()
        .post('/api/v1/customers')
        .set(org.admin.headers)
        .send({ name: 'Pune Fitness', stateCode: '27' })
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

  afterAll(() => ctx.close());

  describe('quotations', () => {
    let quotationId: string;
    let leadId: string;

    it('calculates CGST + SGST for an intra-state quotation on the server', async () => {
      const lead = await ctx
        .http()
        .post('/api/v1/leads')
        .set(execA.headers)
        .send({ contactName: 'Pune lead', mobile: '9822222222' })
        .expect(201);
      leadId = lead.body.id;
      const response = await ctx
        .http()
        .post('/api/v1/quotations')
        .set(execA.headers)
        .send({
          customerId: localCustomer,
          leadId,
          items: [
            item(),
            {
              itemType: 'charge',
              description: 'Installation',
              unitPrice: '5000',
              gstRate: '18',
              quantity: 1,
              hsnCode: '998729',
            },
          ],
          overallDiscountType: 'percent',
          overallDiscountValue: '5',
        })
        .expect(201);
      quotationId = response.body.id;
      expect(response.body).toMatchObject({
        quotationNumber: expect.stringMatching(/^QT\/\d{2}-\d{2}\/0001$/),
        status: 'draft',
        supplyType: 'intra',
        placeOfSupplyState: '27',
        subtotal: '370000',
        discountTotal: '18500',
        chargesTotal: '5000',
        taxableTotal: '356500',
        cgstTotal: '32085',
        sgstTotal: '32085',
        igstTotal: '0',
        grandTotal: '420670',
      });
      expect(response.body.items[0]).toMatchObject({
        description: 'Commercial Treadmill',
        hsnCode: '95069110',
        unitPrice: '185000',
      });
      const linked = await ctx.db.lead.findUniqueOrThrow({ where: { id: leadId } });
      expect(linked.customerId).toBe(localCustomer);
    });

    it('charges IGST for an inter-state customer (place of supply from the address)', async () => {
      const response = await ctx
        .http()
        .post('/api/v1/quotations/preview')
        .set(execA.headers)
        .send({ customerId: remoteCustomer, items: [item()] })
        .expect(200);
      expect(response.body).toMatchObject({
        placeOfSupplyState: '29',
        supplyType: 'inter',
        totals: {
          taxableTotal: '370000.00',
          igstTotal: '66600.00',
          cgstTotal: '0.00',
          grandTotal: '436600.00',
        },
      });
    });

    it('validates lines and refuses work before the company GST state is set', async () => {
      const incomplete = await ctx
        .http()
        .post('/api/v1/quotations')
        .set(execA.headers)
        .send({ customerId: localCustomer, items: [{ description: 'Custom part', quantity: 1 }] })
        .expect(422);
      expect(incomplete.body).toMatchObject({
        error: 'ITEM_INCOMPLETE',
        details: [{ path: 'items.0.unitPrice' }],
      });
      const badDiscount = await ctx
        .http()
        .post('/api/v1/quotations')
        .set(execA.headers)
        .send({ customerId: localCustomer, items: [{ ...item(), discountValue: '120' }] })
        .expect(422);
      expect(badDiscount.body.error).toBe('INVALID_AMOUNTS');

      const otherCustomer = await ctx
        .http()
        .post('/api/v1/customers')
        .set(other.admin.headers)
        .send({ name: 'X', stateCode: '07' })
        .expect(201);
      const noState = await ctx
        .http()
        .post('/api/v1/quotations')
        .set(other.admin.headers)
        .send({
          customerId: otherCustomer.body.id,
          items: [{ description: 'Thing', unitPrice: 10, gstRate: 18, quantity: 1 }],
        })
        .expect(422);
      expect(noState.body.error).toBe('COMPANY_STATE_REQUIRED');
    });

    it('limits executives to their own quotations', async () => {
      await ctx.http().get(`/api/v1/quotations/${quotationId}`).set(execB.headers).expect(404);
      const list = await ctx.http().get('/api/v1/quotations').set(execB.headers).expect(200);
      expect(list.body.meta.total).toBe(0);
      await ctx.http().get(`/api/v1/quotations/${quotationId}`).set(other.admin.headers).expect(404);
    });

    it('sends, revises and accepts, keeping one number across revisions', async () => {
      await ctx.http().post(`/api/v1/quotations/${quotationId}/send`).set(execA.headers).expect(200);
      expect((await ctx.db.lead.findUniqueOrThrow({ where: { id: leadId } })).status).toBe('quotation_sent');
      await ctx
        .http()
        .patch(`/api/v1/quotations/${quotationId}`)
        .set(execA.headers)
        .send({ notes: 'too late' })
        .expect(409);

      const revision = await ctx
        .http()
        .post(`/api/v1/quotations/${quotationId}/revise`)
        .set(execA.headers)
        .expect(201);
      expect(revision.body).toMatchObject({ revision: 1, status: 'draft', previousRevisionId: quotationId });
      const original = await ctx
        .http()
        .get(`/api/v1/quotations/${quotationId}`)
        .set(execA.headers)
        .expect(200);
      expect(original.body.status).toBe('revised');
      expect(revision.body.quotationNumber).toBe(original.body.quotationNumber);

      const edited = await ctx
        .http()
        .patch(`/api/v1/quotations/${revision.body.id}`)
        .set(execA.headers)
        .send({ items: [item(1)], overallDiscountValue: '0' })
        .expect(200);
      expect(edited.body.grandTotal).toBe('218300');
      quotationId = revision.body.id;
      await ctx.http().post(`/api/v1/quotations/${quotationId}/send`).set(execA.headers).expect(200);
      await ctx.http().post(`/api/v1/quotations/${quotationId}/accept`).set(execA.headers).expect(200);
    });

    it('converts only with billing permissions', async () => {
      await ctx
        .http()
        .post(`/api/v1/quotations/${quotationId}/convert-to-invoice`)
        .set(execA.headers)
        .expect(403);
      const invoice = await ctx
        .http()
        .post(`/api/v1/quotations/${quotationId}/convert-to-invoice`)
        .set(accounts.headers)
        .expect(201);
      expect(invoice.body).toMatchObject({
        status: 'draft',
        invoiceNumber: null,
        quotationId,
        grandTotal: '218300',
      });
    });
  });

  describe('proforma → advance → tax invoice', () => {
    it('issues a proforma, takes an advance and applies it when the tax invoice is issued', async () => {
      const proforma = await ctx
        .http()
        .post('/api/v1/proforma-invoices')
        .set(accounts.headers)
        .send({ customerId: remoteCustomer, items: [item(1)] })
        .expect(201);
      expect(proforma.body).toMatchObject({
        status: 'draft',
        proformaNumber: null,
        igstTotal: '33300',
        grandTotal: '218300',
      });

      await ctx
        .http()
        .post('/api/v1/payments')
        .set(accounts.headers)
        .send({
          proformaInvoiceId: proforma.body.id,
          amount: '50000',
          paidOn: new Date().toISOString().slice(0, 10),
          method: 'upi',
          reference: 'UTR1',
        })
        .expect(422);

      const issued = await ctx
        .http()
        .post(`/api/v1/proforma-invoices/${proforma.body.id}/issue`)
        .set(accounts.headers)
        .send({})
        .expect(200);
      expect(issued.body).toMatchObject({
        status: 'issued',
        proformaNumber: expect.stringMatching(/^PI\/\d{2}-\d{2}\/0001$/),
        sellerSnapshot: { gstin: '27AAPFU0939F1ZV' },
        billToSnapshot: { name: 'Bengaluru Gyms', address: { stateCode: '29' } },
        bankDetailsSnapshot: { ifsc: 'TEST0000001' },
      });

      const advance = await ctx
        .http()
        .post('/api/v1/payments')
        .set(accounts.headers)
        .send({
          proformaInvoiceId: proforma.body.id,
          amount: '50000',
          paidOn: new Date().toISOString().slice(0, 10),
          method: 'bank_transfer',
          reference: 'UTR-ADV-1',
        })
        .expect(201);
      expect(advance.body.receiptNumber).toMatch(/^RCT\/\d{2}-\d{2}\/0001$/);
      await ctx
        .http()
        .post(`/api/v1/proforma-invoices/${proforma.body.id}/cancel`)
        .set(accounts.headers)
        .send({ reason: 'customer changed mind' })
        .expect(409);

      const draft = await ctx
        .http()
        .post(`/api/v1/proforma-invoices/${proforma.body.id}/convert-to-invoice`)
        .set(accounts.headers)
        .expect(201);
      const invoice = await ctx
        .http()
        .post(`/api/v1/tax-invoices/${draft.body.id}/issue`)
        .set(accounts.headers)
        .send({})
        .expect(200);
      expect(invoice.body).toMatchObject({
        status: 'issued',
        invoiceNumber: expect.stringMatching(/^INV\/\d{2}-\d{2}\/\d{4}$/),
        amountPaid: '50000',
        paymentStatus: 'partial',
        customerGstin: null,
        amountInWords: 'Two Lakh Eighteen Thousand Three Hundred Rupees Only',
      });
      const converted = await ctx
        .http()
        .get(`/api/v1/proforma-invoices/${proforma.body.id}`)
        .set(accounts.headers)
        .expect(200);
      expect(converted.body.status).toBe('converted');
    });
  });

  describe('tax invoices', () => {
    const draftInvoice = async () =>
      (
        await ctx
          .http()
          .post('/api/v1/tax-invoices')
          .set(accounts.headers)
          .send({ customerId: localCustomer, items: [item(1)] })
          .expect(201)
      ).body.id as string;

    it('requires a GSTIN before issuing and keeps drafts unnumbered', async () => {
      const otherCustomer = await ctx
        .http()
        .post('/api/v1/customers')
        .set(other.admin.headers)
        .send({ name: 'Y', stateCode: '07' })
        .expect(201);
      await ctx.db.companySettings.update({
        where: { organizationId: other.organizationId },
        data: { stateCode: '07' },
      });
      const draft = await ctx
        .http()
        .post('/api/v1/tax-invoices')
        .set(other.admin.headers)
        .send({
          customerId: otherCustomer.body.id,
          items: [{ description: 'Service', unitPrice: 100, gstRate: 18, quantity: 1 }],
        })
        .expect(201);
      const response = await ctx
        .http()
        .post(`/api/v1/tax-invoices/${draft.body.id}/issue`)
        .set(other.admin.headers)
        .send({})
        .expect(422);
      expect(response.body.error).toBe('COMPANY_GSTIN_REQUIRED');
    });

    it('issues concurrently with unique, gapless numbers', async () => {
      const drafts = await Promise.all(Array.from({ length: 12 }, () => draftInvoice()));
      const results = await Promise.all(
        drafts.map((id) =>
          ctx.http().post(`/api/v1/tax-invoices/${id}/issue`).set(accounts.headers).send({}),
        ),
      );
      expect(results.map((r) => r.status)).toEqual(Array(12).fill(200));
      const sequence = results
        .map((r) => Number((r.body.invoiceNumber as string).split('/')[2]))
        .sort((a, b) => a - b);
      const first = sequence[0];
      expect(sequence).toEqual(Array.from({ length: 12 }, (_, i) => first + i));
      expect(new Set(results.map((r) => r.body.invoiceNumber)).size).toBe(12);
    });

    it('makes issued invoices immutable in the API and in the database', async () => {
      const id = await draftInvoice();
      const issued = await ctx
        .http()
        .post(`/api/v1/tax-invoices/${id}/issue`)
        .set(accounts.headers)
        .send({})
        .expect(200);
      await ctx.http().post(`/api/v1/tax-invoices/${id}/issue`).set(accounts.headers).send({}).expect(409);
      const edit = await ctx
        .http()
        .patch(`/api/v1/tax-invoices/${id}`)
        .set(accounts.headers)
        .send({ notes: 'changed' })
        .expect(409);
      expect(edit.body.error).toBe('IMMUTABLE_DOCUMENT');
      await ctx.http().delete(`/api/v1/tax-invoices/${id}`).set(accounts.headers).expect(409);

      // Even the database owner cannot alter an issued invoice or its lines.
      await expect(
        ctx.db.$executeRaw`UPDATE tax_invoices SET grand_total = 1 WHERE id = ${id}::uuid`,
      ).rejects.toThrow(/IMMUTABLE_DOCUMENT/);
      await expect(
        ctx.db.$executeRaw`UPDATE tax_invoice_items SET unit_price = 1 WHERE tax_invoice_id = ${id}::uuid`,
      ).rejects.toThrow(/IMMUTABLE_DOCUMENT/);
      await expect(ctx.db.$executeRaw`DELETE FROM tax_invoices WHERE id = ${id}::uuid`).rejects.toThrow(
        /IMMUTABLE_DOCUMENT/,
      );
      const unchanged = await ctx.db.taxInvoice.findUniqueOrThrow({ where: { id } });
      expect(unchanged.grandTotal.toString()).toBe(issued.body.grandTotal);
    });

    it('rejects future and out-of-sequence invoice dates', async () => {
      const id = await draftInvoice();
      const future = await ctx
        .http()
        .post(`/api/v1/tax-invoices/${id}/issue`)
        .set(accounts.headers)
        .send({ invoiceDate: '2099-01-01' })
        .expect(422);
      expect(future.body.error).toBe('INVOICE_DATE_IN_FUTURE');
      const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
      const backdated = await ctx
        .http()
        .post(`/api/v1/tax-invoices/${id}/issue`)
        .set(accounts.headers)
        .send({ invoiceDate: yesterday })
        .expect(422);
      expect(backdated.body.error).toBe('INVOICE_DATE_BEFORE_PREVIOUS');
    });

    it('keeps sales roles out of invoicing', async () => {
      await ctx.http().get('/api/v1/tax-invoices').set(execA.headers).expect(403);
      await ctx
        .http()
        .post('/api/v1/tax-invoices')
        .set(execA.headers)
        .send({ customerId: localCustomer, items: [item()] })
        .expect(403);
    });
  });

  describe('payments', () => {
    let invoiceId: string;
    const today = () => new Date().toISOString().slice(0, 10);

    beforeAll(async () => {
      const draft = await ctx
        .http()
        .post('/api/v1/tax-invoices')
        .set(accounts.headers)
        .send({ customerId: localCustomer, items: [item(1)] })
        .expect(201);
      invoiceId = draft.body.id;
      await ctx
        .http()
        .post(`/api/v1/tax-invoices/${invoiceId}/issue`)
        .set(accounts.headers)
        .send({})
        .expect(200); // 218300.00
    });

    it('records partial payments, rejects overpayment and requires references', async () => {
      await ctx
        .http()
        .post('/api/v1/payments')
        .set(accounts.headers)
        .send({ taxInvoiceId: invoiceId, amount: '1000', paidOn: today(), method: 'cheque' })
        .expect(400);
      await ctx
        .http()
        .post('/api/v1/payments')
        .set(accounts.headers)
        .send({ taxInvoiceId: invoiceId, amount: '18300', paidOn: today(), method: 'cash' })
        .expect(201);
      const invoice = await ctx
        .http()
        .get(`/api/v1/tax-invoices/${invoiceId}`)
        .set(accounts.headers)
        .expect(200);
      expect(invoice.body).toMatchObject({
        paymentStatus: 'partial',
        amountPaid: '18300',
        balanceDue: '200000.00',
      });
      const over = await ctx
        .http()
        .post('/api/v1/payments')
        .set(accounts.headers)
        .send({
          taxInvoiceId: invoiceId,
          amount: '200000.01',
          paidOn: today(),
          method: 'upi',
          reference: 'U1',
        })
        .expect(422);
      expect(over.body).toMatchObject({ error: 'OVERPAYMENT', details: { balanceDue: '200000.00' } });
    });

    it('serialises concurrent payments so the invoice is never overpaid', async () => {
      const attempts = await Promise.all(
        [1, 2, 3].map((n) =>
          ctx
            .http()
            .post('/api/v1/payments')
            .set(accounts.headers)
            .send({
              taxInvoiceId: invoiceId,
              amount: '120000',
              paidOn: today(),
              method: 'bank_transfer',
              reference: `NEFT-${n}`,
            }),
        ),
      );
      expect(attempts.map((a) => a.status).sort()).toEqual([201, 422, 422]);
      const invoice = await ctx.db.taxInvoice.findUniqueOrThrow({ where: { id: invoiceId } });
      expect(invoice.amountPaid.toString()).toBe('138300');
    });

    it('blocks cancelling a paid invoice until payments are voided, then cancels', async () => {
      const blocked = await ctx
        .http()
        .post(`/api/v1/tax-invoices/${invoiceId}/cancel`)
        .set(accounts.headers)
        .send({ reason: 'Wrong customer' })
        .expect(409);
      expect(blocked.body.error).toBe('INVOICE_HAS_PAYMENTS');
      const payments = await ctx
        .http()
        .get(`/api/v1/payments?taxInvoiceId=${invoiceId}`)
        .set(accounts.headers)
        .expect(200);
      expect(payments.body.summary.receivedTotal).toBe('138300.00');
      for (const payment of payments.body.data) {
        await ctx
          .http()
          .post(`/api/v1/payments/${payment.id}/void`)
          .set(accounts.headers)
          .send({ reason: 'Entered against wrong invoice' })
          .expect(200);
      }
      const unpaid = await ctx
        .http()
        .get(`/api/v1/tax-invoices/${invoiceId}`)
        .set(accounts.headers)
        .expect(200);
      expect(unpaid.body).toMatchObject({ paymentStatus: 'unpaid', amountPaid: '0' });
      const cancelled = await ctx
        .http()
        .post(`/api/v1/tax-invoices/${invoiceId}/cancel`)
        .set(accounts.headers)
        .send({ reason: 'Wrong customer' })
        .expect(200);
      expect(cancelled.body.status).toBe('cancelled');
      await ctx
        .http()
        .post('/api/v1/payments')
        .set(accounts.headers)
        .send({ taxInvoiceId: invoiceId, amount: '1', paidOn: today(), method: 'cash' })
        .expect(422);
    });

    it('hides invoices and payments from other organisations', async () => {
      await ctx.http().get(`/api/v1/tax-invoices/${invoiceId}`).set(other.admin.headers).expect(404);
      await ctx
        .http()
        .post('/api/v1/payments')
        .set(other.admin.headers)
        .send({ taxInvoiceId: invoiceId, amount: '1', paidOn: today(), method: 'cash' })
        .expect(404);
      const list = await ctx.http().get('/api/v1/payments').set(other.admin.headers).expect(200);
      expect(list.body.meta.total).toBe(0);
    });

    it('writes an audit entry for every financial action', async () => {
      const actions = await ctx.db.auditLog.findMany({
        where: {
          organizationId: org.organizationId,
          entityType: { in: ['tax_invoice', 'payment', 'proforma_invoice'] },
        },
        select: { action: true },
      });
      const kinds = new Set(actions.map((a) => a.action));
      for (const action of [
        'tax_invoice.issued',
        'tax_invoice.cancelled',
        'payment.recorded',
        'payment.voided',
        'proforma.issued',
      ]) {
        expect(kinds).toContain(action);
      }
    });
  });
});
