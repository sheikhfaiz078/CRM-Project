import { addMember, createOrg, resetDatabase, type TestOrg, type TestUser } from './support/fixtures';
import { createTestApp, type TestContext } from './support/test-app';

describe('Leads, transfers, follow-ups and QR enquiries', () => {
  let ctx: TestContext;
  let org: TestOrg;
  let other: TestOrg;
  let manager: TestUser;
  let execA: TestUser;
  let execB: TestUser;
  let outsider: TestUser; // executive in another team

  beforeAll(async () => {
    ctx = await createTestApp();
    await resetDatabase(ctx.db);
    org = await createOrg(ctx);
    other = await createOrg(ctx);
    manager = await addMember(ctx, org, ['sales_manager'], { name: 'Manager' });
    execA = await addMember(ctx, org, ['sales_executive'], { managerUserId: manager.userId, name: 'Exec A' });
    execB = await addMember(ctx, org, ['sales_executive'], { managerUserId: manager.userId, name: 'Exec B' });
    outsider = await addMember(ctx, org, ['sales_executive'], { name: 'Outsider' });
  });

  afterAll(() => ctx.close());

  describe('leads', () => {
    let leadId: string;

    it('creates a lead assigned to the executive who created it', async () => {
      const response = await ctx
        .http()
        .post('/api/v1/leads')
        .set(execA.headers)
        .send({ contactName: 'Priya Shah', companyName: 'FitZone', mobile: '9820012345', priority: 'high' })
        .expect(201);
      leadId = response.body.id;
      expect(response.body).toMatchObject({
        leadNumber: 'LD-000001',
        status: 'assigned',
        source: 'manual',
        mobileE164: '+919820012345',
        assignedTo: { id: execA.userId },
      });
    });

    it('rejects duplicates and leads without contact details', async () => {
      const duplicate = await ctx
        .http()
        .post('/api/v1/leads')
        .set(execB.headers)
        .send({ contactName: 'P', mobile: '+919820012345' })
        .expect(409);
      expect(duplicate.body).toMatchObject({ error: 'DUPLICATE_LEAD', details: { leadId } });
      const missing = await ctx
        .http()
        .post('/api/v1/leads')
        .set(execB.headers)
        .send({ contactName: 'Nobody' })
        .expect(400);
      expect(missing.body.details[0].path).toBe('mobile');
    });

    it('applies own / team / org scopes', async () => {
      await ctx.http().get(`/api/v1/leads/${leadId}`).set(execB.headers).expect(404);
      await ctx.http().patch(`/api/v1/leads/${leadId}`).set(execB.headers).send({ city: 'Pune' }).expect(404);
      await ctx.http().get(`/api/v1/leads/${leadId}`).set(manager.headers).expect(200);
      await ctx.http().get(`/api/v1/leads/${leadId}`).set(org.admin.headers).expect(200);
      await ctx.http().get(`/api/v1/leads/${leadId}`).set(other.admin.headers).expect(404);
      const execBList = await ctx.http().get('/api/v1/leads').set(execB.headers).expect(200);
      expect(execBList.body.meta.total).toBe(0);
    });

    it('filters, searches and sorts', async () => {
      await ctx
        .http()
        .post('/api/v1/leads')
        .set(execB.headers)
        .send({ contactName: 'Rahul', email: 'rahul@example.test', priority: 'low' })
        .expect(201);
      const high = await ctx
        .http()
        .get('/api/v1/leads?priority=high,urgent')
        .set(manager.headers)
        .expect(200);
      expect(high.body.data.map((l: { id: string }) => l.id)).toEqual([leadId]);
      const search = await ctx.http().get('/api/v1/leads?q=98200').set(manager.headers).expect(200);
      expect(search.body.meta.total).toBe(1);
      const sorted = await ctx.http().get('/api/v1/leads?sort=contactName').set(manager.headers).expect(200);
      expect(sorted.body.data.map((l: { contactName: string }) => l.contactName)).toEqual([
        'Priya Shah',
        'Rahul',
      ]);
      await ctx.http().get('/api/v1/leads?status=bogus').set(manager.headers).expect(400);
    });

    it('requires a reason to mark a lead lost and records status history', async () => {
      await ctx
        .http()
        .post(`/api/v1/leads/${leadId}/status`)
        .set(execA.headers)
        .send({ status: 'lost' })
        .expect(400);
      await ctx
        .http()
        .post(`/api/v1/leads/${leadId}/status`)
        .set(execA.headers)
        .send({ status: 'interested' })
        .expect(200);
      const activities = await ctx
        .http()
        .get(`/api/v1/leads/${leadId}/activities`)
        .set(execA.headers)
        .expect(200);
      expect(activities.body[0]).toMatchObject({
        type: 'status_change',
        data: { from: 'assigned', to: 'interested' },
      });
    });

    it('transfers a lead with a mandatory reason, moving follow-ups and notifying both executives', async () => {
      const followUp = await ctx
        .http()
        .post('/api/v1/follow-ups')
        .set(execA.headers)
        .send({ leadId, dueAt: new Date(Date.now() + 86_400_000).toISOString(), channel: 'call' })
        .expect(201);

      await ctx
        .http()
        .post(`/api/v1/leads/${leadId}/transfer`)
        .set(execA.headers)
        .send({ toUserId: execB.userId, reason: 'Going on leave next week' })
        .expect(403);
      const short = await ctx
        .http()
        .post(`/api/v1/leads/${leadId}/transfer`)
        .set(manager.headers)
        .send({ toUserId: execB.userId, reason: 'leave' })
        .expect(400);
      expect(short.body.details[0].path).toBe('reason');
      await ctx
        .http()
        .post(`/api/v1/leads/${leadId}/transfer`)
        .set(manager.headers)
        .send({ toUserId: outsider.userId, reason: 'Outside my team' })
        .expect(403);

      const response = await ctx
        .http()
        .post(`/api/v1/leads/${leadId}/transfer`)
        .set(manager.headers)
        .send({ toUserId: execB.userId, reason: 'Exec A is on leave next week' })
        .expect(200);
      expect(response.body).toMatchObject({ lead: { assignedTo: { id: execB.userId } }, followUpsMoved: 1 });

      const movedFollowUp = await ctx.db.followUp.findUniqueOrThrow({ where: { id: followUp.body.id } });
      expect(movedFollowUp.assignedToId).toBe(execB.userId);

      const history = await ctx
        .http()
        .get(`/api/v1/leads/${leadId}/transfers`)
        .set(manager.headers)
        .expect(200);
      expect(history.body[0]).toMatchObject({
        reason: 'Exec A is on leave next week',
        fromUser: { id: execA.userId },
        toUser: { id: execB.userId },
      });
      const assignments = await ctx
        .http()
        .get(`/api/v1/leads/${leadId}/assignments`)
        .set(manager.headers)
        .expect(200);
      expect(
        assignments.body.map((a: { method: string; unassignedAt: string | null }) => [
          a.method,
          a.unassignedAt === null,
        ]),
      ).toEqual([
        ['transfer', true],
        ['manual', false],
      ]);

      const notified = await ctx.db.notification.findMany({
        where: { entityId: leadId },
        orderBy: { createdAt: 'asc' },
      });
      expect(notified.map((n) => n.userId)).toEqual(expect.arrayContaining([execA.userId, execB.userId]));
      await ctx.http().get(`/api/v1/leads/${leadId}`).set(execA.headers).expect(404);
      await ctx.http().get(`/api/v1/leads/${leadId}`).set(execB.headers).expect(200);

      const transfers = await ctx.http().get('/api/v1/lead-transfers').set(execB.headers).expect(200);
      expect(transfers.body.meta.total).toBe(1);
      const audit = await ctx.db.auditLog.findFirst({
        where: { action: 'lead.transferred', entityId: leadId },
      });
      expect(audit?.userId).toBe(manager.userId);
    });

    it('keeps transfer history append-only at the database level', async () => {
      await expect(
        ctx.db.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('role', 'crm_app', true), set_config('app.current_org_id', ${org.organizationId}, true)`;
          await tx.$executeRaw`DELETE FROM lead_transfers`;
        }),
      ).rejects.toThrow(/permission denied/);
    });

    it('assigns unassigned leads and refuses to silently reassign owned ones', async () => {
      const unassigned = await ctx
        .http()
        .post('/api/v1/leads')
        .set(org.admin.headers)
        .send({ contactName: 'Walk-in', mobile: '9000000001' })
        .expect(201);
      expect(unassigned.body.assignedTo).toBeNull();
      const managerView = await ctx
        .http()
        .get('/api/v1/leads?unassigned=true')
        .set(manager.headers)
        .expect(200);
      expect(managerView.body.data.map((l: { id: string }) => l.id)).toContain(unassigned.body.id);

      await ctx
        .http()
        .post(`/api/v1/leads/${unassigned.body.id}/assign`)
        .set(manager.headers)
        .send({ userId: execA.userId })
        .expect(200);
      const again = await ctx
        .http()
        .post(`/api/v1/leads/${unassigned.body.id}/assign`)
        .set(manager.headers)
        .send({ userId: execB.userId })
        .expect(409);
      expect(again.body.error).toBe('USE_TRANSFER');

      const second = await ctx
        .http()
        .post('/api/v1/leads')
        .set(org.admin.headers)
        .send({ contactName: 'Second', mobile: '9000000002' })
        .expect(201);
      const bulk = await ctx
        .http()
        .post('/api/v1/leads/bulk-assign')
        .set(org.admin.headers)
        .send({ leadIds: [second.body.id, unassigned.body.id], userId: outsider.userId })
        .expect(200);
      expect(bulk.body).toEqual({
        assigned: [second.body.id],
        skipped: [{ leadId: unassigned.body.id, reason: 'USE_TRANSFER' }],
      });
    });

    it('converts a lead into a customer once', async () => {
      const converted = await ctx
        .http()
        .post(`/api/v1/leads/${leadId}/convert-to-customer`)
        .set(execB.headers)
        .send({})
        .expect(200);
      expect(converted.body.customer).toMatchObject({ name: 'FitZone' });
      await ctx
        .http()
        .post(`/api/v1/leads/${leadId}/convert-to-customer`)
        .set(execB.headers)
        .send({})
        .expect(409);
    });
  });

  describe('follow-ups', () => {
    let leadId: string;

    beforeAll(async () => {
      const lead = await ctx
        .http()
        .post('/api/v1/leads')
        .set(execA.headers)
        .send({ contactName: 'Follow Me', mobile: '9811111111' })
        .expect(201);
      leadId = lead.body.id;
    });

    it('lists today and overdue in the organisation time zone and keeps the lead schedule in sync', async () => {
      const overdue = await ctx
        .http()
        .post('/api/v1/follow-ups')
        .set(execA.headers)
        .send({ leadId, dueAt: new Date(Date.now() - 3_600_000).toISOString() })
        .expect(201);
      const later = await ctx
        .http()
        .post('/api/v1/follow-ups')
        .set(execA.headers)
        .send({ leadId, dueAt: new Date(Date.now() + 5 * 86_400_000).toISOString(), channel: 'visit' })
        .expect(201);

      const overdueList = await ctx
        .http()
        .get('/api/v1/follow-ups?view=overdue')
        .set(execA.headers)
        .expect(200);
      expect(overdueList.body.data.map((f: { id: string }) => f.id)).toContain(overdue.body.id);
      expect(overdueList.body.data[0].isOverdue).toBe(true);
      const upcoming = await ctx
        .http()
        .get('/api/v1/follow-ups?view=upcoming')
        .set(execA.headers)
        .expect(200);
      expect(upcoming.body.data.map((f: { id: string }) => f.id)).toContain(later.body.id);

      const lead = await ctx.db.lead.findUniqueOrThrow({ where: { id: leadId } });
      expect(lead.nextFollowUpAt?.toISOString()).toBe(overdue.body.dueAt);

      const done = await ctx
        .http()
        .post(`/api/v1/follow-ups/${overdue.body.id}/complete`)
        .set(execA.headers)
        .send({ outcome: 'Customer wants a demo', leadStatus: 'interested' })
        .expect(200);
      expect(done.body.followUp.status).toBe('done');
      const refreshed = await ctx.db.lead.findUniqueOrThrow({ where: { id: leadId } });
      expect(refreshed.status).toBe('interested');
      expect(refreshed.nextFollowUpAt?.toISOString()).toBe(later.body.dueAt);

      await ctx
        .http()
        .post(`/api/v1/follow-ups/${overdue.body.id}/complete`)
        .set(execA.headers)
        .send({ outcome: 'twice' })
        .expect(422);
    });

    it("does not let executives see or schedule others' follow-ups", async () => {
      const mine = await ctx.http().get('/api/v1/follow-ups').set(execB.headers).expect(200);
      expect(
        mine.body.data.every((f: { assignedTo: { id: string } }) => f.assignedTo.id === execB.userId),
      ).toBe(true);
      await ctx
        .http()
        .post('/api/v1/follow-ups')
        .set(execB.headers)
        .send({ leadId, dueAt: new Date().toISOString() })
        .expect(404);
      await ctx
        .http()
        .post('/api/v1/follow-ups')
        .set(manager.headers)
        .send({ leadId, assignedToId: outsider.userId, dueAt: new Date().toISOString() })
        .expect(403);
    });
  });

  describe('QR campaigns and the public enquiry form', () => {
    let code: string;
    let codeId: string;
    let campaignId: string;

    it('creates a campaign and a round-robin code with a public URL and image', async () => {
      const campaign = await ctx
        .http()
        .post('/api/v1/qr-campaigns')
        .set(manager.headers)
        .send({ name: 'Fitness Expo 2026', channel: 'exhibition' })
        .expect(201);
      campaignId = campaign.body.id;
      // Every campaign gets its own unique main QR code.
      expect(campaign.body.codes).toHaveLength(1);
      expect(campaign.body.codes[0]).toMatchObject({ label: 'Main QR code', assignmentMode: 'round_robin' });
      const created = await ctx
        .http()
        .post(`/api/v1/qr-campaigns/${campaignId}/codes`)
        .set(manager.headers)
        .send({ label: 'Stall 14 standee' })
        .expect(201);
      code = created.body.code;
      codeId = created.body.id;
      expect(created.body.publicUrl).toBe(`https://crm.example.test/q/${code}`);

      const svg = await ctx.http().get(`/api/v1/qr-codes/${codeId}/image`).set(manager.headers).expect(200);
      expect(svg.headers['content-type']).toContain('image/svg+xml');
      const png = await ctx
        .http()
        .get(`/api/v1/qr-codes/${codeId}/image?format=png&size=256`)
        .set(manager.headers)
        .buffer(true)
        .expect(200);
      expect(png.headers['content-type']).toBe('image/png');
      await ctx
        .http()
        .post(`/api/v1/qr-campaigns/${campaignId}/codes`)
        .set(execA.headers)
        .send({ label: 'x' })
        .expect(403);
    });

    /** Staff preview of the form: returns a token without counting a scan. */
    const formToken = async () =>
      (await ctx.http().get(`/api/v1/public/qr/${code}?preview=true`).expect(200)).body.formToken as string;

    it('serves the public form without sign-in and counts scans', async () => {
      const form = await ctx.http().get(`/api/v1/public/qr/${code}`).expect(200);
      expect(Object.keys(form.body).sort()).toEqual([
        'campaignName',
        'code',
        'formToken',
        'landing',
        'organizationName',
        'product',
      ]);
      expect(JSON.stringify(form.body)).not.toMatch(/sellingPrice|purchasePrice|assignee/i);
      await ctx.http().get('/api/v1/public/qr/doesnotexist').expect(404);
    });

    it('creates leads from submissions, assigned round-robin, and links repeats within 24 hours', async () => {
      const first = await ctx
        .http()
        .post(`/api/v1/public/qr/${code}/submissions`)
        .send({
          name: 'Visitor One',
          mobile: '9700000001',
          message: 'Need 5 treadmills',
          whatsappConsent: true,
          formToken: await formToken(),
        })
        .expect(201);
      expect(first.body.enquiryNumber).toMatch(/^ENQ-\d{6}$/);
      const second = await ctx
        .http()
        .post(`/api/v1/public/qr/${code}/submissions`)
        .send({ name: 'Visitor Two', mobile: '9700000002', formToken: await formToken() })
        .expect(201);
      const repeat = await ctx
        .http()
        .post(`/api/v1/public/qr/${code}/submissions`)
        .send({ name: 'Visitor One', mobile: '+91 97000 00001', formToken: await formToken() })
        .expect(201);
      expect(
        new Set([first.body.enquiryNumber, second.body.enquiryNumber, repeat.body.enquiryNumber]).size,
      ).toBe(3);

      const leads = await ctx.db.lead.findMany({
        where: { organizationId: org.organizationId, source: 'qr' },
        orderBy: { createdAt: 'asc' },
      });
      expect(leads).toHaveLength(2);
      expect(leads[0].assignedToId).not.toBe(leads[1].assignedToId);
      const receivers = [manager.userId, execA.userId, execB.userId, outsider.userId];
      expect(receivers).toEqual(expect.arrayContaining([leads[0].assignedToId, leads[1].assignedToId]));

      const submissions = await ctx
        .http()
        .get(`/api/v1/qr-submissions?campaignId=${campaignId}`)
        .set(manager.headers)
        .expect(200);
      expect(submissions.body.meta.total).toBe(3);
      expect(submissions.body.data.filter((s: { isDuplicate: boolean }) => s.isDuplicate)).toHaveLength(1);
      expect(submissions.body.data[0]).not.toHaveProperty('ipHash');

      const consent = await ctx.db.contactConsent.findFirst({ where: { contactValue: '+919700000001' } });
      expect(consent).toMatchObject({ channel: 'whatsapp', status: 'opted_in', source: 'qr_form' });

      const campaign = await ctx
        .http()
        .get(`/api/v1/qr-campaigns/${campaignId}`)
        .set(manager.headers)
        .expect(200);
      expect(campaign.body.stats).toMatchObject({ scans: 1, submissions: 3, enquiries: 2, leads: 2 });
    });

    it('rejects spam (honeypot), invalid input and inactive codes', async () => {
      await ctx
        .http()
        .post(`/api/v1/public/qr/${code}/submissions`)
        .send({ name: 'Bot', mobile: '9700000009', website: 'http://spam', formToken: await formToken() })
        .expect(400);
      await ctx
        .http()
        .post(`/api/v1/public/qr/${code}/submissions`)
        .send({ name: '', mobile: 'abc' })
        .expect(400);
      await ctx
        .http()
        .patch(`/api/v1/qr-codes/${codeId}`)
        .set(manager.headers)
        .send({ isActive: false })
        .expect(200);
      // (Submissions are already at the 5-per-minute limit here, so the inactive code is checked on the form.)
      await ctx.http().get(`/api/v1/public/qr/${code}`).expect(404);
    });

    it('rate-limits public submissions per client', async () => {
      await ctx
        .http()
        .patch(`/api/v1/qr-codes/${codeId}`)
        .set(manager.headers)
        .send({ isActive: true })
        .expect(200);
      const statuses: number[] = [];
      for (let i = 0; i < 6; i++) {
        const response = await ctx
          .http()
          .post(`/api/v1/public/qr/${code}/submissions`)
          .send({ name: `Flood ${'abcdef'[i]}`, mobile: `96000000${10 + i}`, formToken: 'x' });
        statuses.push(response.status);
      }
      expect(statuses).toContain(429);
    });

    it('hides campaigns of other organisations', async () => {
      await ctx.http().get(`/api/v1/qr-campaigns/${campaignId}`).set(other.admin.headers).expect(404);
      await ctx.http().get(`/api/v1/qr-codes/${codeId}/image`).set(other.admin.headers).expect(404);
    });
  });
});
