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
 * Lead Transfer module: single and bulk transfers keep every record (assignments, activities,
 * follow-ups, quotations), never duplicate a lead, are all-or-nothing, notify both executives
 * once, and are refused to members without the permission or from another organisation.
 */
describe('Lead transfer', () => {
  let ctx: TestContext;
  let org: TestOrg;
  let other: TestOrg;
  let manager: TestUser;
  let execA: TestUser;
  let execB: TestUser;
  let execC: TestUser;
  const leads: { id: string; leadNumber: string }[] = [];
  let unassignedLeadId: string;
  let quotationId: string;

  const http = () => ctx.http();

  beforeAll(async () => {
    ctx = await createTestApp();
    await resetDatabase(ctx.db);
    org = await createOrg(ctx);
    other = await createOrg(ctx);
    await configureGst(ctx, org);
    manager = await addMember(ctx, org, ['sales_manager'], { name: 'Mona Manager' });
    execA = await addMember(ctx, org, ['sales_executive'], {
      managerUserId: manager.userId,
      name: 'Arjun A',
    });
    execB = await addMember(ctx, org, ['sales_executive'], { managerUserId: manager.userId, name: 'Bina B' });
    execC = await addMember(ctx, org, ['sales_executive'], {
      managerUserId: manager.userId,
      name: 'Chetan C',
    });

    for (let i = 0; i < 3; i++) {
      const lead = await http()
        .post('/api/v1/leads')
        .set(org.admin.headers)
        .send({
          contactName: `Transfer Lead ${i}`,
          companyName: `Gym ${i}`,
          mobile: `98765100${10 + i}`,
          assignedToId: execA.userId,
        })
        .expect(201);
      leads.push({ id: lead.body.id, leadNumber: lead.body.leadNumber });
    }
    const unassigned = await http()
      .post('/api/v1/leads')
      .set(org.admin.headers)
      .send({ contactName: 'Nobody Yet', mobile: '9876510099', assignedToId: null })
      .expect(201);
    unassignedLeadId = unassigned.body.id;

    // History that must survive the transfers: a note, a pending follow-up and a quotation.
    await http()
      .post(`/api/v1/leads/${leads[0].id}/activities`)
      .set(execA.headers)
      .send({ type: 'note', summary: 'Customer wants two treadmills' })
      .expect(201);
    await http()
      .post('/api/v1/follow-ups')
      .set(execA.headers)
      .send({ leadId: leads[0].id, dueAt: new Date(Date.now() + 86_400_000).toISOString(), channel: 'call' })
      .expect(201);
    const converted = await http()
      .post(`/api/v1/leads/${leads[0].id}/convert-to-customer`)
      .set(org.admin.headers)
      .send({})
      .expect(200);
    // GST needs the customer's state (place of supply) before a quotation can be priced.
    await http()
      .patch(`/api/v1/customers/${converted.body.customer.id}`)
      .set(org.admin.headers)
      .send({ stateCode: '27' })
      .expect(200);
    const product = await http()
      .post('/api/v1/products')
      .set(org.admin.headers)
      .send({ sku: 'TM-1', name: 'Treadmill', sellingPrice: '45000', gstRate: '18', hsnCode: '95069110' })
      .expect(201);
    const quotation = await http()
      .post('/api/v1/quotations')
      .set(org.admin.headers)
      .send({
        customerId: converted.body.customer.id,
        leadId: leads[0].id,
        items: [{ productId: product.body.id, quantity: '2' }],
      })
      .expect(201);
    quotationId = quotation.body.id;
  });

  afterAll(() => ctx.close());

  async function notificationsOf(user: TestUser, type: string) {
    const response = await http().get('/api/v1/notifications?pageSize=100').set(user.headers).expect(200);
    return (response.body.data as { type: string; title: string }[]).filter((n) => n.type === type);
  }

  it('transfers one lead with reason and remarks and records them in the history', async () => {
    const response = await http()
      .post(`/api/v1/leads/${leads[2].id}/transfer`)
      .set(manager.headers)
      .send({
        toUserId: execC.userId,
        reason: 'Covers the Nagpur territory',
        remarks: 'Customer prefers Hindi',
      })
      .expect(200);
    expect(response.body.transfer).toMatchObject({
      reason: 'Covers the Nagpur territory',
      remarks: 'Customer prefers Hindi',
    });

    const history = await http()
      .get(`/api/v1/lead-transfers?q=${leads[2].leadNumber}`)
      .set(manager.headers)
      .expect(200);
    expect(history.body.data).toHaveLength(1);
    expect(history.body.data[0]).toMatchObject({
      remarks: 'Customer prefers Hindi',
      fromUser: { name: 'Arjun A' },
      toUser: { name: 'Chetan C' },
      transferredBy: { name: 'Mona Manager' },
      lead: { leadNumber: leads[2].leadNumber, contactName: 'Transfer Lead 2', companyName: 'Gym 2' },
    });
  });

  it('bulk-transfers leads in one go without losing or duplicating anything', async () => {
    const leadsBefore = await ctx.db.lead.count({ where: { organizationId: org.organizationId } });
    const activitiesBefore = await ctx.db.leadActivity.count({ where: { leadId: leads[0].id } });

    const response = await http()
      .post('/api/v1/leads/bulk-transfer')
      .set(manager.headers)
      .send({
        leadIds: [leads[0].id, leads[1].id],
        fromUserId: execA.userId,
        toUserId: execB.userId,
        reason: 'Arjun is on leave this month',
        remarks: 'Return after 30 days',
      })
      .expect(200);
    expect(response.body).toMatchObject({ transferred: 2, followUpsMoved: 1 });

    // Same leads, new owner, nothing duplicated or deleted.
    expect(await ctx.db.lead.count({ where: { organizationId: org.organizationId } })).toBe(leadsBefore);
    const moved = await ctx.db.lead.findMany({ where: { id: { in: [leads[0].id, leads[1].id] } } });
    expect(moved.map((lead) => lead.assignedToId)).toEqual([execB.userId, execB.userId]);

    // Ownership history is closed, not removed; the earlier note is still there.
    const assignments = await ctx.db.leadAssignment.findMany({
      where: { leadId: leads[0].id },
      orderBy: { assignedAt: 'asc' },
    });
    expect(assignments.map((a) => [a.userId, a.unassignedAt === null])).toEqual([
      [execA.userId, false],
      [execB.userId, true],
    ]);
    expect(await ctx.db.leadActivity.count({ where: { leadId: leads[0].id } })).toBe(activitiesBefore + 1);
    expect(
      await ctx.db.leadActivity.count({
        where: { leadId: leads[0].id, summary: 'Customer wants two treadmills' },
      }),
    ).toBe(1);

    // The pending follow-up moved with the lead; the quotation still belongs to it.
    const followUp = await ctx.db.followUp.findFirstOrThrow({ where: { leadId: leads[0].id } });
    expect(followUp.assignedToId).toBe(execB.userId);
    const quotation = await ctx.db.quotation.findUniqueOrThrow({ where: { id: quotationId } });
    expect(quotation.leadId).toBe(leads[0].id);

    // Each lead has its own transfer record with reason and remarks.
    const records = await ctx.db.leadTransfer.findMany({
      where: { leadId: { in: [leads[0].id, leads[1].id] } },
    });
    expect(records).toHaveLength(2);
    for (const record of records) {
      expect(record).toMatchObject({
        fromUserId: execA.userId,
        toUserId: execB.userId,
        remarks: 'Return after 30 days',
      });
    }

    // One summary notification each, not one per lead.
    const incoming = await notificationsOf(execB, 'lead.transferred_to_you');
    expect(incoming).toHaveLength(1);
    expect(incoming[0].title).toBe('2 leads were transferred to you');
    const outgoing = await notificationsOf(execA, 'lead.transferred_away');
    expect(outgoing.map((n) => n.title)).toContain('2 of your leads were transferred to another executive');
  });

  it('changes nothing when any selected lead cannot be transferred', async () => {
    const response = await http()
      .post('/api/v1/leads/bulk-transfer')
      .set(org.admin.headers)
      .send({
        leadIds: [leads[0].id, unassignedLeadId],
        toUserId: execC.userId,
        reason: 'Rebalancing the workload',
      })
      .expect(422);
    expect(response.body.error).toBe('LEADS_NOT_TRANSFERABLE');
    expect(JSON.stringify(response.body.details)).toContain('not assigned');
    const lead = await ctx.db.lead.findUniqueOrThrow({ where: { id: leads[0].id } });
    expect(lead.assignedToId).toBe(execB.userId);

    // The lead changed hands since the screen was loaded: refused as well.
    const stale = await http()
      .post('/api/v1/leads/bulk-transfer')
      .set(org.admin.headers)
      .send({
        leadIds: [leads[0].id],
        fromUserId: execA.userId,
        toUserId: execC.userId,
        reason: 'Rebalancing the workload',
      })
      .expect(422);
    expect(JSON.stringify(stale.body.details)).toContain('different executive');
  });

  it('refuses executives and other organisations', async () => {
    await http()
      .post('/api/v1/leads/bulk-transfer')
      .set(execB.headers)
      .send({ leadIds: [leads[0].id], toUserId: execC.userId, reason: 'I would like to hand this over' })
      .expect(403);
    // Another company's administrator, moving the lead to one of their own executives.
    const otherExec = await addMember(ctx, other, ['sales_executive']);
    const foreign = await http()
      .post('/api/v1/leads/bulk-transfer')
      .set(other.admin.headers)
      .send({ leadIds: [leads[0].id], toUserId: otherExec.userId, reason: 'Taking over this customer' })
      .expect(422);
    expect(JSON.stringify(foreign.body.details)).toContain('not found');
    const history = await http().get('/api/v1/lead-transfers').set(other.admin.headers).expect(200);
    expect(history.body.data).toHaveLength(0);
    const lead = await ctx.db.lead.findUniqueOrThrow({ where: { id: leads[0].id } });
    expect(lead.assignedToId).toBe(execB.userId);
  });

  it('limits the transfer history to the executive own transfers', async () => {
    const history = await http().get('/api/v1/lead-transfers').set(execC.headers).expect(200);
    expect(history.body.data.map((t: { lead: { leadNumber: string } }) => t.lead.leadNumber)).toEqual([
      leads[2].leadNumber,
    ]);
  });
});
