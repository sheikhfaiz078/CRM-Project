import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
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

const META_TOKEN = 'EAAG-journey-test-token-789';
const APP_SECRET = 'meta-app-secret-journey';
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A local stand-in for graph.facebook.com that records every request. */
async function startFakeMeta() {
  const requests: { path: string; body: unknown }[] = [];
  let counter = 0;
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks);
      const path = (req.url ?? '').replace(/^\/v[\d.]+\//, '');
      const json = (req.headers['content-type'] ?? '').includes('application/json');
      requests.push({ path, body: json && raw.length ? JSON.parse(raw.toString()) : raw.toString('latin1') });
      const send = (status: number, body: unknown) =>
        res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
      if (req.headers.authorization !== `Bearer ${META_TOKEN}`)
        return send(401, { error: { code: 190, message: 'bad token' } });
      if (path.startsWith('5550003/message_templates')) {
        return send(200, {
          data: [
            {
              id: 't1',
              name: 'enquiry_follow_up',
              language: 'en',
              status: 'APPROVED',
              category: 'MARKETING',
              components: [
                { type: 'BODY', text: 'Hi {{1}}, thank you for your enquiry about {{2}}. Shall we talk?' },
              ],
            },
          ],
        });
      }
      if (path === '1234567893/media') return send(200, { id: `media-${++counter}` });
      if (path === '1234567893/messages') return send(200, { messages: [{ id: `wamid.J${++counter}` }] });
      return send(404, { error: { code: 100, message: 'Unknown path' } });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    sends: () =>
      requests.filter((r) => r.path === '1234567893/messages').map((r) => r.body as Record<string, unknown>),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

class FakeEmail extends EmailTransport {
  configured = true;
  readonly sent: OutgoingEmail[] = [];
  async send(email: OutgoingEmail): Promise<string> {
    this.sent.push(email);
    return `ses-journey-${this.sent.length}`;
  }
}

/**
 * The complete business workflow, in order, against the real API and PostgreSQL (Meta and SES
 * replaced by local stand-ins): QR scan → enquiry → lead → assignment → transfer → follow-up →
 * WhatsApp → products → quotation (WhatsApp + e-mail) → proforma → tax invoice (sent) → payment →
 * dashboard.
 */
describe('Business journey: QR scan to paid invoice and dashboard', () => {
  let ctx: TestContext;
  let meta: Awaited<ReturnType<typeof startFakeMeta>>;
  let org: TestOrg;
  let manager: TestUser;
  let execA: TestUser;
  let execB: TestUser;
  let accounts: TestUser;
  const email = new FakeEmail();
  let productId: string;
  let code: string;
  let leadId: string;
  let customerId: string;
  let quotationId: string;
  let proformaId: string;
  let invoiceId: string;
  let accountId: string;

  const webhook = (value: Record<string, unknown>) => {
    const raw = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{ changes: [{ field: 'messages', value }] }],
    });
    return ctx
      .http()
      .post(`/api/v1/webhooks/whatsapp/${accountId}`)
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`)
      .send(raw);
  };

  beforeAll(async () => {
    meta = await startFakeMeta();
    ctx = await createTestApp((builder) => builder.overrideProvider(EmailTransport).useValue(email), {
      WHATSAPP_GRAPH_BASE_URL: meta.url,
      QR_FORM_MIN_FILL_SECONDS: '1',
    });
    await resetDatabase(ctx.db);
    org = await createOrg(ctx, 'Journey Gym Equipment');
    await configureGst(ctx, org);
    manager = await addMember(ctx, org, ['sales_manager'], { name: 'Meera Manager' });
    execA = await addMember(ctx, org, ['sales_executive'], {
      managerUserId: manager.userId,
      name: 'Arjun Exec',
    });
    execB = await addMember(ctx, org, ['sales_executive'], {
      managerUserId: manager.userId,
      name: 'Bina Exec',
    });
    accounts = await addMember(ctx, org, ['accounts'], { name: 'Kavya Accounts' });

    const product = await ctx
      .http()
      .post('/api/v1/products')
      .set(org.admin.headers)
      .send({
        sku: 'TM-1',
        name: 'Treadmill T1',
        sellingPrice: '45000',
        gstRate: '18',
        hsnCode: '95069110',
        unit: 'NOS',
      })
      .expect(201);
    productId = product.body.id;

    const account = await ctx
      .http()
      .put('/api/v1/whatsapp/account')
      .set(org.admin.headers)
      .send({
        wabaId: '5550003',
        phoneNumberId: '1234567893',
        accessToken: META_TOKEN,
        appSecret: APP_SECRET,
        webhookVerifyToken: 'journey-verify-token-1',
      })
      .expect(200);
    accountId = account.body.id;
    await ctx.http().post('/api/v1/whatsapp/templates/sync').set(org.admin.headers).expect(200);
  });

  afterAll(async () => {
    await ctx.close();
    await meta.close();
  });

  it('1. the customer scans the QR code and sees the product landing page', async () => {
    const campaign = await ctx
      .http()
      .post('/api/v1/qr-campaigns')
      .set(org.admin.headers)
      .send({
        name: 'Fitness Expo 2026',
        channel: 'exhibition',
        landingTitle: 'Get a quote for the Treadmill T1',
        requireEmail: true,
        mainCode: { label: 'Stand', productId, assignmentMode: 'manual' },
      })
      .expect(201);
    code = campaign.body.codes[0].code;
    const page = await ctx
      .http()
      .get(`/api/v1/public/qr/${code}`)
      .set('X-Forwarded-For', '203.0.113.50')
      .expect(200);
    expect(page.body).toMatchObject({
      product: { name: 'Treadmill T1' },
      landing: { title: 'Get a quote for the Treadmill T1' },
    });
    expect(JSON.stringify(page.body)).not.toContain('45000');
    expect((await ctx.db.qrCode.findUniqueOrThrow({ where: { code } })).scanCount).toBe(1);
  });

  it('2-3. the enquiry creates a lead from the campaign, with WhatsApp consent, awaiting assignment', async () => {
    const page = await ctx.http().get(`/api/v1/public/qr/${code}?preview=true`).expect(200);
    await wait(1100);
    const submitted = await ctx
      .http()
      .post(`/api/v1/public/qr/${code}/submissions`)
      .set('X-Forwarded-For', '203.0.113.51')
      .send({
        name: 'Rohan Desai',
        companyName: 'Desai Fitness Studio',
        mobile: '9812345670',
        email: 'rohan@desai.test',
        city: 'Pune',
        quantity: '2',
        whatsappConsent: true,
        formToken: page.body.formToken,
      })
      .expect(201);
    expect(submitted.body.enquiryNumber).toBe('ENQ-000001');
    const lead = await ctx.db.lead.findFirstOrThrow({ where: { organizationId: org.organizationId } });
    leadId = lead.id;
    expect(lead).toMatchObject({
      source: 'qr',
      status: 'new',
      assignedToId: null,
      mobileE164: '+919812345670',
    });
    const consent = await ctx.db.contactConsent.findFirstOrThrow({
      where: { contactValue: '+919812345670' },
    });
    expect(consent).toMatchObject({ channel: 'whatsapp', status: 'opted_in', source: 'qr_form' });
  });

  it('4-5. the admin assigns the lead and the executive is notified', async () => {
    await ctx
      .http()
      .post(`/api/v1/leads/${leadId}/assign`)
      .set(org.admin.headers)
      .send({ userId: execA.userId })
      .expect(200);
    const note = await ctx.db.notification.findFirst({
      where: { userId: execA.userId, type: 'lead.assigned', entityId: leadId },
    });
    expect(note).not.toBeNull();
    const mine = await ctx.http().get('/api/v1/leads').set(execA.headers).expect(200);
    expect(mine.body.data.map((l: { id: string }) => l.id)).toEqual([leadId]);
  });

  it('6-7. the admin transfers the lead; the new executive receives it, the old one loses access', async () => {
    await ctx
      .http()
      .post(`/api/v1/leads/${leadId}/transfer`)
      .set(org.admin.headers)
      .send({ toUserId: execB.userId, reason: 'Arjun moved to the Mumbai territory' })
      .expect(200);
    const note = await ctx.db.notification.findFirst({ where: { userId: execB.userId, entityId: leadId } });
    expect(note).not.toBeNull();
    await ctx.http().get(`/api/v1/leads/${leadId}`).set(execB.headers).expect(200);
    await ctx.http().get(`/api/v1/leads/${leadId}`).set(execA.headers).expect(404);
  });

  it('8. the executive schedules a follow-up', async () => {
    const followUp = await ctx
      .http()
      .post('/api/v1/follow-ups')
      .set(execB.headers)
      .send({
        leadId,
        dueAt: new Date(Date.now() + 86_400_000).toISOString(),
        channel: 'whatsapp',
        remarks: 'Send the quotation',
      })
      .expect(201);
    expect(followUp.body).toMatchObject({ status: 'pending', assignedTo: { id: execB.userId } });
  });

  it('9. the executive contacts the customer on WhatsApp (template, customer reply, free-text answer)', async () => {
    const template = await ctx
      .http()
      .post('/api/v1/whatsapp/messages')
      .set(execB.headers)
      .send({
        to: { leadId },
        type: 'template',
        template: {
          name: 'enquiry_follow_up',
          language: 'en',
          bodyParameters: ['Rohan', 'the Treadmill T1'],
        },
      })
      .expect(201);
    expect(template.body).toMatchObject({
      status: 'sent',
      content: { text: 'Hi Rohan, thank you for your enquiry about the Treadmill T1. Shall we talk?' },
    });
    await webhook({
      contacts: [{ wa_id: '919812345670', profile: { name: 'Rohan' } }],
      messages: [
        {
          id: 'wamid.IN-J1',
          from: '919812345670',
          timestamp: `${Math.floor(Date.now() / 1000)}`,
          type: 'text',
          text: { body: 'Yes, please send a quotation for 2' },
        },
      ],
    }).expect(200);
    const reply = await ctx
      .http()
      .post(`/api/v1/whatsapp/conversations/${template.body.conversationId}/messages`)
      .set(execB.headers)
      .send({ type: 'text', text: 'Sure, sending it today.' })
      .expect(201);
    expect(reply.body.status).toBe('sent');
    const activities = await ctx
      .http()
      .get(`/api/v1/leads/${leadId}/activities`)
      .set(execB.headers)
      .expect(200);
    expect(
      activities.body.filter((a: { type: string }) => a.type === 'whatsapp').length,
    ).toBeGreaterThanOrEqual(3);
  });

  it('10-11. the executive selects the product and generates a quotation with exact GST', async () => {
    const products = await ctx.http().get('/api/v1/products?q=Treadmill').set(execB.headers).expect(200);
    expect(products.body.data[0]).toMatchObject({ id: productId, sellingPrice: '45000', gstRate: '18' });
    const converted = await ctx
      .http()
      .post(`/api/v1/leads/${leadId}/convert-to-customer`)
      .set(execB.headers)
      .send({})
      .expect(200);
    customerId = converted.body.customer.id;
    await ctx
      .http()
      .patch(`/api/v1/customers/${customerId}`)
      .set(execB.headers)
      .send({ gstin: '27AAPFD1234K1ZB' })
      .expect(200);
    const quotation = await ctx
      .http()
      .post('/api/v1/quotations')
      .set(execB.headers)
      .send({ customerId, leadId, items: [{ productId, quantity: '2' }] })
      .expect(201);
    quotationId = quotation.body.id;
    expect(quotation.body).toMatchObject({
      status: 'draft',
      supplyType: 'intra',
      taxableTotal: '90000',
      cgstTotal: '8100',
      sgstTotal: '8100',
      igstTotal: '0',
      grandTotal: '106200',
    });
  });

  it('12. the customer receives the quotation by WhatsApp and e-mail; it becomes "sent"', async () => {
    const whatsapp = await ctx
      .http()
      .post('/api/v1/whatsapp/documents')
      .set(execB.headers)
      .send({ documentType: 'quotation', documentId: quotationId, caption: 'Your quotation' })
      .expect(201);
    expect(whatsapp.body).toMatchObject({ type: 'document', status: 'sent' });
    expect(meta.sends().at(-1)).toMatchObject({ type: 'document', document: { caption: 'Your quotation' } });
    await ctx
      .http()
      .post('/api/v1/emails/documents')
      .set(execB.headers)
      .send({ documentType: 'quotation', documentId: quotationId })
      .expect(201);
    const mail = email.sent.at(-1)!;
    expect(mail.to).toEqual(['rohan@desai.test']);
    expect(mail.subject).toMatch(/^Quotation QT\/\d{2}-\d{2}\/0001 from /);
    expect(
      mail.attachments
        ?.find((a) => !a.contentId)
        ?.content.subarray(0, 5)
        .toString(),
    ).toBe('%PDF-');
    const quotation = await ctx
      .http()
      .get(`/api/v1/quotations/${quotationId}`)
      .set(execB.headers)
      .expect(200);
    expect(quotation.body.status).toBe('sent');
    await ctx.http().post(`/api/v1/quotations/${quotationId}/accept`).set(execB.headers).send({}).expect(200);
  });

  it('13. accounts generates and issues the proforma invoice without re-entering anything', async () => {
    const proforma = await ctx
      .http()
      .post(`/api/v1/quotations/${quotationId}/convert-to-proforma`)
      .set(accounts.headers)
      .expect(201);
    proformaId = proforma.body.id;
    const issued = await ctx
      .http()
      .post(`/api/v1/proforma-invoices/${proformaId}/issue`)
      .set(accounts.headers)
      .send({})
      .expect(200);
    expect(issued.body).toMatchObject({ status: 'issued', customerId, grandTotal: '106200' });
    expect(issued.body.proformaNumber).toMatch(/^PI\/\d{2}-\d{2}\/0001$/);
  });

  it('14-15. the tax invoice is generated, issued with the next FY number and sent to the customer', async () => {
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
      status: 'issued',
      grandTotal: '106200',
      cgstTotal: '8100',
      sgstTotal: '8100',
    });
    expect(issued.body.invoiceNumber).toMatch(/^INV\/\d{2}-\d{2}\/0001$/);
    await ctx
      .http()
      .post('/api/v1/emails/documents')
      .set(accounts.headers)
      .send({ documentType: 'tax_invoice', documentId: invoiceId })
      .expect(201);
    expect(email.sent.at(-1)!.subject).toContain(issued.body.invoiceNumber);
    await ctx
      .http()
      .post('/api/v1/whatsapp/documents')
      .set(accounts.headers)
      .send({ documentType: 'tax_invoice', documentId: invoiceId, caption: 'Tax invoice' })
      .expect(201);
    expect(meta.sends().at(-1)).toMatchObject({
      type: 'document',
      document: { filename: expect.stringMatching(/^Invoice-INV-/) },
    });
    // Issued invoices cannot be edited.
    await ctx
      .http()
      .patch(`/api/v1/tax-invoices/${invoiceId}`)
      .set(accounts.headers)
      .send({ notes: 'changed' })
      .expect((r) => {
        expect([409, 422]).toContain(r.status);
      });
  });

  it('16. the payment is recorded and the invoice is paid', async () => {
    const invoice = await ctx
      .http()
      .get(`/api/v1/tax-invoices/${invoiceId}`)
      .set(accounts.headers)
      .expect(200);
    await ctx
      .http()
      .post('/api/v1/payments')
      .set(accounts.headers)
      .send({
        taxInvoiceId: invoiceId,
        amount: '106200.01',
        paidOn: invoice.body.invoiceDate.slice(0, 10),
        method: 'bank_transfer',
        reference: 'UTR-J-1',
      })
      .expect(422);
    await ctx
      .http()
      .post('/api/v1/payments')
      .set(accounts.headers)
      .send({
        taxInvoiceId: invoiceId,
        amount: '106200',
        paidOn: invoice.body.invoiceDate.slice(0, 10),
        method: 'bank_transfer',
        reference: 'UTR-J-1',
      })
      .expect(201);
    const paid = await ctx.http().get(`/api/v1/tax-invoices/${invoiceId}`).set(accounts.headers).expect(200);
    expect(paid.body).toMatchObject({ paymentStatus: 'paid', amountPaid: '106200', balanceDue: '0.00' });
  });

  it('17. the dashboard reflects the sale, scoped by role', async () => {
    // Accepting the quotation already closed the lead as won.
    const lead = await ctx.http().get(`/api/v1/leads/${leadId}`).set(execB.headers).expect(200);
    expect(lead.body.status).toBe('won');
    const admin = await ctx.http().get('/api/v1/dashboard/summary').set(org.admin.headers).expect(200);
    expect(admin.body).toMatchObject({
      scope: 'org',
      leads: { createdInRange: 1, wonInRange: 1 },
      financial: {
        invoicesIssuedInRange: 1,
        invoicedValue: '106200.00',
        collectedInRange: '106200.00',
        outstanding: '0.00',
      },
    });
    const own = await ctx.http().get('/api/v1/dashboard/summary').set(execB.headers).expect(200);
    expect(own.body).toMatchObject({
      scope: 'own',
      leads: { createdInRange: 1, wonInRange: 1 },
      financial: null,
    });
    const other = await ctx.http().get('/api/v1/dashboard/summary').set(execA.headers).expect(200);
    expect(other.body.leads.createdInRange).toBe(0);
    const audit = await ctx.db.auditLog.findMany({
      where: { organizationId: org.organizationId },
      select: { action: true },
    });
    const actions = new Set(audit.map((a) => a.action));
    for (const action of [
      'lead.assigned',
      'lead.transferred',
      'quotation.sent',
      'tax_invoice.issued',
      'payment.recorded',
    ]) {
      expect(actions.has(action) || [...actions].some((a) => a.startsWith(action.split('.')[0]))).toBe(true);
    }
  });
});
