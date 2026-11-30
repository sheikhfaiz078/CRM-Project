import { Body, Controller, Get, HttpCode, Injectable, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Prisma } from '@crm/db';
import { z } from 'zod';
import { dayRange, displayDateTime } from '../../common/dates';
import { forbidden, notFound, unprocessable } from '../../common/errors';
import { pageArgs, pagination, sortParam, toOrderBy, toPage } from '../../common/pagination';
import type { AuthContext } from '../../common/request-context';
import { idParam, isoDateTime, optionalText, queryList } from '../../common/schemas';
import { TenantDb, type Tx } from '../../prisma/tenant-db.service';
import { Ctx, RequirePermission } from '../access/access.decorators';
import { ScopeService } from '../access/scope.service';
import { AuditService } from '../core/audit.service';
import { Notifier } from '../core/notifier.service';
import { LEAD_STATUSES, PRIORITIES } from '../leads/leads.schemas';
import { LeadsService } from '../leads/leads.service';

const CHANNELS = ['call', 'whatsapp', 'email', 'visit', 'meeting', 'other'] as const;

const createBody = z
  .object({
    leadId: z.uuid().optional(),
    customerId: z.uuid().optional(),
    assignedToId: z.uuid().optional().describe('Defaults to yourself; others need team/org scope'),
    dueAt: isoDateTime,
    priority: z.enum(PRIORITIES).default('medium'),
    channel: z.enum(CHANNELS).default('call'),
    remarks: optionalText(2000),
  })
  .refine((body) => body.leadId || body.customerId, {
    message: 'leadId or customerId is required',
    path: ['leadId'],
  });
const updateBody = z.object({
  assignedToId: z.uuid().optional(),
  priority: z.enum(PRIORITIES).optional(),
  channel: z.enum(CHANNELS).optional(),
  remarks: optionalText(2000),
});
const completeBody = z.object({
  outcome: z.string().trim().min(2).max(2000),
  leadStatus: z
    .enum(LEAD_STATUSES)
    .exclude(['new', 'assigned', 'lost'])
    .optional()
    .describe('Also move the lead to this status'),
  nextFollowUp: z
    .object({ dueAt: isoDateTime, channel: z.enum(CHANNELS).default('call'), remarks: optionalText(2000) })
    .optional()
    .describe('Schedule the next follow-up in the same step'),
});
const rescheduleBody = z.object({ dueAt: isoDateTime, reason: optionalText(500) });
const cancelBody = z.object({ reason: optionalText(500) });
const listQuery = z.object({
  ...pagination,
  view: z
    .enum(['today', 'overdue', 'upcoming', 'all'])
    .default('all')
    .describe('Relative to the organisation time zone'),
  status: queryList(z.enum(['pending', 'done', 'cancelled'])).optional(),
  assignedToId: z.uuid().optional(),
  leadId: z.uuid().optional(),
  customerId: z.uuid().optional(),
  priority: queryList(z.enum(PRIORITIES)).optional(),
  dueFrom: isoDateTime.optional(),
  dueTo: isoDateTime.optional(),
  sort: sortParam(['dueAt', 'createdAt', 'priority'], 'dueAt'),
});

const include = {
  assignedTo: { select: { id: true, name: true } },
  lead: {
    select: {
      id: true,
      leadNumber: true,
      contactName: true,
      companyName: true,
      mobileE164: true,
      status: true,
    },
  },
  customer: { select: { id: true, customerNumber: true, name: true } },
} satisfies Prisma.FollowUpInclude;

@Injectable()
export class FollowUpsService {
  constructor(
    private readonly db: TenantDb,
    private readonly scopes: ScopeService,
    private readonly leads: LeadsService,
    private readonly audit: AuditService,
    private readonly notifier: Notifier,
  ) {}

