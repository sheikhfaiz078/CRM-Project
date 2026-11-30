import { createHmac, createSign, generateKeyPairSync, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { snsStringToSign, SnsHttpClient, type SnsMessage } from '../src/modules/email/ses-events';
import {
  EmailTransport,
  type EmailProviderStatus,
  type OutgoingEmail,
} from '../src/modules/email/email-transport';
import type { Env } from '../src/config/env';
import { WhatsappRetryService } from '../src/modules/whatsapp/whatsapp-retry.service';
import {
  addMember,
  configureGst,
  createOrg,
  resetDatabase,
  type TestOrg,
  type TestUser,
} from './support/fixtures';
import { createTestApp, type TestContext } from './support/test-app';

const META_TOKEN = 'EAAG-messaging-test-token-456';
const APP_SECRET = 'meta-app-secret-messaging';
const TOPIC = 'arn:aws:sns:ap-south-1:123456789012:crm-ses-events';
const CERT_URL = 'https://sns.ap-south-1.amazonaws.com/SimpleNotificationService-test.pem';

/** A stand-in for graph.facebook.com: templates, media, messages; responses can be queued. */
async function startFakeMeta() {
  const requests: { method: string; path: string; body: unknown }[] = [];
  const queue: { status: number; body: unknown }[] = [];
  let base = '';
  let counter = 0;
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks);
      const path = (req.url ?? '').replace(/^\/v[\d.]+\//, '').replace(/^\//, '');
      const isJson = (req.headers['content-type'] ?? '').includes('application/json');
      requests.push({
        method: req.method ?? '',
        path,
        body: isJson && raw.length ? JSON.parse(raw.toString()) : raw.toString('latin1'),
      });
      const json = (status: number, body: unknown) =>
        res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
      if (req.headers.authorization !== `Bearer ${META_TOKEN}`) {
        return json(401, { error: { code: 190, message: 'Invalid OAuth access token' } });
      }
      if (path.startsWith('5550002/message_templates')) {
        return json(200, {
          data: [
            {
              id: 't1',
              name: 'payment_reminder',
              language: 'en',
              status: 'APPROVED',
              category: 'UTILITY',
              components: [{ type: 'BODY', text: 'Dear {{1}}, {{3}} is due on invoice {{2}} by {{4}}.' }],
            },
            {
              id: 't2',
              name: 'invoice_reminder_pdf',
              language: 'en',
              status: 'APPROVED',
              category: 'UTILITY',
              components: [
                { type: 'HEADER', format: 'DOCUMENT' },
                { type: 'BODY', text: 'Dear {{customer}}, invoice {{invoice}} has {{amount}} due.' },
              ],
            },
            {
              id: 't3',
              name: 'promo_image',
              language: 'en',
              status: 'APPROVED',
              category: 'MARKETING',
              components: [
                { type: 'HEADER', format: 'IMAGE' },
                { type: 'BODY', text: 'New arrivals' },
              ],
            },
            {
              id: 't4',
              name: 'follow_up',
              language: 'en',
              status: 'APPROVED',
              category: 'UTILITY',
              components: [{ type: 'BODY', text: 'Hi {{1}}, shall we continue?' }],
            },
          ],
        });
      }
      if (path === '1234567891/media') return json(200, { id: `media-${++counter}` });
      if (req.method === 'GET' && path.startsWith('img-')) {
        return json(200, { url: `${base}/files/${path}`, mime_type: 'image/jpeg', file_size: 8 });
      }
      if (path.startsWith('files/')) {
        res.writeHead(200, { 'Content-Type': 'image/jpeg' }).end(Buffer.from('JPEGDATA'));
        return;
      }
      if (path === '1234567891/messages') {
        const next = queue.shift();
        if (next) return json(next.status, next.body);
        return json(200, { messages: [{ id: `wamid.M${++counter}` }] });
      }
      return json(404, { error: { code: 100, message: 'Unknown path' } });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url: base,
    requests,
    sends: () => requests.filter((r) => r.path === '1234567891/messages'),
    respondNext: (...responses: { status: number; body: unknown }[]) => queue.push(...responses),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

class FakeEmail extends EmailTransport {
  configured = true;
  readonly sent: OutgoingEmail[] = [];
  async send(email: OutgoingEmail): Promise<string> {
    this.sent.push(email);
    return `ses-msg-${this.sent.length}`;
  }
  override async status(env: Env): Promise<EmailProviderStatus> {
    return {
      ...(await super.status(env)),
      configured: true,
      fromAddress: 'billing@demo.test',
      identity: {
        name: 'demo.test',
        type: 'DOMAIN',
        verifiedForSending: true,
        verificationStatus: 'SUCCESS',
        dkimStatus: 'SUCCESS',
        dkimRecords: [{ name: 'abc._domainkey.demo.test', value: 'abc.dkim.amazonses.com' }],
        mailFromDomain: null,
        mailFromStatus: null,
      },
      account: {
        sendingEnabled: true,
        productionAccess: false,
        max24HourSend: 200,
        maxSendRate: 1,
        sentLast24Hours: 3,
      },
    };
  }
}

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });

