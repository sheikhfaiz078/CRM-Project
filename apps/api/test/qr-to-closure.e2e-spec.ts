import { FollowUpReminderService } from '../src/modules/follow-ups/follow-up-reminders.service';
import { addMember, createOrg, resetDatabase, type TestOrg, type TestUser } from './support/fixtures';
import { createTestApp, type TestContext } from './support/test-app';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The whole lead journey against the real API and PostgreSQL:
 * QR campaign → scan → enquiry → lead → assignment → notes and follow-up reminders → transfer → closure,
 * plus search, export and the history shown on the lead page.
 */
describe('Journey: QR scan to lead closure', () => {
  let ctx: TestContext;
  let org: TestOrg;
  let manager: TestUser;
  let execA: TestUser;
  let execB: TestUser;
  let productId: string;
  let campaignId: string;
  let code: string;
  let leadId: string;
  let followUpId: string;
  let ip = 10;
  /** Each request from a different visitor (the API trusts X-Forwarded-For from the local web server). */
  const visitor = () => ({ 'X-Forwarded-For': `203.0.113.${ip++}` });

  beforeAll(async () => {
    ctx = await createTestApp(undefined, { QR_FORM_MIN_FILL_SECONDS: '1' });
    await resetDatabase(ctx.db);
    org = await createOrg(ctx, 'Journey Fitness');
    manager = await addMember(ctx, org, ['sales_manager'], { name: 'Meera Manager' });
    execA = await addMember(ctx, org, ['sales_executive'], {
      managerUserId: manager.userId,
      name: 'Arjun Exec',
    });
    execB = await addMember(ctx, org, ['sales_executive'], {
      managerUserId: manager.userId,
      name: 'Bina Exec',
    });
    const product = await ctx
      .http()
      .post('/api/v1/products')
      .set(org.admin.headers)
      .send({
        sku: 'BIKE-9',
        name: 'Spin Bike 9',
        description: 'Commercial spin bike',
        sellingPrice: '45000',
        purchasePrice: '30000',
        gstRate: '18',
        specifications: [{ attribute: 'Flywheel', value: '22', unit: 'kg' }],
      })
      .expect(201);
    productId = product.body.id;
  });

  afterAll(() => ctx.close());

  it('1. a manager creates a campaign with its own landing page and a product-specific QR code', async () => {
    const response = await ctx
      .http()
      .post('/api/v1/qr-campaigns')
      .set(manager.headers)
      .send({
        name: 'Gym Expo Mumbai',
        channel: 'exhibition',
        landingTitle: 'Get a quote for Spin Bike 9',
        landingDescription: 'Leave your details and our team will call you within a day.',
        thankYouMessage: 'Thanks! Arjun from our team will call you shortly.',
        brandColor: '#0F766E',
        askQuantity: true,
        requireEmail: true,
        mainCode: {
          label: 'Stall standee',
          productId,
          assignmentMode: 'fixed',
          fixedAssigneeId: execA.userId,
        },
      })
      .expect(201);
    campaignId = response.body.id;
    code = response.body.codes[0].code;
    expect(response.body.codes[0]).toMatchObject({
      product: { id: productId },
      fixedAssignee: { id: execA.userId },
    });
    expect(response.body.codes[0].publicUrl).toBe(`https://crm.example.test/q/${code}`);

    const png = await ctx
      .http()
      .get(`/api/v1/qr-codes/${response.body.codes[0].id}/image?format=png`)
      .set(manager.headers)
      .buffer(true)
      .expect(200);
    expect(png.headers['content-type']).toBe('image/png');
    expect((png.body as Buffer).subarray(1, 4).toString()).toBe('PNG');
  });

  it('2. scanning opens the campaign landing page (product details, no prices) and counts the scan', async () => {
    const form = await ctx.http().get(`/api/v1/public/qr/${code}`).set(visitor()).expect(200);
    expect(form.body).toMatchObject({
      organizationName: 'Journey Fitness',
      landing: {
        title: 'Get a quote for Spin Bike 9',
        brandColor: '#0F766E',
        fields: { company: true, email: true, emailRequired: true, city: true, quantity: true },
      },
      product: { name: 'Spin Bike 9', specifications: [{ attribute: 'Flywheel', value: '22', unit: 'kg' }] },
    });
    expect(JSON.stringify(form.body)).not.toMatch(/45000|30000|Arjun/);
    const stored = await ctx.db.qrCode.findUniqueOrThrow({ where: { code } });
    expect(stored.scanCount).toBe(1);
  });

  it('3. spam protection rejects instant posts, forged tokens, honeypots and missing required fields', async () => {
    const form = await ctx.http().get(`/api/v1/public/qr/${code}?preview=true`).expect(200);
    const body = {
      name: 'Rohan Desai',
      mobile: '9812345678',
      email: 'rohan@example.test',
      formToken: form.body.formToken,
    };

    const tooFast = await ctx
      .http()
      .post(`/api/v1/public/qr/${code}/submissions`)
      .set(visitor())
      .send(body)
      .expect(400);
    expect(tooFast.body.error).toBe('SUBMISSION_REJECTED');
    await wait(1100);
    const forged = await ctx
      .http()
      .post(`/api/v1/public/qr/${code}/submissions`)
      .set(visitor())
      .send({ ...body, formToken: `${Date.now() - 5000}.forged` })
      .expect(400);
    expect(forged.body.error).toBe('FORM_EXPIRED');
    await ctx
      .http()
      .post(`/api/v1/public/qr/${code}/submissions`)
      .set(visitor())
      .send({ ...body, website: 'http://spam.example' })
      .expect(400);
    const noEmail = await ctx
      .http()
      .post(`/api/v1/public/qr/${code}/submissions`)
      .set(visitor())
      .send({ ...body, email: null })
      .expect(400);
    expect(noEmail.body.details).toEqual([{ path: 'email', message: 'enter your e-mail address' }]);
    const badPhone = await ctx
      .http()
      .post(`/api/v1/public/qr/${code}/submissions`)
      .set(visitor())
      .send({ ...body, mobile: '12345', name: 'R2-D2' })
      .expect(400);
    expect(badPhone.body.details.map((d: { path: string }) => d.path).sort()).toEqual(['mobile', 'name']);
    expect(await ctx.db.lead.count({ where: { organizationId: org.organizationId } })).toBe(0);
  });

  it('4. a valid enquiry creates a lead with the campaign source, assigned and notified', async () => {
    const form = await ctx.http().get(`/api/v1/public/qr/${code}?preview=true`).expect(200);
    await wait(1100);
    const response = await ctx
      .http()
      .post(`/api/v1/public/qr/${code}/submissions`)
      .set(visitor())
      .send({
        name: 'Rohan Desai',
        mobile: '98123 45678',
        email: 'Rohan@Example.test',
        companyName: 'Desai Fitness Studio',
        city: 'Pune',
        quantity: '6',
        message: 'Need 6 bikes for a new studio',
        whatsappConsent: true,
        formToken: form.body.formToken,
      })
      .expect(201);
    expect(response.body).toEqual({
      enquiryNumber: 'ENQ-000001',
      message: 'Thanks! Arjun from our team will call you shortly.',
    });

    const lead = await ctx.db.lead.findFirstOrThrow({ where: { organizationId: org.organizationId } });
    leadId = lead.id;
    expect(lead).toMatchObject({
      leadNumber: 'LD-000001',
      source: 'qr',
      status: 'assigned',
      assignedToId: execA.userId,
      productId,
      mobileE164: '+919812345678',
      email: 'rohan@example.test',
    });
    expect(lead.quantity?.toString()).toBe('6');

    const detail = await ctx.http().get(`/api/v1/leads/${leadId}`).set(execA.headers).expect(200);
    expect(detail.body.qrCode).toMatchObject({ code, campaign: { id: campaignId, name: 'Gym Expo Mumbai' } });
    const notification = await ctx.db.notification.findFirst({
      where: { userId: execA.userId, entityId: leadId },
    });
    expect(notification?.type).toBe('lead.assigned');
    await ctx.http().get(`/api/v1/leads/${leadId}`).set(execB.headers).expect(404);
  });

  it('5. limits repeated submissions from one mobile number', async () => {
    const send = async () => {
      const form = await ctx.http().get(`/api/v1/public/qr/${code}?preview=true`).expect(200);
      await wait(1100);
      return ctx.http().post(`/api/v1/public/qr/${code}/submissions`).set(visitor()).send({
        name: 'Rohan Desai',
        mobile: '9812345678',
        email: 'rohan@example.test',
        formToken: form.body.formToken,
      });
    };
    expect((await send()).status).toBe(201); // linked to the same lead (duplicate within 24 h)
    expect((await send()).status).toBe(201);
    const limited = await send();
    expect(limited.status).toBe(429);
    expect(limited.body.error).toBe('TOO_MANY_SUBMISSIONS');
    expect(await ctx.db.lead.count({ where: { organizationId: org.organizationId } })).toBe(1);
  });

  it('6. the executive adds notes and a follow-up, and gets a reminder before it is due', async () => {
    await ctx
      .http()
      .post(`/api/v1/leads/${leadId}/activities`)
      .set(execA.headers)
      .send({ type: 'call', summary: 'Called Rohan, wants a demo next week' })
      .expect(201);
    const followUp = await ctx
      .http()
      .post('/api/v1/follow-ups')
      .set(execA.headers)
      .send({
        leadId,
        dueAt: new Date(Date.now() + 10 * 60_000).toISOString(),
        channel: 'call',
        remarks: 'Confirm demo date',
      })
      .expect(201);
    followUpId = followUp.body.id;

    const reminders = ctx.app.get(FollowUpReminderService);
    expect(await reminders.runDue()).toBe(1);
    expect(await reminders.runDue()).toBe(0); // reminded once only
    const reminder = await ctx.db.notification.findFirstOrThrow({
      where: { userId: execA.userId, type: 'follow_up.due' },
    });
    expect(reminder).toMatchObject({
      entityType: 'lead',
      entityId: leadId,
      body: 'Lead LD-000001: Rohan Desai',
    });

    const lead = await ctx.db.lead.findUniqueOrThrow({ where: { id: leadId } });
    expect(lead.status).toBe('contacted');
    expect(lead.nextFollowUpAt?.toISOString()).toBe(followUp.body.dueAt);
  });

  it('7. the manager transfers the lead with a reason; history is kept and the new executive is notified', async () => {
    await ctx
      .http()
      .post(`/api/v1/leads/${leadId}/transfer`)
      .set(manager.headers)
      .send({ toUserId: execB.userId, reason: 'Arjun is travelling; Bina covers Pune' })
      .expect(200);

    const assignments = await ctx
      .http()
      .get(`/api/v1/leads/${leadId}/assignments`)
      .set(manager.headers)
      .expect(200);
    expect(
      assignments.body.map((a: { method: string; user: { name: string }; unassignedAt: string | null }) => [
        a.method,
        a.user.name,
        a.unassignedAt === null,
      ]),
    ).toEqual([
      ['transfer', 'Bina Exec', true],
      ['fixed', 'Arjun Exec', false],
    ]);
    const transfers = await ctx
      .http()
      .get(`/api/v1/leads/${leadId}/transfers`)
      .set(execB.headers)
      .expect(200);
    expect(transfers.body[0]).toMatchObject({
      reason: 'Arjun is travelling; Bina covers Pune',
      transferredBy: { name: 'Meera Manager' },
    });
    const notified = await ctx.db.notification.findFirst({
      where: { userId: execB.userId, type: 'lead.transferred_to_you' },
    });
    expect(notified?.entityId).toBe(leadId);
    const moved = await ctx.db.followUp.findUniqueOrThrow({ where: { id: followUpId } });
    expect(moved.assignedToId).toBe(execB.userId);
    await ctx.http().get(`/api/v1/leads/${leadId}`).set(execA.headers).expect(404);
  });

  it('8. rescheduling sends a fresh reminder to the new owner; completing records the outcome', async () => {
    await ctx
      .http()
      .post(`/api/v1/follow-ups/${followUpId}/reschedule`)
      .set(execB.headers)
      .send({
        dueAt: new Date(Date.now() + 5 * 60_000).toISOString(),
        reason: 'Customer asked to call earlier',
      })
      .expect(200);
    expect(await ctx.app.get(FollowUpReminderService).runDue()).toBe(1);
    expect(await ctx.db.notification.count({ where: { userId: execB.userId, type: 'follow_up.due' } })).toBe(
      1,
    );

    const done = await ctx
      .http()
      .post(`/api/v1/follow-ups/${followUpId}/complete`)
      .set(execB.headers)
      .send({ outcome: 'Demo done, sending quotation', leadStatus: 'negotiation' })
      .expect(200);
    expect(done.body.followUp.status).toBe('done');
  });

  it('9. the lead is closed as won and the campaign shows the conversion', async () => {
    const won = await ctx
      .http()
      .post(`/api/v1/leads/${leadId}/status`)
      .set(execB.headers)
      .send({ status: 'won', note: 'Order confirmed for 6 bikes' })
      .expect(200);
    expect(won.body).toMatchObject({ status: 'won' });
    expect(won.body.wonAt).not.toBeNull();

    const timeline = await ctx
      .http()
      .get(`/api/v1/leads/${leadId}/activities`)
      .set(execB.headers)
      .expect(200);
    const types = timeline.body.map((a: { type: string }) => a.type);
    for (const type of ['system', 'assignment', 'call', 'follow_up', 'transfer', 'status_change']) {
      expect(types).toContain(type);
    }
    // Follow-up times are written in the organisation's local time, not as raw UTC timestamps.
    const followUpText = timeline.body
      .filter((a: { type: string }) => a.type === 'follow_up')
      .map((a: { summary: string }) => a.summary)
      .join('\n');
    expect(followUpText).toMatch(
      /Follow-up scheduled for \d{1,2} [A-Z][a-z]{2} \d{4}, \d{1,2}:\d{2} (am|pm)/i,
    );
    expect(followUpText).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
    const campaign = await ctx
      .http()
      .get(`/api/v1/qr-campaigns/${campaignId}`)
      .set(manager.headers)
      .expect(200);
    expect(campaign.body.stats).toMatchObject({
      scans: 1,
      submissions: 3,
      enquiries: 1,
      leads: 1,
      won: 1,
      conversionPercent: 100,
    });
  });

  it('10. a lead closed as lost needs a reason and has its pending follow-ups cancelled', async () => {
    const lead = await ctx
      .http()
      .post('/api/v1/leads')
      .set(execA.headers)
      .send({ contactName: 'Kiran Rao', mobile: '9811100000' })
      .expect(201);
    const followUp = await ctx
      .http()
      .post('/api/v1/follow-ups')
      .set(execA.headers)
      .send({ leadId: lead.body.id, dueAt: new Date(Date.now() + 86_400_000).toISOString() })
      .expect(201);
    await ctx
      .http()
      .post(`/api/v1/leads/${lead.body.id}/status`)
      .set(execA.headers)
      .send({ status: 'lost' })
      .expect(400);
    await ctx
      .http()
      .post(`/api/v1/leads/${lead.body.id}/status`)
      .set(execA.headers)
      .send({ status: 'lost', lostReason: 'Bought from a competitor' })
      .expect(200);
    const cancelled = await ctx.db.followUp.findUniqueOrThrow({ where: { id: followUp.body.id } });
    expect(cancelled).toMatchObject({ status: 'cancelled', outcome: 'Lead marked as lost' });
  });

  it('11. leads can be searched, filtered by campaign and exported by permitted roles', async () => {
    const byCampaign = await ctx
      .http()
      .get(`/api/v1/leads?qrCampaignId=${campaignId}&status=won`)
      .set(manager.headers)
      .expect(200);
    expect(byCampaign.body.data.map((l: { id: string }) => l.id)).toEqual([leadId]);
    const search = await ctx.http().get('/api/v1/leads?q=desai').set(manager.headers).expect(200);
    expect(search.body.meta.total).toBe(1);

    const csv = await ctx.http().get('/api/v1/leads/export?source=qr').set(manager.headers).expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toMatch(/attachment; filename="leads-\d{4}-\d{2}-\d{2}\.csv"/);
    const lines = csv.text.replace(String.fromCharCode(0xfeff), '').trim().split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('LD-000001');
    expect(lines[1]).toContain('Gym Expo Mumbai');
    expect(lines[1]).toContain('Bina Exec');
    await ctx.http().get('/api/v1/leads/export').set(execA.headers).expect(403);
    expect(await ctx.db.auditLog.count({ where: { action: 'lead.exported' } })).toBe(1);
  });
});