  list(ctx: AuthContext, query: z.infer<typeof listQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const now = new Date();
      const today = dayRange(now, ctx.timezone);
      const views: Record<string, Prisma.FollowUpWhereInput> = {
        today: { status: 'pending', dueAt: { gte: today.start, lt: today.end } },
        overdue: { status: 'pending', dueAt: { lt: now } },
        upcoming: { status: 'pending', dueAt: { gte: today.end } },
        all: {},
      };
      const where: Prisma.FollowUpWhereInput = {
        AND: [
          { organizationId: ctx.organizationId },
          await this.scopes.ownerWhere(tx, ctx, 'follow_up.read', 'assignedToId'),
          views[query.view],
          {
            status: query.status ? { in: query.status } : undefined,
            priority: query.priority ? { in: query.priority } : undefined,
            assignedToId: query.assignedToId,
            leadId: query.leadId,
            customerId: query.customerId,
            dueAt: {
              gte: query.dueFrom ? new Date(query.dueFrom) : undefined,
              lte: query.dueTo ? new Date(query.dueTo) : undefined,
            },
          },
        ],
      };
      const [rows, total] = await Promise.all([
        tx.followUp.findMany({ where, include, orderBy: toOrderBy(query.sort), ...pageArgs(query) }),
        tx.followUp.count({ where }),
      ]);
      return toPage(
        rows.map((row) => ({ ...row, isOverdue: row.status === 'pending' && row.dueAt < now })),
        total,
        query,
      );
    });
  }

  get(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, (tx) => this.find(tx, ctx, id, 'follow_up.read'));
  }

  create(ctx: AuthContext, body: z.infer<typeof createBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const assignee = body.assignedToId ?? ctx.userId;
      await this.assertAssignee(tx, ctx, assignee);
      let customerId = body.customerId ?? null;
      if (body.leadId) {
        const lead = await this.leads.findVisible(tx, ctx, body.leadId, 'lead.read');
        customerId = customerId ?? lead.customerId;
      }
      if (body.customerId) {
        const customer = await tx.customer.findFirst({
          where: { id: body.customerId, organizationId: ctx.organizationId, deletedAt: null },
        });
        if (!customer) throw notFound('Customer');
      }
      const followUp = await tx.followUp.create({
        data: {
          organizationId: ctx.organizationId,
          leadId: body.leadId ?? null,
          customerId,
          assignedToId: assignee,
          createdById: ctx.userId,
          dueAt: new Date(body.dueAt),
          priority: body.priority,
          channel: body.channel,
          remarks: body.remarks,
        },
        include,
      });
      if (body.leadId) {
        await this.leads.activity(
          tx,
          ctx,
          body.leadId,
          'follow_up',
          `Follow-up scheduled for ${displayDateTime(followUp.dueAt, ctx.timezone)} (${body.channel})`,
          { followUpId: followUp.id },
        );
        await this.refreshLeadSchedule(tx, body.leadId);
      }
      if (assignee !== ctx.userId) {
        await this.notifier.notify(tx, ctx.organizationId, [assignee], {
          type: 'follow_up.assigned',
          title: 'A follow-up was scheduled for you',
          body: followUp.remarks ?? undefined,
          entityType: 'follow_up',
          entityId: followUp.id,
        });
      }
      await this.audit.record(tx, ctx, {
        action: 'follow_up.created',
        entityType: 'follow_up',
        entityId: followUp.id,
        after: followUp,
      });
      return followUp;
    });
  }

  update(ctx: AuthContext, id: string, body: z.infer<typeof updateBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.find(tx, ctx, id, 'follow_up.manage');
      if (body.assignedToId) {
        await this.assertAssignee(tx, ctx, body.assignedToId);
      }
      const after = await tx.followUp.update({ where: { id }, data: body, include });
      await this.audit.record(tx, ctx, {
        action: 'follow_up.updated',
        entityType: 'follow_up',
        entityId: id,
        before,
        after,
      });
      return after;
    });
  }

  complete(ctx: AuthContext, id: string, body: z.infer<typeof completeBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.pending(tx, ctx, id);
      const done = await tx.followUp.update({
        where: { id },
        data: { status: 'done', outcome: body.outcome, completedAt: new Date() },
        include,
      });
      let next = null;
      if (body.nextFollowUp) {
        next = await tx.followUp.create({
          data: {
            organizationId: ctx.organizationId,
            leadId: before.leadId,
            customerId: before.customerId,
            assignedToId: before.assignedToId,
            createdById: ctx.userId,
            dueAt: new Date(body.nextFollowUp.dueAt),
            channel: body.nextFollowUp.channel,
            priority: before.priority,
            remarks: body.nextFollowUp.remarks,
          },
          include,
        });
      }
      if (before.leadId) {
        await this.leads.activity(
          tx,
          ctx,
          before.leadId,
          'follow_up',
          `Follow-up completed: ${body.outcome}`,
          { followUpId: id },
        );
        const lead = await tx.lead.findUniqueOrThrow({
          where: { id: before.leadId },
          select: { status: true },
        });
        await tx.lead.update({
          where: { id: before.leadId },
          data: {
            lastContactedAt: new Date(),
            status:
              body.leadStatus ??
              (lead.status === 'new' || lead.status === 'assigned' ? 'contacted' : undefined),
          },
        });
        await this.refreshLeadSchedule(tx, before.leadId);
      }
      await this.audit.record(tx, ctx, {
        action: 'follow_up.completed',
        entityType: 'follow_up',
        entityId: id,
        before,
        after: done,
      });
      return { followUp: done, next };
    });
  }

  reschedule(ctx: AuthContext, id: string, body: z.infer<typeof rescheduleBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.pending(tx, ctx, id);
      const after = await tx.followUp.update({
        where: { id },
        // Clearing reminderSentAt schedules a fresh reminder for the new time.
        data: { dueAt: new Date(body.dueAt), rescheduleCount: { increment: 1 }, reminderSentAt: null },
        include,
      });
      if (before.leadId) {
        await this.leads.activity(
          tx,
          ctx,
          before.leadId,
          'follow_up',
          `Follow-up moved to ${displayDateTime(after.dueAt, ctx.timezone)}${body.reason ? `: ${body.reason}` : ''}`,
          { followUpId: id },
        );
        await this.refreshLeadSchedule(tx, before.leadId);
      }
      await this.audit.record(tx, ctx, {
        action: 'follow_up.rescheduled',
        entityType: 'follow_up',
        entityId: id,
        before,
        after,
      });
      return after;
    });
  }

  cancel(ctx: AuthContext, id: string, body: z.infer<typeof cancelBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.pending(tx, ctx, id);
      const after = await tx.followUp.update({
        where: { id },
        data: { status: 'cancelled', outcome: body.reason },
        include,
      });
      if (before.leadId) {
        await this.refreshLeadSchedule(tx, before.leadId);
      }
      await this.audit.record(tx, ctx, {
        action: 'follow_up.cancelled',
        entityType: 'follow_up',
        entityId: id,
        before,
        after,
      });
      return after;
    });
  }

  /** Keeps leads.next_follow_up_at equal to the earliest pending follow-up. */
  private async refreshLeadSchedule(tx: Tx, leadId: string) {
    const next = await tx.followUp.findFirst({
      where: { leadId, status: 'pending' },
      orderBy: { dueAt: 'asc' },
      select: { dueAt: true },
    });
    await tx.lead.update({ where: { id: leadId }, data: { nextFollowUpAt: next?.dueAt ?? null } });
  }

  private async find(
    tx: Tx,
    ctx: AuthContext,
    id: string,
    permission: 'follow_up.read' | 'follow_up.manage',
  ) {
    const followUp = await tx.followUp.findFirst({
      where: {
        AND: [
          { id, organizationId: ctx.organizationId },
          await this.scopes.ownerWhere(tx, ctx, permission, 'assignedToId'),
        ],
      },
      include,
    });
    if (!followUp) {
      throw notFound('Follow-up');
    }
    return followUp;
  }

  private async pending(tx: Tx, ctx: AuthContext, id: string) {
    const followUp = await this.find(tx, ctx, id, 'follow_up.manage');
    if (followUp.status !== 'pending') {
      throw unprocessable('FOLLOW_UP_CLOSED', `The follow-up is already ${followUp.status}`);
    }
    return followUp;
  }

  private async assertAssignee(tx: Tx, ctx: AuthContext, userId: string) {
    const member = await tx.membership.findFirst({
      where: { organizationId: ctx.organizationId, userId, status: 'active' },
      select: { id: true },
    });
    if (!member) {
      throw unprocessable('INVALID_ASSIGNEE', 'The user is not an active member');
    }
    if (!(await this.scopes.canActOn(tx, ctx, 'follow_up.manage', userId))) {
      throw forbidden('You can only schedule follow-ups for yourself or your team');
    }
  }
}