/** Stands in for SNS's HTTPS endpoints: serves the test signing key and records confirmations. */
class FakeSns extends SnsHttpClient {
  readonly confirmed: string[] = [];
  override async certificate(): Promise<string> {
    return publicKey.export({ type: 'spki', format: 'pem' }).toString();
  }
  override async confirm(url: string): Promise<void> {
    this.confirmed.push(url);
  }
}

function snsMessage(fields: Partial<SnsMessage> & Pick<SnsMessage, 'Type' | 'Message'>): SnsMessage {
  const draft: SnsMessage = {
    MessageId: randomUUID(),
    TopicArn: TOPIC,
    Timestamp: new Date().toISOString(),
    SignatureVersion: '2',
    SigningCertURL: CERT_URL,
    Signature: '',
    ...fields,
  };
  return {
    ...draft,
    Signature: createSign('RSA-SHA256').update(snsStringToSign(draft)).sign(privateKey, 'base64'),
  };
}

describe('WhatsApp inbox, retries, payment reminders and SES events', () => {
  let ctx: TestContext;
  let meta: Awaited<ReturnType<typeof startFakeMeta>>;
  let retries: WhatsappRetryService;
  let org: TestOrg;
  let manager: TestUser;
  let execA: TestUser;
  let execB: TestUser;
  let outsider: TestUser;
  let accounts: TestUser;
  let accountId: string;
  let leadA: string;
  let conversationA: string;
  const email = new FakeEmail();
  const sns = new FakeSns();

  const now = () => `${Math.floor(Date.now() / 1000)}`;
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
  const inbound = (from: string, message: Record<string, unknown>, name = 'Customer') =>
    webhook({
      contacts: [{ wa_id: from, profile: { name } }],
      messages: [{ id: `wamid.IN${randomUUID()}`, from, timestamp: now(), ...message }],
    });
  const postSns = (message: SnsMessage | Record<string, unknown>) =>
    ctx
      .http()
      .post('/api/v1/webhooks/ses')
      .set('Content-Type', 'text/plain; charset=UTF-8')
      .send(JSON.stringify(message));
  const optIn = (who: TestUser, contact: string) =>
    ctx
      .http()
      .post('/api/v1/consents')
      .set(who.headers)
      .send({ channel: 'whatsapp', contact, status: 'opted_in', note: 'Agreed on a phone call' })
      .expect(201);

  beforeAll(async () => {
    meta = await startFakeMeta();
    ctx = await createTestApp(
      (builder) =>
        builder
          .overrideProvider(EmailTransport)
          .useValue(email)
          .overrideProvider(SnsHttpClient)
          .useValue(sns),
      {
        WHATSAPP_GRAPH_BASE_URL: meta.url,
        SES_EVENTS_TOPIC_ARN: TOPIC,
        PUBLIC_API_URL: 'https://api.example.test',
      },
    );
    retries = ctx.app.get(WhatsappRetryService);
    await resetDatabase(ctx.db);
    org = await createOrg(ctx);
    await configureGst(ctx, org);
    manager = await addMember(ctx, org, ['sales_manager']);
    execA = await addMember(ctx, org, ['sales_executive'], { managerUserId: manager.userId });
    execB = await addMember(ctx, org, ['sales_executive'], { managerUserId: manager.userId });
    outsider = await addMember(ctx, org, ['sales_executive']);
    accounts = await addMember(ctx, org, ['accounts']);

    const account = await ctx
      .http()
      .put('/api/v1/whatsapp/account')
      .set(org.admin.headers)
      .send({
        wabaId: '5550002',
        phoneNumberId: '1234567891',
        accessToken: META_TOKEN,
        appSecret: APP_SECRET,
        webhookVerifyToken: 'messaging-verify-token-1',
      })
      .expect(200);
    accountId = account.body.id;
    expect(account.body.webhookUrl).toBe(`https://api.example.test/api/v1/webhooks/whatsapp/${accountId}`);
    await ctx.http().post('/api/v1/whatsapp/templates/sync').set(org.admin.headers).expect(200);
    const lead = await ctx
      .http()
      .post('/api/v1/leads')
      .set(execA.headers)
      .send({ contactName: 'Meera', mobile: '9811100001' })
      .expect(201);
    leadA = lead.body.id;
    await ctx
      .http()
      .post('/api/v1/leads')
      .set(execB.headers)
      .send({ contactName: 'Vikram', mobile: '9811100002' })
      .expect(201);
  });

  afterAll(async () => {
    await ctx.close();
    await meta.close();
  });

  describe('access follows assignment', () => {
    it('lists templates with the values they need and whether the CRM can send them', async () => {
      const templates = await ctx.http().get('/api/v1/whatsapp/templates').set(execA.headers).expect(200);
      const byName = Object.fromEntries(templates.body.map((t: { name: string }) => [t.name, t]));
      expect(byName.payment_reminder).toMatchObject({
        parameters: ['1', '2', '3', '4'],
        header: 'NONE',
        sendable: true,
      });
      expect(byName.invoice_reminder_pdf).toMatchObject({
        parameters: ['customer', 'invoice', 'amount'],
        header: 'DOCUMENT',
      });
      expect(byName.promo_image).toMatchObject({ sendable: false, unsupportedReason: 'its header is image' });
    });

    it('lets executives see and message only their own conversations', async () => {
      await optIn(execA, '9811100001');
      const sent = await ctx
        .http()
        .post('/api/v1/whatsapp/messages')
        .set(execA.headers)
        .send({
          to: { leadId: leadA },
          type: 'template',
          template: { name: 'follow_up', language: 'en', bodyParameters: ['Meera'] },
        })
        .expect(201);
      expect(sent.body).toMatchObject({
        status: 'sent',
        attempts: 1,
        content: { text: 'Hi Meera, shall we continue?' },
      });
      conversationA = sent.body.conversationId;

      const mine = await ctx.http().get('/api/v1/whatsapp/conversations').set(execA.headers).expect(200);
      expect(mine.body.data.map((c: { id: string }) => c.id)).toEqual([conversationA]);
      const theirs = await ctx.http().get('/api/v1/whatsapp/conversations').set(execB.headers).expect(200);
      expect(theirs.body.meta.total).toBe(0);
      await ctx.http().get(`/api/v1/whatsapp/conversations/${conversationA}`).set(execB.headers).expect(404);
      await ctx
        .http()
        .get(`/api/v1/whatsapp/conversations/${conversationA}/messages`)
        .set(execB.headers)
        .expect(404);
      await ctx
        .http()
        .post(`/api/v1/whatsapp/conversations/${conversationA}/messages`)
        .set(execB.headers)
        .send({ type: 'text', text: 'Hello' })
        .expect(404);
      await ctx
        .http()
        .post('/api/v1/whatsapp/messages')
        .set(execB.headers)
        .send({ to: { leadId: leadA }, type: 'text', text: 'Hello' })
        .expect(404);
      const raw = await ctx
        .http()
        .post('/api/v1/whatsapp/messages')
        .set(execB.headers)
        .send({ to: { phone: '+919811100001' }, type: 'text', text: 'Hello' })
        .expect(403);
      expect(raw.body.error).toBe('NOT_ASSIGNED');

      // The manager sees the team's conversations; someone outside the team does not.
      const team = await ctx.http().get('/api/v1/whatsapp/conversations').set(manager.headers).expect(200);
      expect(team.body.data.map((c: { id: string }) => c.id)).toContain(conversationA);
      const other = await ctx.http().get('/api/v1/whatsapp/conversations').set(outsider.headers).expect(200);
      expect(other.body.meta.total).toBe(0);
      const detail = await ctx
        .http()
        .get(`/api/v1/whatsapp/conversations/${conversationA}`)
        .set(execA.headers)
        .expect(200);
      expect(detail.body).toMatchObject({
        canSend: true,
        canAssign: false,
        consent: { status: 'opted_in', source: 'manual', note: 'Agreed on a phone call' },
        lead: { id: leadA },
        assignedTo: { id: execA.userId },
      });
    });

    it('leaves new numbers unassigned for managers, who assign them within their team', async () => {
      await inbound(
        '919811100009',
        { type: 'text', text: { body: 'Do you sell rowing machines?' } },
        'Unknown Gym',
      ).expect(200);
      const conversation = await ctx.db.whatsappConversation.findFirstOrThrow({
        where: { contactWaId: '919811100009' },
      });
      expect(conversation).toMatchObject({ assignedToId: null, leadId: null, unreadCount: 1 });
      const told = await ctx.db.notification.findMany({
        where: { type: 'whatsapp.message_received', entityId: conversation.id },
        select: { userId: true },
      });
      expect(told.map((n) => n.userId).sort()).toEqual([manager.userId, org.admin.userId].sort());

      const execList = await ctx
        .http()
        .get('/api/v1/whatsapp/conversations?assigned=unassigned')
        .set(execA.headers)
        .expect(200);
      expect(execList.body.meta.total).toBe(0);
      const managerList = await ctx
        .http()
        .get('/api/v1/whatsapp/conversations?assigned=unassigned')
        .set(manager.headers)
        .expect(200);
      expect(managerList.body.data[0]).toMatchObject({
        id: conversation.id,
        unreadCount: 1,
        serviceWindowOpen: true,
      });

      await ctx
        .http()
        .patch(`/api/v1/whatsapp/conversations/${conversation.id}`)
        .set(manager.headers)
        .send({ assignedToId: outsider.userId })
        .expect(403);
      await ctx
        .http()
        .patch(`/api/v1/whatsapp/conversations/${conversation.id}`)
        .set(execA.headers)
        .send({ assignedToId: execA.userId })
        .expect(403);
      const assigned = await ctx
        .http()
        .patch(`/api/v1/whatsapp/conversations/${conversation.id}`)
        .set(manager.headers)
        .send({ assignedToId: execB.userId })
        .expect(200);
      expect(assigned.body.assignedTo).toEqual({ id: execB.userId, name: expect.any(String) });
      expect(
        await ctx.db.notification.count({
          where: { userId: execB.userId, type: 'whatsapp.conversation_assigned' },
        }),
      ).toBe(1);

      const summary = await ctx.http().get('/api/v1/whatsapp/inbox-summary').set(execB.headers).expect(200);
      expect(summary.body).toMatchObject({ unreadConversations: 1, assignedToMe: 1 });
      await ctx
        .http()
        .post(`/api/v1/whatsapp/conversations/${conversation.id}/read`)
        .set(execB.headers)
        .expect(200);
      const reply = await ctx
        .http()
        .post(`/api/v1/whatsapp/conversations/${conversation.id}/messages`)
        .set(execB.headers)
        .send({ type: 'text', text: 'Yes, we do. Shall I send a quotation?' })
        .expect(201);
      expect(reply.body).toMatchObject({ status: 'sent', type: 'text' });
      expect(
        (await ctx.http().get('/api/v1/whatsapp/inbox-summary').set(execB.headers).expect(200)).body,
      ).toMatchObject({
        unreadConversations: 0,
      });
    });
  });

  describe('incoming messages', () => {
    it('stores photos, button replies and reactions, and serves photos through the API', async () => {
      await inbound('919811100001', {
        type: 'image',
        image: { id: 'img-77', mime_type: 'image/jpeg', caption: 'Our floor plan' },
      }).expect(200);
      await inbound('919811100001', { type: 'button', button: { text: 'Call me', payload: 'CALL' } }).expect(
        200,
      );
      await inbound('919811100001', {
        type: 'reaction',
        reaction: { message_id: 'wamid.x', emoji: 'ok' },
      }).expect(200);
      const messages = await ctx
        .http()
        .get(`/api/v1/whatsapp/conversations/${conversationA}/messages`)
        .set(execA.headers)
        .expect(200);
      const types = messages.body.map((m: { type: string }) => m.type);
      expect(types).toEqual(expect.arrayContaining(['template', 'image', 'interactive', 'reaction']));
      expect(messages.body.every((m: Record<string, unknown>) => !('payload' in m))).toBe(true);
      const photo = messages.body.find((m: { type: string }) => m.type === 'image');
      expect(photo.content).toMatchObject({
        text: 'Our floor plan',
        media: { id: 'img-77', mimeType: 'image/jpeg' },
      });

      const file = await ctx
        .http()
        .get(`/api/v1/whatsapp/messages/${photo.id}/media`)
        .set(execA.headers)
        .expect(200);
      expect(file.headers['content-type']).toBe('image/jpeg');
      expect(Buffer.from(file.body).toString()).toBe('JPEGDATA');
      await ctx.http().get(`/api/v1/whatsapp/messages/${photo.id}/media`).set(execB.headers).expect(404);
      const conversation = await ctx.db.whatsappConversation.findUniqueOrThrow({
        where: { id: conversationA },
      });
      expect(conversation.unreadCount).toBe(3);
    });

    it("records marketing opt-outs made in WhatsApp's own settings", async () => {
      await webhook({
        user_preferences: [
          { wa_id: '919811100001', category: 'marketing_messages', value: 'stop', timestamp: now() },
        ],
      }).expect(200);
      const blocked = await ctx
        .http()
        .post(`/api/v1/whatsapp/conversations/${conversationA}/messages`)
        .set(execA.headers)
        .send({ type: 'text', text: 'Any update?' })
        .expect(422);
      expect(blocked.body.error).toBe('CONTACT_OPTED_OUT');
      await webhook({
        user_preferences: [
          { wa_id: '919811100001', category: 'marketing_messages', value: 'resume', timestamp: now() },
        ],
      }).expect(200);
      const consent = await ctx
        .http()
        .get('/api/v1/consents?channel=whatsapp&contact=9811100001')
        .set(execA.headers)
        .expect(200);
      expect(consent.body.current).toBe('opted_in');
      expect(consent.body.history[1]).toMatchObject({
        status: 'opted_out',
        note: 'Stopped marketing messages in WhatsApp',
      });
    });
  });

  describe('template checks and retries', () => {
    const template = { name: 'follow_up', language: 'en', bodyParameters: ['Meera'] };
    const send = (body: Record<string, unknown> = { type: 'template', template }) =>
      ctx
        .http()
        .post(`/api/v1/whatsapp/conversations/${conversationA}/messages`)
        .set(execA.headers)
        .send(body);

    beforeAll(async () => {
      // Outside the 24-hour window, so only templates are allowed.
      await ctx.db.whatsappConversation.update({
        where: { id: conversationA },
        data: { lastInboundAt: null },
      });
    });

    it('checks template values before calling Meta', async () => {
      const before = meta.sends().length;
      const wrong = await send({
        type: 'template',
        template: { ...template, bodyParameters: ['a', 'b'] },
      }).expect(422);
      expect(wrong.body).toMatchObject({
        error: 'TEMPLATE_PARAMETERS',
        message: expect.stringContaining('needs 1 value'),
      });
      const image = await send({
        type: 'template',
        template: { name: 'promo_image', language: 'en' },
      }).expect(422);
      expect(image.body.error).toBe('TEMPLATE_NOT_SUPPORTED');
      const document = await send({
        type: 'template',
        template: { name: 'invoice_reminder_pdf', language: 'en', bodyParameters: ['a', 'b', 'c'] },
      }).expect(422);
      expect(document.body.error).toBe('TEMPLATE_NEEDS_DOCUMENT');
      expect(meta.sends().length).toBe(before);
    });

    it('queues temporary Meta failures and resends the same request automatically', async () => {
      meta.respondNext({ status: 429, body: { error: { code: 130429, message: 'Rate limit hit' } } });
      const queued = await send().expect(202);
      expect(queued.body).toMatchObject({ status: 'queued', attempts: 1, errorCode: '130429', wamid: null });
      const firstRequest = meta.sends().at(-1)!.body;
      const dueAt = new Date(queued.body.nextAttemptAt).getTime();
      expect(dueAt - Date.now()).toBeGreaterThan(20_000);
      expect(
        (await ctx.http().get('/api/v1/whatsapp/inbox-summary').set(execA.headers)).body.queuedMessages,
      ).toBe(1);

      expect(await retries.runDue(new Date())).toBe(0);
      expect(await retries.runDue(new Date(dueAt + 1))).toBe(1);
      const sent = await ctx.db.whatsappMessage.findUniqueOrThrow({ where: { id: queued.body.id } });
      expect(sent).toMatchObject({ status: 'sent', attempts: 2, errorCode: null, nextAttemptAt: null });
      expect(sent.wamid).toMatch(/^wamid\.M/);
      expect(meta.sends().at(-1)!.body).toEqual(firstRequest);
      const activity = await ctx.db.leadActivity.count({
        where: { leadId: leadA, data: { path: ['messageId'], equals: queued.body.id } },
      });
      expect(activity).toBe(1);
    });

    it('gives up after five attempts, and a person can send it again', async () => {
      const outage = { status: 503, body: { error: { code: 131016, message: 'Service unavailable' } } };
      meta.respondNext(outage, outage, outage, outage, outage);
      const queued = await send().expect(202);
      for (let attempt = 2; attempt <= 5; attempt++) {
        const row = await ctx.db.whatsappMessage.findUniqueOrThrow({ where: { id: queued.body.id } });
        expect(row).toMatchObject({ status: 'queued', attempts: attempt - 1 });
        await retries.runDue(new Date(row.nextAttemptAt!.getTime() + 1));
      }
      const failed = await ctx.db.whatsappMessage.findUniqueOrThrow({ where: { id: queued.body.id } });
      expect(failed).toMatchObject({
        status: 'failed',
        attempts: 5,
        nextAttemptAt: null,
        errorCode: '131016',
      });

      const log = await ctx
        .http()
        .get('/api/v1/whatsapp/messages?status=failed')
        .set(manager.headers)
        .expect(200);
      expect(log.body.data.map((m: { id: string }) => m.id)).toContain(queued.body.id);
      const elsewhere = await ctx
        .http()
        .get('/api/v1/whatsapp/messages?status=failed')
        .set(execB.headers)
        .expect(200);
      expect(elsewhere.body.meta.total).toBe(0);

      const again = await ctx
        .http()
        .post(`/api/v1/whatsapp/messages/${queued.body.id}/retry`)
        .set(execA.headers)
        .expect(200);
      expect(again.body).toMatchObject({ id: queued.body.id, status: 'sent', attempts: 6 });
      await ctx
        .http()
        .post(`/api/v1/whatsapp/messages/${queued.body.id}/retry`)
        .set(execA.headers)
        .expect(422);
    });

    it('never retries a send whose outcome is unknown', async () => {
      meta.respondNext({ status: 200, body: {} });
      const response = await send().expect(502);
      expect(response.body.message).toContain('without a message id');
      const row = await ctx.db.whatsappMessage.findFirstOrThrow({
        where: { errorCode: 'NETWORK_UNCERTAIN' },
      });
      expect(row).toMatchObject({ status: 'failed', nextAttemptAt: null });
    });

    it('cancels a queued retry when the contact opts out meanwhile', async () => {
      meta.respondNext({ status: 429, body: { error: { code: 4, message: 'Too many calls' } } });
      const queued = await send().expect(202);
      await inbound('919811100001', { type: 'text', text: { body: 'STOP' } }).expect(200);
      const calls = meta.sends().length;
      await retries.runDue(new Date(new Date(queued.body.nextAttemptAt).getTime() + 1));
      const row = await ctx.db.whatsappMessage.findUniqueOrThrow({ where: { id: queued.body.id } });
      expect(row).toMatchObject({ status: 'failed', errorCode: 'CONTACT_OPTED_OUT' });
      expect(meta.sends().length).toBe(calls);
      await inbound('919811100001', { type: 'text', text: { body: 'start' } }).expect(200);
    });

    it('marks sends interrupted by a restart for a person to check', async () => {
      const stuck = await ctx.db.whatsappMessage.create({
        data: {
          organizationId: org.organizationId,
          conversationId: conversationA,
          direction: 'outbound',
          type: 'text',
          content: { text: 'Lost in a crash' },
          status: 'pending',
          statusAt: new Date(Date.now() - 11 * 60_000),
        },
      });
      await retries.runDue(new Date());
      expect(await ctx.db.whatsappMessage.findUniqueOrThrow({ where: { id: stuck.id } })).toMatchObject({
        status: 'failed',
        errorCode: 'INTERRUPTED',
      });
    });
  });

  describe('payment reminders', () => {
    let invoiceId: string;
    let invoiceNumber: string;

    beforeAll(async () => {
      const customer = await ctx
        .http()
        .post('/api/v1/customers')
        .set(org.admin.headers)
        .send({
          name: 'Asha <b>Rao</b>',
          companyName: 'Rao Gyms',
          stateCode: '27',
          email: 'asha@raogyms.test',
          mobile: '9811100003',
        })
        .expect(201);
      const draft = await ctx
        .http()
        .post('/api/v1/tax-invoices')
        .set(accounts.headers)
        .send({
          customerId: customer.body.id,
          items: [
            {
              description: 'Annual maintenance',
              unitPrice: '10000',
              gstRate: '18',
              quantity: 1,
              hsnCode: '998719',
            },
          ],
        })
        .expect(201);
      invoiceId = draft.body.id;
      const issued = await ctx
        .http()
        .post(`/api/v1/tax-invoices/${invoiceId}/issue`)
        .set(accounts.headers)
        .send({})
        .expect(200);
      invoiceNumber = issued.body.invoiceNumber;
    });

    it('e-mails a branded reminder with the balance, bank details and the invoice PDF', async () => {
      const response = await ctx
        .http()
        .post(`/api/v1/tax-invoices/${invoiceId}/reminders`)
        .set(accounts.headers)
        .send({ channel: 'email', message: 'Gentle reminder from our accounts team.' })
        .expect(201);
      expect(response.body).toMatchObject({ channel: 'email', status: 'sent' });
      const sent = email.sent.at(-1)!;
      expect(sent.to).toEqual(['asha@raogyms.test']);
      expect(sent.subject).toBe(
        `Payment reminder: invoice ${invoiceNumber} from Test Traders Private Limited`,
      );
      expect(sent.html).toContain('₹11,800.00');
      expect(sent.html).toContain('Dear Asha &lt;b&gt;Rao&lt;/b&gt;,');
      expect(sent.html).not.toContain('<b>Rao</b>');
      expect(sent.text).toContain('Balance due: ₹11,800.00');
      expect(sent.text).toContain('IFSC: TEST0000001');
      expect(sent.text).toContain('Gentle reminder from our accounts team.');
      expect(sent.attachments?.[0]).toMatchObject({ contentType: 'application/pdf' });
      expect(sent.tags).toEqual({ log_id: response.body.emailLog.id, template: 'payment_reminder' });

      await ctx
        .http()
        .post(`/api/v1/tax-invoices/${invoiceId}/reminders`)
        .set(execA.headers)
        .send({ channel: 'email' })
        .expect(403);
    });

    it('sends WhatsApp reminders as a template outside the window and the PDF inside it', async () => {
      const send = (body: Record<string, unknown>) =>
        ctx
          .http()
          .post(`/api/v1/tax-invoices/${invoiceId}/reminders`)
          .set(accounts.headers)
          .send({ channel: 'whatsapp', ...body });
      expect((await send({}).expect(422)).body.error).toBe('OUTSIDE_SERVICE_WINDOW');
      const suggestion = await ctx
        .http()
        .get(`/api/v1/tax-invoices/${invoiceId}/reminders/suggestion`)
        .set(accounts.headers)
        .expect(200);
      expect(suggestion.body.parameters.slice(0, 3)).toEqual([
        'Asha <b>Rao</b>',
        invoiceNumber,
        '₹11,800.00',
      ]);
      const template = {
        name: 'payment_reminder',
        language: 'en',
        bodyParameters: suggestion.body.parameters,
      };
      expect((await send({ template }).expect(422)).body.error).toBe('OPT_IN_REQUIRED');
      await optIn(org.admin, '9811100003');

      const uploads = meta.requests.filter((r) => r.path === '1234567891/media').length;
      const plain = await send({ template }).expect(201);
      expect(plain.body).toMatchObject({
        channel: 'whatsapp',
        status: 'sent',
        whatsappMessage: { type: 'template' },
      });
      expect(meta.sends().at(-1)!.body).toMatchObject({
        to: '919811100003',
        type: 'template',
        template: { name: 'payment_reminder', components: [{ type: 'body' }] },
      });
      expect(meta.requests.filter((r) => r.path === '1234567891/media').length).toBe(uploads);

      const withPdf = await send({
        template: {
          name: 'invoice_reminder_pdf',
          language: 'en',
          bodyParameters: ['Asha', invoiceNumber, '₹11,800.00'],
        },
      }).expect(201);
      expect(withPdf.body.whatsappMessage.type).toBe('document');
      const pdfRequest = meta.sends().at(-1)!.body as {
        template: { components: { type: string; parameters: Record<string, unknown>[] }[] };
      };
      expect(pdfRequest.template.components[0]).toMatchObject({
        type: 'header',
        parameters: [{ type: 'document' }],
      });
      expect(pdfRequest.template.components[1].parameters[0]).toEqual({
        type: 'text',
        parameter_name: 'customer',
        text: 'Asha',
      });

      await ctx.db.whatsappConversation.updateMany({
        where: { contactWaId: '919811100003' },
        data: { lastInboundAt: new Date() },
      });
      const inside = await send({}).expect(201);
      expect(inside.body.whatsappMessage).toMatchObject({
        type: 'document',
        content: { purpose: 'payment_reminder' },
      });
      expect(meta.sends().at(-1)!.body).toMatchObject({
        type: 'document',
        document: { caption: suggestion.body.caption, filename: expect.stringMatching(/^Invoice-INV-/) },
      });

      // Delivery and read receipts show on the reminder history.
      const wamid = inside.body.whatsappMessage.wamid;
      await webhook({ statuses: [{ id: wamid, status: 'delivered', timestamp: now() }] }).expect(200);
      await webhook({ statuses: [{ id: wamid, status: 'read', timestamp: now() }] }).expect(200);
      const history = await ctx
        .http()
        .get(`/api/v1/tax-invoices/${invoiceId}/reminders`)
        .set(accounts.headers)
        .expect(200);
      expect(history.body).toHaveLength(4);
      expect(history.body[0]).toMatchObject({
        channel: 'whatsapp',
        balanceDue: '11800',
        whatsappMessage: { status: 'read', readAt: expect.any(String), deliveredAt: expect.any(String) },
      });
      expect(history.body[3]).toMatchObject({ channel: 'email', emailLog: { status: 'sent' } });
    });

    it('refuses reminders once the invoice is paid', async () => {
      const invoice = await ctx.db.taxInvoice.findUniqueOrThrow({ where: { id: invoiceId } });
      await ctx
        .http()
        .post('/api/v1/payments')
        .set(accounts.headers)
        .send({
          taxInvoiceId: invoiceId,
          amount: '11800',
          paidOn: invoice.invoiceDate!.toISOString().slice(0, 10),
          method: 'upi',
          reference: 'UTR778899',
        })
        .expect(201);
      const response = await ctx
        .http()
        .post(`/api/v1/tax-invoices/${invoiceId}/reminders`)
        .set(accounts.headers)
        .send({ channel: 'email' })
        .expect(422);
      expect(response.body.error).toBe('NOTHING_DUE');
    });
  });

  describe('Amazon SES delivery events', () => {
    let logId: string;
    let providerMessageId: string;

    beforeAll(async () => {
      const sent = await ctx
        .http()
        .post('/api/v1/emails')
        .set(manager.headers)
        .send({
          to: ['buyer@events.test'],
          subject: 'Brochure',
          text: 'Dear Buyer,\n\nOur brochure is attached.',
        })
        .expect(201);
      logId = sent.body.id;
      providerMessageId = sent.body.providerMessageId;
      expect(email.sent.at(-1)!.html).toContain('Our brochure is attached.');
    });

    it('confirms the SNS subscription and rejects foreign or forged messages', async () => {
      const confirmation = snsMessage({
        Type: 'SubscriptionConfirmation',
        Message: 'You have chosen to subscribe',
        Token: 'token-1',
        SubscribeURL: 'https://sns.ap-south-1.amazonaws.com/?Action=ConfirmSubscription&Token=token-1',
      });
      expect((await postSns(confirmation).expect(200)).body).toEqual({ confirmed: true });
      expect(sns.confirmed).toEqual([confirmation.SubscribeURL]);

      const delivery = JSON.stringify({ eventType: 'Delivery', mail: { messageId: providerMessageId } });
      await postSns(
        snsMessage({
          Type: 'Notification',
          Message: delivery,
          TopicArn: 'arn:aws:sns:ap-south-1:999999999999:other',
        }),
      ).expect(403);
      await postSns({
        ...snsMessage({ Type: 'Notification', Message: delivery }),
        Message: '{"eventType":"Bounce"}',
      }).expect(401);
      await postSns(
        snsMessage({ Type: 'Notification', Message: delivery, SigningCertURL: 'https://evil.test/cert.pem' }),
      ).expect(401);
      await postSns({ hello: 'world' }).expect(422);
      expect((await ctx.db.emailLog.findUniqueOrThrow({ where: { id: logId } })).status).toBe('sent');
    });

    it('records delivery once and keeps the event history', async () => {
      const event = snsMessage({
        Type: 'Notification',
        Message: JSON.stringify({
          eventType: 'Delivery',
          mail: { messageId: providerMessageId, tags: { log_id: [logId] } },
          delivery: {
            timestamp: new Date().toISOString(),
            recipients: ['buyer@events.test'],
            smtpResponse: '250 2.0.0 OK',
          },
        }),
      });
      expect((await postSns(event).expect(200)).body).toEqual({ received: true, duplicate: false });
      expect((await postSns(event).expect(200)).body).toEqual({ received: true, duplicate: true });
      const log = await ctx.http().get(`/api/v1/emails/${logId}`).set(manager.headers).expect(200);
      expect(log.body).toMatchObject({ status: 'delivered', statusDetail: '250 2.0.0 OK' });
      expect(log.body.events).toHaveLength(1);
      expect(log.body.events[0]).toMatchObject({ eventType: 'delivery', recipients: ['buyer@events.test'] });
    });

    it('records bounces with the reason; a late delivery event does not hide them', async () => {
      const sent = await ctx
        .http()
        .post('/api/v1/emails')
        .set(manager.headers)
        .send({ to: ['gone@events.test'], subject: 'Offer', text: 'Hello' })
        .expect(201);
      const mail = { messageId: sent.body.providerMessageId };
      await postSns(
        snsMessage({
          Type: 'Notification',
          Message: JSON.stringify({
            eventType: 'Bounce',
            mail,
            bounce: {
              bounceType: 'Permanent',
              bounceSubType: 'NoEmail',
              bouncedRecipients: [
                { emailAddress: 'gone@events.test', diagnosticCode: 'smtp; 550 5.1.1 user unknown' },
              ],
            },
          }),
        }),
      ).expect(200);
      await postSns(
        snsMessage({ Type: 'Notification', Message: JSON.stringify({ eventType: 'Delivery', mail }) }),
      ).expect(200);
      const log = await ctx.db.emailLog.findUniqueOrThrow({ where: { id: sent.body.id } });
      expect(log).toMatchObject({
        status: 'bounced',
        statusDetail: 'Permanent (NoEmail): smtp; 550 5.1.1 user unknown',
      });
      const bounced = await ctx.http().get('/api/v1/emails?status=bounced').set(manager.headers).expect(200);
      expect(bounced.body.data.map((e: { id: string }) => e.id)).toEqual([sent.body.id]);
    });

    it('opts out recipients who mark an e-mail as spam', async () => {
      await postSns(
        snsMessage({
          Type: 'Notification',
          Message: JSON.stringify({
            notificationType: 'Complaint',
            mail: { messageId: providerMessageId },
            complaint: {
              complainedRecipients: [{ emailAddress: 'Buyer@Events.test' }],
              complaintFeedbackType: 'abuse',
            },
          }),
        }),
      ).expect(200);
      expect((await ctx.db.emailLog.findUniqueOrThrow({ where: { id: logId } })).status).toBe('complained');
      const blocked = await ctx
        .http()
        .post('/api/v1/emails')
        .set(manager.headers)
        .send({ to: ['buyer@events.test'], subject: 'Again', text: 'Hello' })
        .expect(422);
      expect(blocked.body.error).toBe('CONTACT_OPTED_OUT');
      const consent = await ctx.db.contactConsent.findFirstOrThrow({
        where: { contactValue: 'buyer@events.test' },
      });
      expect(consent).toMatchObject({ status: 'opted_out', source: 'email_complaint' });
    });

    it('matches early events by the log tag and ignores e-mails it does not know', async () => {
      const early = await ctx.db.emailLog.create({
        data: {
          organizationId: org.organizationId,
          toAddresses: ['x@events.test'],
          subject: 'Early',
          template: 'custom',
          status: 'sending',
        },
      });
      await postSns(
        snsMessage({
          Type: 'Notification',
          Message: JSON.stringify({
            eventType: 'Send',
            mail: { messageId: 'ses-early-1', tags: { log_id: [early.id] } },
          }),
        }),
      ).expect(200);
      expect(await ctx.db.emailLog.findUniqueOrThrow({ where: { id: early.id } })).toMatchObject({
        status: 'sent',
        providerMessageId: 'ses-early-1',
      });
      const unknown = await postSns(
        snsMessage({
          Type: 'Notification',
          Message: JSON.stringify({ eventType: 'Delivery', mail: { messageId: 'not-ours' } }),
        }),
      ).expect(200);
      expect(unknown.body).toEqual({ received: true, matched: false });
    });

    it('reports the SES set-up to administrators only', async () => {
      const status = await ctx.http().get('/api/v1/emails/status').set(org.admin.headers).expect(200);
      expect(status.body).toMatchObject({
        provider: 'amazon_ses',
        configured: true,
        eventsTopicConfigured: true,
        identity: { name: 'demo.test', verifiedForSending: true, dkimStatus: 'SUCCESS' },
        account: { productionAccess: false },
        eventsWebhook: { url: 'https://api.example.test/api/v1/webhooks/ses' },
      });
      await ctx.http().get('/api/v1/emails/status').set(execA.headers).expect(403);
    });
  });
});
