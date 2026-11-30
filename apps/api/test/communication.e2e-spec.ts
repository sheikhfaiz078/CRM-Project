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

/** A stand-in for graph.facebook.com that records requests. */
async function startFakeMeta() {
  const requests: { method: string; path: string; body: unknown; auth?: string }[] = [];
  let failNextSend = false;
  let counter = 0;
  const server: Server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const path = (req.url ?? '').replace(/^\/v[\d.]+\//, '');
      requests.push({
        method: req.method ?? '',
        path,
        body: raw ? JSON.parse(raw) : undefined,
        auth: req.headers.authorization,
      });
      const json = (status: number, body: unknown) =>
        res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
      if (req.headers.authorization !== 'Bearer EAAG-test-access-token-123')
        return json(401, { error: { code: 190, message: 'Invalid OAuth access token' } });
      if (path.startsWith('1234567890?'))
        return json(200, {
          id: '1234567890',
          display_phone_number: '+91 98000 00000',
          code_verification_status: 'VERIFIED',
        });
      if (path.startsWith('5550001/message_templates')) {
        return json(200, {
          data: [
            {
              id: 't1',
              name: 'quotation_followup',
              language: 'en',
              status: 'APPROVED',
              category: 'UTILITY',
              components: [{ type: 'BODY', text: 'Hi {{1}}' }],
            },
            {
              id: 't2',
              name: 'diwali_offer',
              language: 'en',
              status: 'PENDING',
              category: 'MARKETING',
              components: [],
            },
          ],
        });
      }
      if (path === '1234567890/messages') {
        if (failNextSend) {
          failNextSend = false;
          return json(400, { error: { code: 131026, message: 'Message undeliverable' } });
        }
        return json(200, { messages: [{ id: `wamid.OUT${++counter}` }] });
      }
      return json(404, { error: { code: 100, message: 'Unknown path' } });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    failNextSend: () => (failNextSend = true),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

class FakeEmail extends EmailTransport {
  configured = true;
  fail = false;
  readonly sent: OutgoingEmail[] = [];
  async send(email: OutgoingEmail): Promise<string> {
    if (this.fail) throw new Error('Email address is not verified');
    this.sent.push(email);
    return `ses-${this.sent.length}`;
  }
}

const APP_SECRET = 'meta-app-secret-for-tests';
const VERIFY_TOKEN = 'my-webhook-verify-token';

describe('WhatsApp, e-mail and consent', () => {
  let ctx: TestContext;
  let meta: Awaited<ReturnType<typeof startFakeMeta>>;
  let org: TestOrg;
  let other: TestOrg;
  let exec: TestUser;
  let accounts: TestUser;
  let accountId: string;
  let leadId: string;
  const email = new FakeEmail();

  const sign = (body: string) => `sha256=${createHmac('sha256', APP_SECRET).update(body).digest('hex')}`;
  const webhook = (body: unknown, signature?: string) => {
    const raw = JSON.stringify(body);
    return ctx
      .http()
      .post(`/api/v1/webhooks/whatsapp/${accountId}`)
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', signature ?? sign(raw))
      .send(raw);
  };
  const inbound = (id: string, from: string, text: string) => ({
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            value: {
              contacts: [{ wa_id: from, profile: { name: 'Priya' } }],
              messages: [
                {
                  id,
                  from,
                  timestamp: `${Math.floor(Date.now() / 1000)}`,
                  type: 'text',
                  text: { body: text },
                },
              ],
            },
          },
        ],
      },
    ],
  });

  beforeAll(async () => {
    meta = await startFakeMeta();
    ctx = await createTestApp((builder) => builder.overrideProvider(EmailTransport).useValue(email), {
      WHATSAPP_GRAPH_BASE_URL: meta.url,
    });
    await resetDatabase(ctx.db);
    org = await createOrg(ctx);
    other = await createOrg(ctx);
    await configureGst(ctx, org);
    exec = await addMember(ctx, org, ['sales_executive']);
    accounts = await addMember(ctx, org, ['accounts']);
    const lead = await ctx
      .http()
      .post('/api/v1/leads')
      .set(exec.headers)
      .send({ contactName: 'Priya', mobile: '9876500001', email: 'priya@example.test' })
      .expect(201);
    leadId = lead.body.id;
  });

  afterAll(async () => {
    await ctx.close();
    await meta.close();
  });

  describe('WhatsApp account', () => {
    it('stores credentials encrypted and never returns them', async () => {
      const response = await ctx
        .http()
        .put('/api/v1/whatsapp/account')
        .set(org.admin.headers)
        .send({
          wabaId: '5550001',
          phoneNumberId: '1234567890',
          accessToken: 'EAAG-test-access-token-123',
          appSecret: APP_SECRET,
          webhookVerifyToken: VERIFY_TOKEN,
        })
        .expect(200);
      accountId = response.body.id;
      expect(JSON.stringify(response.body)).not.toMatch(/EAAG|meta-app-secret|verify-token/);
      expect(response.body).toMatchObject({
        connectionStatus: 'not_verified',
        hasAccessToken: true,
        webhookPath: `/api/v1/webhooks/whatsapp/${accountId}`,
      });
      const stored = await ctx.db.whatsappAccount.findUniqueOrThrow({ where: { id: accountId } });
      expect(stored.accessTokenEncrypted).toMatch(/^v1:/);
      expect(stored.accessTokenEncrypted).not.toContain('EAAG');
      const audit = await ctx.db.auditLog.findFirstOrThrow({ where: { action: 'whatsapp.account_saved' } });
      expect(JSON.stringify(audit)).not.toMatch(/EAAG|meta-app-secret/);
      await ctx.http().put('/api/v1/whatsapp/account').set(exec.headers).send({}).expect(403);
    });

    it("verifies the connection and records Meta's reported status", async () => {
      const response = await ctx
        .http()
        .post('/api/v1/whatsapp/account/verify')
        .set(org.admin.headers)
        .expect(200);
      expect(response.body).toMatchObject({
        connectionStatus: 'connected',
        metaVerifiedStatus: 'VERIFIED',
        displayPhone: '+91 98000 00000',
      });
      expect(meta.requests.at(-1)?.auth).toBe('Bearer EAAG-test-access-token-123');
    });

    it('syncs templates with their approval status', async () => {
      const response = await ctx
        .http()
        .post('/api/v1/whatsapp/templates/sync')
        .set(org.admin.headers)
        .expect(200);
      expect(response.body.map((t: { name: string; status: string }) => [t.name, t.status])).toEqual([
        ['diwali_offer', 'pending'],
        ['quotation_followup', 'approved'],
      ]);
    });
  });

  describe('sending rules', () => {
    it('sends approved templates only to contacts who opted in, and records the Meta message id', async () => {
      const template = { name: 'quotation_followup', language: 'en', bodyParameters: ['Priya'] };
      const refused = await ctx
        .http()
        .post('/api/v1/whatsapp/messages')
        .set(exec.headers)
        .send({ to: { leadId }, type: 'template', template })
        .expect(422);
      expect(refused.body.error).toBe('OPT_IN_REQUIRED');
      const consent = await ctx
        .http()
        .post('/api/v1/consents')
        .set(exec.headers)
        .send({
          channel: 'whatsapp',
          contact: '9876500001',
          status: 'opted_in',
          note: 'Ticked the box at the expo',
        })
        .expect(201);
      expect(consent.body).toMatchObject({ source: 'manual', note: 'Ticked the box at the expo' });
      const response = await ctx
        .http()
        .post('/api/v1/whatsapp/messages')
        .set(exec.headers)
        .send({
          to: { leadId },
          type: 'template',
          template: { name: 'quotation_followup', language: 'en', bodyParameters: ['Priya'] },
        })
        .expect(201);
      expect(response.body).toMatchObject({ status: 'sent', wamid: 'wamid.OUT1', direction: 'outbound' });
      expect(meta.requests.at(-1)?.body).toMatchObject({
        to: '919876500001',
        type: 'template',
        template: {
          name: 'quotation_followup',
          components: [{ type: 'body', parameters: [{ type: 'text', text: 'Priya' }] }],
        },
      });
    });

    it('blocks unapproved templates and free text outside the 24-hour window', async () => {
      const pending = await ctx
        .http()
        .post('/api/v1/whatsapp/messages')
        .set(exec.headers)
        .send({ to: { leadId }, type: 'template', template: { name: 'diwali_offer', language: 'en' } })
        .expect(422);
      expect(pending.body.error).toBe('TEMPLATE_NOT_APPROVED');
      const text = await ctx
        .http()
        .post('/api/v1/whatsapp/messages')
        .set(exec.headers)
        .send({ to: { leadId }, type: 'text', text: 'Hello' })
        .expect(422);
      expect(text.body.error).toBe('OUTSIDE_SERVICE_WINDOW');
    });

    it('records Meta failures instead of pretending success', async () => {
      meta.failNextSend();
      const response = await ctx
        .http()
        .post('/api/v1/whatsapp/messages')
        .set(exec.headers)
        .send({
          to: { leadId },
          type: 'template',
          template: { name: 'quotation_followup', language: 'en', bodyParameters: ['Priya'] },
        })
        .expect(502);
      expect(response.body.message).toContain('Message undeliverable');
      const failed = await ctx.db.whatsappMessage.findFirst({ where: { status: 'failed' } });
      expect(failed).toMatchObject({ errorCode: '131026', wamid: null });
    });
  });

  describe('webhook', () => {
    it('answers the verification handshake only with the right token', async () => {
      const ok = await ctx
        .http()
        .get(
          `/api/v1/webhooks/whatsapp/${accountId}?hub.mode=subscribe&hub.verify_token=${VERIFY_TOKEN}&hub.challenge=12345`,
        )
        .expect(200);
      expect(ok.text).toBe('12345');
      await ctx
        .http()
        .get(
          `/api/v1/webhooks/whatsapp/${accountId}?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1`,
        )
        .expect(403);
    });

    it('rejects deliveries with a missing or wrong signature', async () => {
      await webhook(inbound('wamid.IN0', '919876500001', 'hi'), 'sha256=deadbeef').expect(401);
      await ctx.http().post(`/api/v1/webhooks/whatsapp/${accountId}`).send({}).expect(401);
    });

    it('stores inbound messages once, opens the service window and notifies the owner', async () => {
      const payload = inbound('wamid.IN1', '919876500001', 'Please share the price');
      const first = await webhook(payload).expect(200);
      expect(first.body).toEqual({ received: true, duplicate: false });
      const again = await webhook(payload).expect(200);
      expect(again.body).toEqual({ received: true, duplicate: true });
      expect(await ctx.db.whatsappMessage.count({ where: { wamid: 'wamid.IN1' } })).toBe(1);

      const conversations = await ctx
        .http()
        .get('/api/v1/whatsapp/conversations')
        .set(exec.headers)
        .expect(200);
      expect(conversations.body.data[0]).toMatchObject({
        contactWaId: '919876500001',
        serviceWindowOpen: true,
        leadId,
      });
      const notification = await ctx.db.notification.findFirst({
        where: { userId: exec.userId, type: 'whatsapp.message_received' },
      });
      expect(notification).not.toBeNull();

      await ctx
        .http()
        .post('/api/v1/whatsapp/messages')
        .set(exec.headers)
        .send({ to: { leadId }, type: 'text', text: 'Sure, sending now' })
        .expect(201);
    });

    it('applies delivery statuses in order only', async () => {
      const status = (s: string) => ({
        entry: [
          {
            changes: [
              {
                value: {
                  statuses: [{ id: 'wamid.OUT1', status: s, timestamp: `${Math.floor(Date.now() / 1000)}` }],
                },
              },
            ],
          },
        ],
      });
      await webhook(status('read')).expect(200);
      await webhook(status('delivered')).expect(200);
      const message = await ctx.db.whatsappMessage.findUniqueOrThrow({ where: { wamid: 'wamid.OUT1' } });
      expect(message.status).toBe('read');
    });

    it('honours STOP: the contact is opted out and nothing more is sent', async () => {
      await webhook(inbound('wamid.IN2', '919876500001', 'stop')).expect(200);
      const consent = await ctx
        .http()
        .get('/api/v1/consents?channel=whatsapp&contact=9876500001')
        .set(exec.headers)
        .expect(200);
      expect(consent.body).toMatchObject({ contact: '+919876500001', current: 'opted_out' });
      const blocked = await ctx
        .http()
        .post('/api/v1/whatsapp/messages')
        .set(exec.headers)
        .send({ to: { leadId }, type: 'text', text: 'One more thing' })
        .expect(422);
      expect(blocked.body.error).toBe('CONTACT_OPTED_OUT');
    });

    it('keeps conversations private to the organisation', async () => {
      const list = await ctx
        .http()
        .get('/api/v1/whatsapp/conversations')
        .set(other.admin.headers)
        .expect(200);
      expect(list.body.meta.total).toBe(0);
      const conversation = await ctx.db.whatsappConversation.findFirstOrThrow();
      await ctx
        .http()
        .get(`/api/v1/whatsapp/conversations/${conversation.id}/messages`)
        .set(other.admin.headers)
        .expect(404);
    });
  });

  describe('e-mail', () => {
    it('sends through the provider and logs the provider message id', async () => {
      const response = await ctx
        .http()
        .post('/api/v1/emails')
        .set(exec.headers)
        .send({
          to: ['Buyer@Example.test'],
          subject: 'Brochure',
          text: 'Please find our brochure',
          entityType: 'lead',
          entityId: leadId,
        })
        .expect(201);
      expect(response.body).toMatchObject({
        status: 'sent',
        providerMessageId: 'ses-1',
        toAddresses: ['buyer@example.test'],
      });
      expect(email.sent.at(-1)).toMatchObject({ subject: 'Brochure', replyTo: undefined });
    });

    it('e-mails an issued invoice summary to the customer', async () => {
      const customer = await ctx
        .http()
        .post('/api/v1/customers')
        .set(org.admin.headers)
        .send({ name: 'Mail Co', stateCode: '27', email: 'accounts@mailco.example' })
        .expect(201);
      const draft = await ctx
        .http()
        .post('/api/v1/tax-invoices')
        .set(accounts.headers)
        .send({
          customerId: customer.body.id,
          items: [{ description: 'AMC', unitPrice: '10000', gstRate: '18', quantity: 1, hsnCode: '998719' }],
        })
        .expect(201);
      await ctx
        .http()
        .post('/api/v1/emails/documents')
        .set(accounts.headers)
        .send({ documentType: 'tax_invoice', documentId: draft.body.id })
        .expect(404);
      const issued = await ctx
        .http()
        .post(`/api/v1/tax-invoices/${draft.body.id}/issue`)
        .set(accounts.headers)
        .send({})
        .expect(200);
      await ctx
        .http()
        .post('/api/v1/emails/documents')
        .set(accounts.headers)
        .send({ documentType: 'tax_invoice', documentId: draft.body.id })
        .expect(201);
      expect(email.sent.at(-1)).toMatchObject({
        to: ['accounts@mailco.example'],
        subject: expect.stringContaining(issued.body.invoiceNumber),
      });
      expect(email.sent.at(-1)?.text).toContain('₹11,800.00');
      expect(email.sent.at(-1)?.html).toContain('Tax invoice');
      await ctx
        .http()
        .post('/api/v1/emails/documents')
        .set(exec.headers)
        .send({ documentType: 'tax_invoice', documentId: draft.body.id })
        .expect(403);
    });

    it('refuses opted-out recipients and logs provider failures', async () => {
      await ctx
        .http()
        .post('/api/v1/consents')
        .set(exec.headers)
        .send({ channel: 'email', contact: 'NoMail@Example.test', status: 'opted_out' })
        .expect(201);
      const blocked = await ctx
        .http()
        .post('/api/v1/emails')
        .set(exec.headers)
        .send({ to: ['nomail@example.test'], subject: 'x', text: 'y' })
        .expect(422);
      expect(blocked.body).toMatchObject({
        error: 'CONTACT_OPTED_OUT',
        details: { recipients: ['nomail@example.test'] },
      });

      email.fail = true;
      await ctx
        .http()
        .post('/api/v1/emails')
        .set(exec.headers)
        .send({ to: ['someone@example.test'], subject: 'x', text: 'y' })
        .expect(502);
      email.fail = false;
      const failed = await ctx.http().get('/api/v1/emails?status=failed').set(org.admin.headers).expect(200);
      expect(failed.body.data[0]).toMatchObject({ status: 'failed', error: 'Email address is not verified' });
    });

    it('returns 503 when e-mail is not configured', async () => {
      email.configured = false;
      const response = await ctx
        .http()
        .post('/api/v1/emails')
        .set(exec.headers)
        .send({ to: ['a@example.test'], subject: 'x', text: 'y' })
        .expect(503);
      expect(response.body.error).toBe('SERVICE_NOT_CONFIGURED');
      email.configured = true;
    });
  });
});