type IdParam = z.infer<typeof idParam>;

@ApiTags('Follow-ups')
@Controller('follow-ups')
export class FollowUpsController {
  constructor(private readonly followUps: FollowUpsService) {}

  @Get()
  @RequirePermission('follow_up.read')
  @ApiOperation({ summary: "List follow-ups: today's, overdue, upcoming or all" })
  list(@Ctx() ctx: AuthContext, @Query({ schema: listQuery }) query: z.infer<typeof listQuery>) {
    return this.followUps.list(ctx, query);
  }

  @Post()
  @RequirePermission('follow_up.manage')
  @ApiOperation({ summary: 'Schedule a follow-up for a lead or customer' })
  create(@Ctx() ctx: AuthContext, @Body({ schema: createBody }) body: z.infer<typeof createBody>) {
    return this.followUps.create(ctx, body);
  }

  @Get(':id')
  @RequirePermission('follow_up.read')
  @ApiOperation({ summary: 'Get a follow-up' })
  get(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.followUps.get(ctx, params.id);
  }

  @Patch(':id')
  @RequirePermission('follow_up.manage')
  @ApiOperation({ summary: 'Change assignee, priority, channel or remarks' })
  update(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: updateBody }) body: z.infer<typeof updateBody>,
  ) {
    return this.followUps.update(ctx, params.id, body);
  }

  @Post(':id/complete')
  @RequirePermission('follow_up.manage')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Complete with an outcome; optionally update the lead and schedule the next follow-up',
  })
  complete(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: completeBody }) body: z.infer<typeof completeBody>,
  ) {
    return this.followUps.complete(ctx, params.id, body);
  }

  @Post(':id/reschedule')
  @RequirePermission('follow_up.manage')
  @HttpCode(200)
  @ApiOperation({ summary: 'Move a pending follow-up to a new time' })
  reschedule(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: rescheduleBody }) body: z.infer<typeof rescheduleBody>,
  ) {
    return this.followUps.reschedule(ctx, params.id, body);
  }

  @Post(':id/cancel')
  @RequirePermission('follow_up.manage')
  @HttpCode(200)
  @ApiOperation({ summary: 'Cancel a pending follow-up' })
  cancel(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: cancelBody }) body: z.infer<typeof cancelBody>,
  ) {
    return this.followUps.cancel(ctx, params.id, body);
  }
}
