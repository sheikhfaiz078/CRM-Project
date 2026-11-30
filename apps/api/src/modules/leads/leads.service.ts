import { Injectable } from '@nestjs/common';
import type { AssignmentMethod, Lead, LeadActivityType, Prisma } from '@crm/db';
import type { z } from 'zod';
import { csvCell } from '../../common/csv';
import { dateOnly } from '../../common/dates';
import { conflict, forbidden, notFound, unprocessable } from '../../common/errors';
import { pageArgs, toOrderBy, toPage } from '../../common/pagination';
import type { AuthContext } from '../../common/request-context';
import { TenantDb, type Tx } from '../../prisma/tenant-db.service';
import type { PermissionKey } from '../access/permission-catalog';
import { ScopeService } from '../access/scope.service';
import { AuditService, type SystemActor } from '../core/audit.service';
import { Notifier } from '../core/notifier.service';
import { formatDocumentNumber, NumberingService } from '../core/numbering';
import { CustomersService } from '../customers/customers.service';
import type {
  activityBody,
  assignBody,
  bulkAssignBody,
  bulkTransferBody,
  convertBody,
  createLeadBody,
  historyQuery,
  listLeadsQuery,
  statusBody,
  transferBody,
  updateLeadBody,
} from './leads.schemas';

const leadInclude = {
  assignedTo: { select: { id: true, name: true, email: true } },
  createdBy: { select: { id: true, name: true } },
  product: { select: { id: true, name: true, sku: true } },
  customer: { select: { id: true, name: true, customerNumber: true } },
  qrCode: { select: { id: true, code: true, label: true, campaign: { select: { id: true, name: true } } } },
} satisfies Prisma.LeadInclude;

type Actor = AuthContext | SystemActor;

const CLOSED: Lead['status'][] = ['won', 'lost'];
/** Maximum rows in one CSV export. */
const EXPORT_LIMIT = 10_000;

function contactColumns(body: { mobile?: string | null; whatsapp?: string | null }) {
  const { mobile, whatsapp } = body;
  return {
    ...(mobile !== undefined ? { mobileE164: mobile } : {}),
    ...(whatsapp !== undefined ? { whatsappE164: whatsapp } : {}),
  };
}

@Injectable()
export class LeadsService {
  constructor(
    private readonly db: TenantDb,
    private readonly scopes: ScopeService,
    private readonly audit: AuditService,
    private readonly notifier: Notifier,
    private readonly numbering: NumberingService,
    private readonly customers: CustomersService,
  ) {}

  // ── Queries ───────────────────────────────────────────────────────────────

  /** Rows the caller may see for a permission; members who can assign also see unassigned leads. */
  async visibleWhere(tx: Tx, ctx: AuthContext, permission: PermissionKey): Promise<Prisma.LeadWhereInput> {
    const ids = await this.scopes.userIds(tx, ctx, permission);
    const base: Prisma.LeadWhereInput = { organizationId: ctx.organizationId, deletedAt: null };
    if (ids === null) {
      return base;
    }
    const visible: Prisma.LeadWhereInput[] = [{ assignedToId: { in: ids } }];
    if (this.scopes.has(ctx, 'lead.assign')) {
      visible.push({ assignedToId: null });
    }
    return { ...base, OR: visible };
  }

  list(ctx: AuthContext, query: z.infer<typeof listLeadsQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const where = await this.listWhere(tx, ctx, query);
      const [rows, total] = await Promise.all([
        tx.lead.findMany({ where, include: leadInclude, orderBy: toOrderBy(query.sort), ...pageArgs(query) }),
        tx.lead.count({ where }),
      ]);
      return toPage(rows, total, query);
    });
  }

  /** CSV of the leads matching the same filters as the list (within the caller's scope). */
  export(ctx: AuthContext, query: z.infer<typeof listLeadsQuery>) {
    return this.db.run(
      ctx.organizationId,
      async (tx) => {
        const where = await this.listWhere(tx, ctx, query);
        const total = await tx.lead.count({ where });
        if (total > EXPORT_LIMIT) {
          throw unprocessable(
            'EXPORT_TOO_LARGE',
            `Narrow the filters: ${total} leads match, the limit is ${EXPORT_LIMIT}`,
          );
        }
        const rows = await tx.lead.findMany({ where, include: leadInclude, orderBy: toOrderBy(query.sort) });
        const header = [
          'Lead number',
          'Created',
          'Status',
          'Priority',
          'Source',
          'Campaign',
          'QR code',
          'Contact name',
          'Company',
          'Mobile',
          'WhatsApp',
          'E-mail',
          'City',
          'State',
          'Product',
          'Quantity',
          'Estimated value',
          'Requirement',
          'Assigned to',
          'Customer',
          'Next follow-up',
          'Last contacted',
          'Lost reason',
        ];
        const lines = rows.map((l) =>
          [
            l.leadNumber,
            l.createdAt.toISOString(),
            l.status,
            l.priority,
            l.source,
            l.qrCode?.campaign.name ?? '',
            l.qrCode?.label ?? '',
            l.contactName,
            l.companyName,
            l.mobileE164,
            l.whatsappE164,
            l.email,
            l.city,
            l.stateCode,
            l.product?.name ?? '',
            l.quantity?.toString() ?? '',
            l.estimatedValue?.toString() ?? '',
            l.requirement,
            l.assignedTo?.name ?? '',
            l.customer?.name ?? '',
            l.nextFollowUpAt?.toISOString() ?? '',
            l.lastContactedAt?.toISOString() ?? '',
            l.lostReason,
          ]
            .map(csvCell)
            .join(','),
        );
        await this.audit.record(tx, ctx, {
          action: 'lead.exported',
          entityType: 'lead',
          after: { rows: rows.length, query },
        });
        return `${String.fromCharCode(0xfeff)}${[header.map(csvCell).join(','), ...lines].join('\r\n')}\r\n`;
      },
      { timeoutMs: 60_000 },
    );
  }

  private async listWhere(
    tx: Tx,
    ctx: AuthContext,
    query: z.infer<typeof listLeadsQuery>,
  ): Promise<Prisma.LeadWhereInput> {
    {
      const filters: Prisma.LeadWhereInput[] = [await this.visibleWhere(tx, ctx, 'lead.read')];
      if (query.q) {
        const digits = query.q.replace(/\D/g, '');
        filters.push({
          OR: [
            { leadNumber: { contains: query.q.toUpperCase() } },
            { contactName: { contains: query.q, mode: 'insensitive' } },
            { companyName: { contains: query.q, mode: 'insensitive' } },
            { email: { contains: query.q, mode: 'insensitive' } },
            ...(digits.length >= 4 ? [{ mobileE164: { contains: digits } }] : []),
          ],
        });
      }
      filters.push({
        status: query.status ? { in: query.status } : undefined,
        priority: query.priority ? { in: query.priority } : undefined,
        source: query.source ? { in: query.source } : undefined,
        assignedToId: query.unassigned ? null : query.assignedToId,
        qrCodeId: query.qrCodeId,
        qrCode: query.qrCampaignId ? { campaignId: query.qrCampaignId } : undefined,
        productId: query.productId,
        customerId: query.customerId,
        nextFollowUpAt: query.followUpDueBefore ? { lte: new Date(query.followUpDueBefore) } : undefined,
        createdAt: {
          gte: query.createdFrom ? dateOnly(query.createdFrom) : undefined,
          lt: query.createdTo ? new Date(dateOnly(query.createdTo).getTime() + 86_400_000) : undefined,
        },
      });
      return { AND: filters };
    }
  }

  get(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, (tx) => this.findVisible(tx, ctx, id, 'lead.read'));
  }

  async findVisible(tx: Tx, ctx: AuthContext, id: string, permission: PermissionKey) {
    const lead = await tx.lead.findFirst({
      where: { AND: [{ id }, await this.visibleWhere(tx, ctx, permission)] },
      include: leadInclude,
    });
    if (!lead) {
      throw notFound('Lead');
    }
    return lead;
  }

  // ── Create / update ───────────────────────────────────────────────────────

  create(ctx: AuthContext, body: z.infer<typeof createLeadBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      await this.assertReferences(tx, ctx.organizationId, body);
      if (!body.allowDuplicate) {
        await this.assertNoOpenDuplicate(tx, ctx.organizationId, body.mobile ?? null, body.email ?? null);
      }

      let assignee: string | null = null;
      if (body.assignedToId) {
        await this.assertCanAssignTo(tx, ctx, 'lead.assign', body.assignedToId);
        assignee = body.assignedToId;
      } else if (this.scopes.has(ctx, 'lead.receive')) {
        assignee = ctx.userId;
      }

      const { allowDuplicate: _a, assignedToId: _b, mobile, whatsapp, ...fields } = body;
      const lead = await this.insertLead(tx, ctx, {
        ...fields,
        ...contactColumns({ mobile, whatsapp }),
        source: body.source,
        createdById: ctx.userId,
      });
      await this.activity(tx, ctx, lead.id, 'system', 'Lead created');
      if (assignee) {
        await this.applyAssignment(tx, ctx, lead, assignee, 'manual');
      }
      const created = await tx.lead.findUniqueOrThrow({ where: { id: lead.id }, include: leadInclude });
      await this.audit.record(tx, ctx, {
        action: 'lead.created',
        entityType: 'lead',
        entityId: lead.id,
        after: created,
      });
      return created;
    });
  }

  /** Inserts a lead with the next lead number (used by manual creation and QR enquiries). */
  async insertLead(
    tx: Tx,
    actor: Actor,
    data: Omit<Prisma.LeadUncheckedCreateInput, 'organizationId' | 'leadNumber'>,
  ) {
    const settings = await tx.companySettings.findUniqueOrThrow({
      where: { organizationId: actor.organizationId },
      select: { leadPrefix: true },
    });
    const value = await this.numbering.next(tx, actor.organizationId, 'lead', 'all');
    return tx.lead.create({
      data: {
        ...data,
        organizationId: actor.organizationId,
        leadNumber: formatDocumentNumber(settings.leadPrefix, 'all', value),
      },
    });
  }

  update(ctx: AuthContext, id: string, body: z.infer<typeof updateLeadBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.findVisible(tx, ctx, id, 'lead.update');
      await this.assertReferences(tx, ctx.organizationId, body);
      const { mobile, whatsapp, ...fields } = body;
      const after = await tx.lead.update({
        where: { id },
        data: { ...fields, ...contactColumns({ mobile, whatsapp }) },
        include: leadInclude,
      });
      await this.audit.record(tx, ctx, {
        action: 'lead.updated',
        entityType: 'lead',
        entityId: id,
        before,
        after,
      });
      return after;
    });
  }

  changeStatus(ctx: AuthContext, id: string, body: z.infer<typeof statusBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.findVisible(tx, ctx, id, 'lead.update');
      if (before.status === body.status) {
        throw unprocessable('STATUS_UNCHANGED', `The lead is already ${body.status}`);
      }
      if (body.status === 'assigned' && !before.assignedToId) {
        throw unprocessable('NOT_ASSIGNED', 'Assign the lead to someone instead');
      }
      const after = await tx.lead.update({
        where: { id },
        data: {
          status: body.status,
          lostReason: body.status === 'lost' ? body.lostReason : null,
          wonAt: body.status === 'won' ? new Date() : before.status === 'won' ? null : undefined,
        },
        include: leadInclude,
      });
      if (body.status === 'lost') {
        // A lost lead needs no more calls: close its pending follow-ups.
        await tx.followUp.updateMany({
          where: { organizationId: ctx.organizationId, leadId: id, status: 'pending' },
          data: { status: 'cancelled', outcome: 'Lead marked as lost' },
        });
        await tx.lead.update({ where: { id }, data: { nextFollowUpAt: null } });
      }
      await this.activity(
        tx,
        ctx,
        id,
        'status_change',
        body.note ?? `Status changed from ${before.status} to ${body.status}`,
        {
          from: before.status,
          to: body.status,
          lostReason: body.lostReason ?? undefined,
        },
      );
      await this.audit.record(tx, ctx, {
        action: 'lead.status_changed',
        entityType: 'lead',
        entityId: id,
        before,
        after,
      });
      return after;
    });
  }

  remove(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.findVisible(tx, ctx, id, 'lead.read');
      await tx.lead.update({ where: { id }, data: { deletedAt: new Date() } });
      await this.audit.record(tx, ctx, { action: 'lead.deleted', entityType: 'lead', entityId: id, before });
    });
  }

  // ── Assignment and transfer ───────────────────────────────────────────────

  assign(ctx: AuthContext, id: string, body: z.infer<typeof assignBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const lead = await this.lockVisible(tx, ctx, id, 'lead.assign');
      this.assertAssignable(lead, body.userId);
      await this.assertCanAssignTo(tx, ctx, 'lead.assign', body.userId);
      await this.applyAssignment(tx, ctx, lead, body.userId, 'manual', body.note ?? undefined);
      const after = await tx.lead.findUniqueOrThrow({ where: { id }, include: leadInclude });
      await this.audit.record(tx, ctx, {
        action: 'lead.assigned',
        entityType: 'lead',
        entityId: id,
        before: lead,
        after,
      });
      return after;
    });
  }

  bulkAssign(ctx: AuthContext, body: z.infer<typeof bulkAssignBody>) {
    return this.db.run(
      ctx.organizationId,
      async (tx) => {
        await this.assertCanAssignTo(tx, ctx, 'lead.assign', body.userId);
        const assigned: string[] = [];
        const skipped: { leadId: string; reason: string }[] = [];
        for (const leadId of [...new Set(body.leadIds)]) {
          const lead = await this.lockVisible(tx, ctx, leadId, 'lead.assign').catch(() => null);
          if (!lead) {
            skipped.push({ leadId, reason: 'NOT_FOUND' });
            continue;
          }
          if (lead.assignedToId) {
            skipped.push({
              leadId,
              reason: lead.assignedToId === body.userId ? 'ALREADY_ASSIGNED' : 'USE_TRANSFER',
            });
            continue;
          }
          await this.applyAssignment(tx, ctx, lead, body.userId, 'manual');
          assigned.push(leadId);
        }
        await this.audit.record(tx, ctx, {
          action: 'lead.bulk_assigned',
          entityType: 'lead',
          after: { userId: body.userId, assigned, skipped },
        });
        return { assigned, skipped };
      },
      { timeoutMs: 60_000 },
    );
  }

  /** Moves a lead to another executive with a mandatory reason, in one transaction. */
  transfer(ctx: AuthContext, id: string, body: z.infer<typeof transferBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const lead = await this.lockVisible(tx, ctx, id, 'lead.transfer');
      const problem = transferProblem(lead, body.toUserId);
      if (problem) throw unprocessable(problem, TRANSFER_PROBLEMS[problem]);
      await this.assertCanAssignTo(tx, ctx, 'lead.transfer', body.toUserId);
      const fromUserId = lead.assignedToId as string;
      const result = await this.transferLocked(tx, ctx, lead, body, { notify: true });
      await this.notifier.notify(tx, ctx.organizationId, [fromUserId], {
        type: 'lead.transferred_away',
        title: `Lead ${lead.leadNumber} was transferred to another executive`,
        body: body.reason,
        entityType: 'lead',
        entityId: id,
      });
      return result;
    });
  }

  /**
   * Transfers several leads to one executive in a single transaction: either every lead moves or
   * none does (the reply lists the leads that block it). Each lead keeps its full history; the
   * new and previous executives get one summary notification each.
   */
  bulkTransfer(ctx: AuthContext, body: z.infer<typeof bulkTransferBody>) {
    return this.db.run(
      ctx.organizationId,
      async (tx) => {
        await this.assertCanAssignTo(tx, ctx, 'lead.transfer', body.toUserId);
        const leads: Lead[] = [];
        const problems: { path: string; message: string }[] = [];
        for (const leadId of [...new Set(body.leadIds)]) {
          const lead = await this.lockVisible(tx, ctx, leadId, 'lead.transfer').catch(() => null);
          const problem = lead
            ? (transferProblem(lead, body.toUserId) ??
              (body.fromUserId && lead.assignedToId !== body.fromUserId ? 'DIFFERENT_OWNER' : null))
            : 'NOT_FOUND';
          if (problem) {
            problems.push({
              path: `leadIds.${leadId}`,
              message: `${lead?.leadNumber ?? leadId}: ${TRANSFER_PROBLEMS[problem]}`,
            });
          } else if (lead) {
            leads.push(lead);
          }
        }
        if (problems.length > 0) {
          throw unprocessable(
            'LEADS_NOT_TRANSFERABLE',
            `${problems.length} of the selected leads cannot be transferred; nothing was changed`,
            problems,
          );
        }

        const transfers: string[] = [];
        let followUpsMoved = 0;
        const byPreviousOwner = new Map<string, string[]>();
        for (const lead of leads) {
          const result = await this.transferLocked(tx, ctx, lead, body, { notify: false });
          transfers.push(result.transfer.id);
          followUpsMoved += result.followUpsMoved;
          const owner = lead.assignedToId as string;
          byPreviousOwner.set(owner, [...(byPreviousOwner.get(owner) ?? []), lead.leadNumber]);
        }

        const numbers = (list: string[]) =>
          list.slice(0, 10).join(', ') + (list.length > 10 ? ' and more' : '');
        const single = leads.length === 1 ? { entityType: 'lead', entityId: leads[0].id } : {};
        if (body.toUserId !== ctx.userId) {
          await this.notifier.notify(tx, ctx.organizationId, [body.toUserId], {
            type: 'lead.transferred_to_you',
            title: `${leads.length} ${leads.length === 1 ? 'lead was' : 'leads were'} transferred to you`,
            body: `${numbers(leads.map((lead) => lead.leadNumber))}. Reason: ${body.reason}`,
            ...single,
          });
        }
        for (const [owner, list] of byPreviousOwner) {
          await this.notifier.notify(tx, ctx.organizationId, [owner], {
            type: 'lead.transferred_away',
            title: `${list.length} of your ${list.length === 1 ? 'leads was' : 'leads were'} transferred to another executive`,
            body: `${numbers(list)}. Reason: ${body.reason}`,
            ...(list.length === 1
              ? { entityType: 'lead', entityId: leads.find((l) => l.leadNumber === list[0])?.id }
              : {}),
          });
        }
        await this.audit.record(tx, ctx, {
          action: 'lead.bulk_transferred',
          entityType: 'lead',
          after: {
            toUserId: body.toUserId,
            reason: body.reason,
            remarks: body.remarks ?? null,
            transfers,
            followUpsMoved,
          },
        });
        return { transferred: leads.length, transferIds: transfers, followUpsMoved };
      },
      { timeoutMs: 60_000 },
    );
  }

  /** The transfer itself, on a lead already locked and checked: record, reassign, move follow-ups, audit. */
  private async transferLocked(
    tx: Tx,
    ctx: AuthContext,
    lead: Lead,
    body: z.infer<typeof transferBody>,
    options: { notify: boolean },
  ) {
    const transfer = await tx.leadTransfer.create({
      data: {
        organizationId: ctx.organizationId,
        leadId: lead.id,
        fromUserId: lead.assignedToId,
        toUserId: body.toUserId,
        transferredById: ctx.userId,
        reason: body.reason,
        remarks: body.remarks ?? null,
      },
    });
    await this.applyAssignment(tx, ctx, lead, body.toUserId, 'transfer', body.reason, options);
    let followUpsMoved = 0;
    if (body.transferFollowUps) {
      const moved = await tx.followUp.updateMany({
        where: { organizationId: ctx.organizationId, leadId: lead.id, status: 'pending' },
        data: { assignedToId: body.toUserId },
      });
      followUpsMoved = moved.count;
    }
    const after = await tx.lead.findUniqueOrThrow({ where: { id: lead.id }, include: leadInclude });
    await this.audit.record(tx, ctx, {
      action: 'lead.transferred',
      entityType: 'lead',
      entityId: lead.id,
      before: lead,
      after: {
        ...after,
        transferId: transfer.id,
        reason: body.reason,
        remarks: body.remarks ?? null,
        followUpsMoved,
      },
    });
    return { lead: after, transfer, followUpsMoved };
  }

  /**
   * Closes the current assignment, opens a new one, updates the lead and notifies the assignee.
   * Ownership history is append-only (assignments are closed, never deleted).
   */
  async applyAssignment(
    tx: Tx,
    actor: Actor,
    lead: Pick<Lead, 'id' | 'leadNumber' | 'status' | 'assignedToId'>,
    userId: string,
    method: AssignmentMethod,
    note?: string,
    options: { notify: boolean } = { notify: true },
  ) {
    const now = new Date();
    await tx.leadAssignment.updateMany({
      where: { organizationId: actor.organizationId, leadId: lead.id, unassignedAt: null },
      data: { unassignedAt: now },
    });
    await tx.leadAssignment.create({
      data: {
        organizationId: actor.organizationId,
        leadId: lead.id,
        userId,
        assignedById: actor.userId ?? null,
        method,
        assignedAt: now,
      },
    });
    await tx.lead.update({
      where: { id: lead.id },
      data: { assignedToId: userId, status: lead.status === 'new' ? 'assigned' : undefined },
    });
    const assignee = await tx.user.findUnique({ where: { id: userId }, select: { name: true } });
    await this.activity(
      tx,
      actor,
      lead.id,
      method === 'transfer' ? 'transfer' : 'assignment',
      `${method === 'transfer' ? 'Transferred' : 'Assigned'} to ${assignee?.name ?? 'user'}${note ? `: ${note}` : ''}`,
      { userId, method },
    );
    if (options.notify && userId !== actor.userId) {
      await this.notifier.notify(tx, actor.organizationId, [userId], {
        type: method === 'transfer' ? 'lead.transferred_to_you' : 'lead.assigned',
        title: `Lead ${lead.leadNumber} ${method === 'transfer' ? 'was transferred' : 'was assigned'} to you`,
        body: note,
        entityType: 'lead',
        entityId: lead.id,
      });
    }
  }

  /**
   * Picks the active member with lead.receive who was least recently given a round-robin lead.
   * An advisory lock serialises concurrent picks within the organisation.
   */
  async pickRoundRobin(tx: Tx, organizationId: string): Promise<string | null> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`round-robin:${organizationId}`}))`;
    const rows = await tx.$queryRaw<{ user_id: string }[]>`
      SELECT m.user_id
      FROM memberships m
      WHERE m.organization_id = ${organizationId}::uuid
        AND m.status = 'active'
        AND EXISTS (
          SELECT 1 FROM membership_roles mr
          JOIN role_permissions rp ON rp.role_id = mr.role_id
          WHERE mr.membership_id = m.id AND rp.permission_key = 'lead.receive'
        )
      ORDER BY (
        SELECT max(la.assigned_at) FROM lead_assignments la
        WHERE la.organization_id = m.organization_id AND la.user_id = m.user_id AND la.method = 'round_robin'
      ) ASC NULLS FIRST, m.created_at ASC
      LIMIT 1`;
    return rows[0]?.user_id ?? null;
  }

  // ── History ───────────────────────────────────────────────────────────────

  async leadAssignments(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      await this.findVisible(tx, ctx, id, 'lead.read');
      return tx.leadAssignment.findMany({
        where: { organizationId: ctx.organizationId, leadId: id },
        include: {
          user: { select: { id: true, name: true } },
          assignedBy: { select: { id: true, name: true } },
        },
        orderBy: { assignedAt: 'desc' },
      });
    });
  }

  async leadTransfers(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      await this.findVisible(tx, ctx, id, 'lead.read');
      return tx.leadTransfer.findMany({
        where: { organizationId: ctx.organizationId, leadId: id },
        include: transferInclude,
        orderBy: { createdAt: 'desc' },
      });
    });
  }

  listTransfers(ctx: AuthContext, query: z.infer<typeof historyQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const ids = await this.scopes.userIds(tx, ctx, 'lead.read');
      const where: Prisma.LeadTransferWhereInput = {
        organizationId: ctx.organizationId,
        leadId: query.leadId,
        ...(query.userId ? { OR: [{ fromUserId: query.userId }, { toUserId: query.userId }] } : {}),
        ...(ids ? { AND: [{ OR: [{ fromUserId: { in: ids } }, { toUserId: { in: ids } }] }] } : {}),
        ...(query.q
          ? {
              lead: {
                OR: [
                  { leadNumber: { contains: query.q.toUpperCase() } },
                  { contactName: { contains: query.q, mode: 'insensitive' } },
                  { companyName: { contains: query.q, mode: 'insensitive' } },
                ],
              },
            }
          : {}),
        createdAt: rangeOf(query),
      };
      const [rows, total] = await Promise.all([
        tx.leadTransfer.findMany({
          where,
          include: transferInclude,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          ...pageArgs(query),
        }),
        tx.leadTransfer.count({ where }),
      ]);
      return toPage(rows, total, query);
    });
  }

  listAssignments(ctx: AuthContext, query: z.infer<typeof historyQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const ids = await this.scopes.userIds(tx, ctx, 'lead.read');
      const where: Prisma.LeadAssignmentWhereInput = {
        organizationId: ctx.organizationId,
        leadId: query.leadId,
        AND: [{ userId: query.userId }, ids ? { userId: { in: ids } } : {}],
        assignedAt: rangeOf(query),
      };
      const [rows, total] = await Promise.all([
        tx.leadAssignment.findMany({
          where,
          include: {
            lead: { select: { id: true, leadNumber: true, contactName: true } },
            user: { select: { id: true, name: true } },
            assignedBy: { select: { id: true, name: true } },
          },
          orderBy: [{ assignedAt: 'desc' }, { id: 'desc' }],
          ...pageArgs(query),
        }),
        tx.leadAssignment.count({ where }),
      ]);
      return toPage(rows, total, query);
    });
  }

  // ── Activities and conversion ─────────────────────────────────────────────

  activities(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      await this.findVisible(tx, ctx, id, 'lead.read');
      return tx.leadActivity.findMany({
        where: { organizationId: ctx.organizationId, leadId: id },
        include: { user: { select: { id: true, name: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 500,
      });
    });
  }

  addActivity(ctx: AuthContext, id: string, body: z.infer<typeof activityBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const lead = await this.findVisible(tx, ctx, id, 'lead.update');
      const activity = await this.activity(tx, ctx, id, body.type, body.summary);
      if (body.type !== 'note') {
        await tx.lead.update({
          where: { id },
          data: {
            lastContactedAt: new Date(),
            status: lead.status === 'new' || lead.status === 'assigned' ? 'contacted' : undefined,
          },
        });
      }
      return activity;
    });
  }

  convertToCustomer(ctx: AuthContext, id: string, body: z.infer<typeof convertBody>) {
    if (!this.scopes.has(ctx, 'customer.create') && !body.customerId) {
      throw forbidden('Requires the customer.create permission');
    }
    return this.db.run(ctx.organizationId, async (tx) => {
      const lead = await this.findVisible(tx, ctx, id, 'lead.update');
      if (lead.customerId) {
        throw conflict('ALREADY_CONVERTED', 'This lead is already linked to a customer', {
          customerId: lead.customerId,
        });
      }
      let customerId = body.customerId;
      if (customerId) {
        await this.customers.find(tx, ctx, customerId, false);
      } else {
        if (!body.allowDuplicate && (lead.mobileE164 || lead.email)) {
          const existing = await tx.customer.findFirst({
            where: {
              organizationId: ctx.organizationId,
              deletedAt: null,
              OR: [
                ...(lead.mobileE164 ? [{ mobileE164: lead.mobileE164 }] : []),
                ...(lead.email ? [{ email: lead.email }] : []),
              ],
            },
            select: { id: true, customerNumber: true, name: true },
          });
          if (existing) {
            throw conflict(
              'DUPLICATE_CUSTOMER',
              'A customer with the same mobile or e-mail exists; link it instead',
              {
                customerId: existing.id,
                customerNumber: existing.customerNumber,
                name: existing.name,
              },
            );
          }
        }
        const customer = await this.customers.createInTx(
          tx,
          ctx,
          {
            name: lead.companyName ?? lead.contactName,
            companyName: lead.companyName,
            customerType: lead.companyName ? 'b2b' : 'b2c',
            mobile: lead.mobileE164,
            whatsapp: lead.whatsappE164,
            email: lead.email,
            stateCode: lead.stateCode,
            country: lead.country,
          },
          lead.companyName
            ? [
                {
                  name: lead.contactName,
                  mobile: lead.mobileE164,
                  email: lead.email,
                  isPrimary: true,
                  designation: null,
                },
              ]
            : [],
        );
        customerId = customer.id;
        await this.audit.record(tx, ctx, {
          action: 'customer.created',
          entityType: 'customer',
          entityId: customer.id,
          after: customer,
        });
      }
      await tx.lead.update({ where: { id }, data: { customerId } });
      await tx.followUp.updateMany({ where: { leadId: id, customerId: null }, data: { customerId } });
      await this.activity(tx, ctx, id, 'system', 'Linked to customer', { customerId });
      const after = await tx.lead.findUniqueOrThrow({ where: { id }, include: leadInclude });
      await this.audit.record(tx, ctx, {
        action: 'lead.converted',
        entityType: 'lead',
        entityId: id,
        before: lead,
        after,
      });
      return after;
    });
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  activity(
    tx: Tx,
    actor: Actor,
    leadId: string,
    type: LeadActivityType,
    summary: string,
    data?: Record<string, unknown>,
  ) {
    return tx.leadActivity.create({
      data: {
        organizationId: actor.organizationId,
        leadId,
        userId: actor.userId ?? null,
        type,
        summary: summary.slice(0, 2000),
        data: data as Prisma.InputJsonValue | undefined,
      },
    });
  }

  /** Finds a visible lead and locks its row until the transaction ends (no concurrent reassignment). */
  private async lockVisible(tx: Tx, ctx: AuthContext, id: string, permission: PermissionKey) {
    await tx.$queryRaw`SELECT id FROM leads WHERE id = ${id}::uuid FOR UPDATE`;
    return this.findVisible(tx, ctx, id, permission);
  }

  private assertAssignable(lead: Pick<Lead, 'assignedToId' | 'status'>, userId: string) {
    if (CLOSED.includes(lead.status)) {
      throw unprocessable('LEAD_CLOSED', `The lead is ${lead.status}`);
    }
    if (lead.assignedToId === userId) {
      throw conflict('ALREADY_ASSIGNED', 'The lead is already assigned to this user');
    }
    if (lead.assignedToId) {
      throw conflict('USE_TRANSFER', 'The lead is already assigned; transfer it with a reason instead');
    }
  }

  /** The target must be an active member who can receive leads and within the caller's scope. */
  private async assertCanAssignTo(tx: Tx, ctx: AuthContext, permission: PermissionKey, userId: string) {
    const member = await tx.membership.findFirst({
      where: {
        organizationId: ctx.organizationId,
        userId,
        status: 'active',
        roles: { some: { role: { permissions: { some: { permissionKey: 'lead.receive' } } } } },
      },
      select: { id: true },
    });
    if (!member) {
      throw unprocessable('INVALID_ASSIGNEE', 'The user is not an active member who can receive leads');
    }
    if (!(await this.scopes.canActOn(tx, ctx, permission, userId))) {
      throw forbidden('You can only assign leads within your team');
    }
  }

  private async assertReferences(
    tx: Tx,
    organizationId: string,
    body: { productId?: string | null; customerId?: string | null },
  ) {
    if (body.productId) {
      const product = await tx.product.findFirst({
        where: { id: body.productId, organizationId, deletedAt: null },
        select: { id: true },
      });
      if (!product) throw notFound('Product');
    }
    if (body.customerId) {
      const customer = await tx.customer.findFirst({
        where: { id: body.customerId, organizationId, deletedAt: null },
        select: { id: true },
      });
      if (!customer) throw notFound('Customer');
    }
  }

  private async assertNoOpenDuplicate(
    tx: Tx,
    organizationId: string,
    mobile: string | null,
    email: string | null,
  ) {
    const conditions: Prisma.LeadWhereInput[] = [];
    if (mobile) conditions.push({ mobileE164: mobile });
    if (email) conditions.push({ email });
    if (conditions.length === 0) return;
    const existing = await tx.lead.findFirst({
      where: { organizationId, deletedAt: null, status: { notIn: CLOSED }, OR: conditions },
      select: { id: true, leadNumber: true, assignedToId: true },
    });
    if (existing) {
      throw conflict(
        'DUPLICATE_LEAD',
        `An open lead (${existing.leadNumber}) already has this mobile or e-mail`,
        {
          leadId: existing.id,
          leadNumber: existing.leadNumber,
        },
      );
    }
  }
}

const transferInclude = {
  lead: {
    select: {
      id: true,
      leadNumber: true,
      contactName: true,
      companyName: true,
      status: true,
      source: true,
      customer: { select: { id: true, name: true, customerNumber: true } },
    },
  },
  fromUser: { select: { id: true, name: true } },
  toUser: { select: { id: true, name: true } },
  transferredBy: { select: { id: true, name: true } },
} satisfies Prisma.LeadTransferInclude;

type TransferProblem = 'NOT_FOUND' | 'NOT_ASSIGNED' | 'SAME_ASSIGNEE' | 'DIFFERENT_OWNER';

const TRANSFER_PROBLEMS: Record<TransferProblem, string> = {
  NOT_FOUND: 'the lead was not found',
  NOT_ASSIGNED: 'The lead is not assigned yet; assign it instead',
  SAME_ASSIGNEE: 'The lead is already assigned to this user',
  DIFFERENT_OWNER: 'the lead now belongs to a different executive than the one selected',
};

/** Why a lead cannot be transferred to this user, or null if it can. */
function transferProblem(lead: Pick<Lead, 'assignedToId'>, toUserId: string): TransferProblem | null {
  if (!lead.assignedToId) return 'NOT_ASSIGNED';
  if (lead.assignedToId === toUserId) return 'SAME_ASSIGNEE';
  return null;
}

function rangeOf(query: { from?: string; to?: string }) {
  return {
    gte: query.from ? dateOnly(query.from) : undefined,
    lt: query.to ? new Date(dateOnly(query.to).getTime() + 86_400_000) : undefined,
  };
}
