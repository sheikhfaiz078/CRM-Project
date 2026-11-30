import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Prisma, Quotation } from '@crm/db';
import { z } from 'zod';
import { addDays, dateOnly, localDate, toDay } from '../../common/dates';
import { conflict, forbidden, notFound, unprocessable } from '../../common/errors';
import { pageArgs, pagination, sortParam, toOrderBy, toPage } from '../../common/pagination';
import type { AuthContext } from '../../common/request-context';
import { idParam, isoDate, optionalText, queryList } from '../../common/schemas';
import { TenantDb, type Tx } from '../../prisma/tenant-db.service';
import { Ctx, RequirePermission } from '../access/access.decorators';
import { ScopeService } from '../access/scope.service';
import { AuditService, type SystemActor } from '../core/audit.service';
import { financialYear, formatDocumentNumber, NumberingService } from '../core/numbering';
import { LeadsService } from '../leads/leads.service';
import {
  DocumentBuilder,
  documentInput,
  inputsFromItems,
  previewInput,
  recordPriceExceptions,
  type BuiltDocument,
} from './document-builder';
import { ProformaService } from './proforma';
import { TaxInvoicesService } from './tax-invoices';

const STATUSES = ['draft', 'sent', 'accepted', 'rejected', 'expired', 'revised'] as const;

export const createQuotationBody = documentInput.extend({
  leadId: z.uuid().nullish(),
  ownerId: z.uuid().optional().describe('Sales owner; defaults to you'),
  quotationDate: isoDate.optional().describe('Defaults to today'),
  validUntil: isoDate.optional().describe('Defaults to the company validity period'),
  paymentTerms: optionalText(2000),
});
const updateQuotationBody = createQuotationBody
  .omit({ customerId: true })
  .partial()
  .extend({ customerId: z.uuid().optional() });
const rejectBody = z.object({ reason: z.string().trim().min(3).max(1000) });
const listQuery = z.object({
  ...pagination,
  q: z.string().trim().max(60).optional().describe('Quotation number'),
  status: queryList(z.enum(STATUSES)).optional(),
  customerId: z.uuid().optional(),
  leadId: z.uuid().optional(),
  ownerId: z.uuid().optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  sort: sortParam(
    ['quotationDate', 'createdAt', 'grandTotal', 'quotationNumber', 'validUntil'],
    '-createdAt',
  ),
});

const include = {
  customer: { select: { id: true, customerNumber: true, name: true, gstin: true } },
  lead: { select: { id: true, leadNumber: true, contactName: true } },
  owner: { select: { id: true, name: true } },
  items: { orderBy: { lineNo: 'asc' as const } },
} satisfies Prisma.QuotationInclude;

function documentColumns(built: BuiltDocument) {
  return {
    customerId: built.customer.id,
    placeOfSupplyState: built.placeOfSupplyState,
    supplyType: built.supplyType,
    overallDiscountType: built.overallDiscountType,
    overallDiscountValue: built.overallDiscountValue,
    ...built.totals,
  };
}

@Injectable()
export class QuotationsService {
  constructor(
    private readonly db: TenantDb,
    private readonly scopes: ScopeService,
    private readonly builder: DocumentBuilder,
    private readonly numbering: NumberingService,
    private readonly audit: AuditService,
    private readonly leads: LeadsService,
    private readonly proformas: ProformaService,
    private readonly invoices: TaxInvoicesService,
  ) {}

  list(ctx: AuthContext, query: z.infer<typeof listQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const where: Prisma.QuotationWhereInput = {
        AND: [
          { organizationId: ctx.organizationId },
          await this.scopes.ownerWhere(tx, ctx, 'quotation.read', 'ownerId'),
          {
            status: query.status ? { in: query.status } : undefined,
            customerId: query.customerId,
            leadId: query.leadId,
            ownerId: query.ownerId,
            quotationNumber: query.q ? { contains: query.q.toUpperCase() } : undefined,
            quotationDate: {
              gte: query.from ? dateOnly(query.from) : undefined,
              lte: query.to ? dateOnly(query.to) : undefined,
            },
          },
        ],
      };
      const [rows, total] = await Promise.all([
        tx.quotation.findMany({
          where,
          include: { ...include, items: false },
          orderBy: toOrderBy(query.sort),
          ...pageArgs(query),
        }),
        tx.quotation.count({ where }),
      ]);
      const today = localDate(new Date(), ctx.timezone);
      return toPage(
        rows.map((q) => this.present(q, today)),
        total,
        query,
      );
    });
  }

  get(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) =>
      this.present(await this.find(tx, ctx, id, 'quotation.read'), localDate(new Date(), ctx.timezone)),
    );
  }

  preview(ctx: AuthContext, body: z.infer<typeof previewInput>) {
    return this.builder.preview(ctx, body);
  }

  create(ctx: AuthContext, body: z.infer<typeof createQuotationBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const ownerId = await this.resolveOwner(tx, ctx, body.ownerId);
      const quotationDate = body.quotationDate ?? localDate(new Date(), ctx.timezone);
      const built = await this.builder.build(tx, ctx.organizationId, body, {
        requireActiveCustomer: true,
        pricing: { ctx, date: quotationDate, mode: 'enforce' },
      });
      await this.linkLead(tx, ctx, body.leadId ?? null, built.customer.id);
      const validUntil = body.validUntil ?? addDays(quotationDate, built.settings.quotationValidityDays);
      if (validUntil < quotationDate) {
        throw unprocessable('INVALID_VALIDITY', 'validUntil must be on or after the quotation date');
      }
      const fy = financialYear(quotationDate, built.settings.fyStartMonth);
      const value = await this.numbering.next(tx, ctx.organizationId, 'quotation', fy);
      const quotation = await tx.quotation.create({
        data: {
          organizationId: ctx.organizationId,
          quotationNumber: formatDocumentNumber(built.settings.quotationPrefix, fy, value),
          leadId: body.leadId ?? null,
          ownerId,
          createdById: ctx.userId,
          quotationDate: dateOnly(quotationDate),
          validUntil: dateOnly(validUntil),
          terms: body.terms ?? built.settings.defaultTerms,
          paymentTerms: body.paymentTerms ?? built.settings.defaultPaymentTerms,
          notes: body.notes,
          ...documentColumns(built),
          items: { createMany: { data: built.items } },
        },
        include,
      });
      if (quotation.leadId) {
        await this.leads.activity(
          tx,
          ctx,
          quotation.leadId,
          'quotation',
          `Quotation ${quotation.quotationNumber} drafted (${quotation.grandTotal.toString()})`,
          {
            quotationId: quotation.id,
          },
        );
      }
      await this.audit.record(tx, ctx, {
        action: 'quotation.created',
        entityType: 'quotation',
        entityId: quotation.id,
        after: quotation,
      });
      await recordPriceExceptions(this.audit, tx, ctx, quotation.id, built);
      return quotation;
    });
  }

  update(ctx: AuthContext, id: string, body: z.infer<typeof updateQuotationBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.find(tx, ctx, id, 'quotation.manage');
      this.assertStatus(
        before,
        ['draft'],
        'Only draft quotations can be edited; revise a sent quotation instead',
      );
      const built = await this.builder.build(
        tx,
        ctx.organizationId,
        {
          customerId: body.customerId ?? before.customerId,
          placeOfSupplyState:
            body.placeOfSupplyState ?? (body.customerId ? undefined : before.placeOfSupplyState),
          items: body.items ?? inputsFromItems(before.items),
          overallDiscountType: body.overallDiscountType ?? before.overallDiscountType,
          overallDiscountValue: body.overallDiscountValue ?? before.overallDiscountValue.toString(),
        },
        {
          pricing: {
            ctx,
            date: body.quotationDate ?? toDay(before.quotationDate) ?? localDate(new Date(), ctx.timezone),
            mode: 'enforce',
            existing: before.items,
          },
        },
      );
      if (body.leadId !== undefined) {
        await this.linkLead(tx, ctx, body.leadId, built.customer.id);
      }
      const ownerId = body.ownerId ? await this.resolveOwner(tx, ctx, body.ownerId) : undefined;
      await tx.quotationItem.deleteMany({ where: { quotationId: id } });
      const after = await tx.quotation.update({
        where: { id },
        data: {
          ...documentColumns(built),
          leadId: body.leadId,
          ownerId,
          quotationDate: body.quotationDate ? dateOnly(body.quotationDate) : undefined,
          validUntil: body.validUntil ? dateOnly(body.validUntil) : undefined,
          terms: body.terms,
          paymentTerms: body.paymentTerms,
          notes: body.notes,
          items: { createMany: { data: built.items } },
        },
        include,
      });
      await this.audit.record(tx, ctx, {
        action: 'quotation.updated',
        entityType: 'quotation',
        entityId: id,
        before,
        after,
      });
      await recordPriceExceptions(this.audit, tx, ctx, id, built, before.items);
      return after;
    });
  }

  remove(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.find(tx, ctx, id, 'quotation.manage');
      this.assertStatus(before, ['draft'], 'Only draft quotations can be deleted');
      if (before.previousRevisionId) {
        throw unprocessable('REVISION_DRAFT', 'A revision cannot be deleted; edit or send it instead');
      }
      await tx.quotation.delete({ where: { id } });
      await this.audit.record(tx, ctx, {
        action: 'quotation.deleted',
        entityType: 'quotation',
        entityId: id,
        before,
      });
    });
  }

  /** Marks the quotation as sent to the customer (e-mail/WhatsApp sending is separate). */
  send(ctx: AuthContext, id: string) {
    return this.transition(ctx, id, ['draft'], 'sent', (tx, quotation) =>
      this.sentEffects(tx, ctx, quotation),
    );
  }

  /**
   * Marks a draft quotation as sent after an e-mail or WhatsApp message carrying it was accepted by
   * the provider. Runs in the caller's transaction, also from the WhatsApp retry job (no signed-in
   * user); quotations that are no longer drafts are left as they are.
   */
  async markSentAfterDelivery(tx: Tx, actor: AuthContext | SystemActor, id: string): Promise<void> {
    const before = await tx.quotation.findFirst({
      where: { id, organizationId: actor.organizationId },
      include,
    });
    if (!before || before.status !== 'draft') {
      return;
    }
    const after = await tx.quotation.update({
      where: { id },
      data: { status: 'sent', ...(await this.sentEffects(tx, actor, before)) },
      include,
    });
    await this.audit.record(tx, actor, {
      action: 'quotation.sent',
      entityType: 'quotation',
      entityId: id,
      before,
      after,
    });
  }

  private async sentEffects(tx: Tx, actor: AuthContext | SystemActor, quotation: Quotation) {
    if (quotation.leadId) {
      const lead = await tx.lead.findUniqueOrThrow({
        where: { id: quotation.leadId },
        select: { status: true },
      });
      if (['new', 'assigned', 'contacted', 'interested', 'follow_up'].includes(lead.status)) {
        await tx.lead.update({ where: { id: quotation.leadId }, data: { status: 'quotation_sent' } });
      }
      await this.leads.activity(
        tx,
        actor,
        quotation.leadId,
        'quotation',
        `Quotation ${quotation.quotationNumber} sent`,
        { quotationId: quotation.id },
      );
    }
    return { sentAt: new Date() };
  }

  accept(ctx: AuthContext, id: string) {
    return this.transition(ctx, id, ['sent'], 'accepted', async (tx, quotation) => {
      if (quotation.leadId) {
        await this.leads.activity(
          tx,
          ctx,
          quotation.leadId,
          'quotation',
          `Quotation ${quotation.quotationNumber} accepted`,
          { quotationId: id },
        );
      }
      return { decidedAt: new Date() };
    });
  }

  reject(ctx: AuthContext, id: string, reason: string) {
    return this.transition(ctx, id, ['sent'], 'rejected', async (tx, quotation) => {
      if (quotation.leadId) {
        await this.leads.activity(
          tx,
          ctx,
          quotation.leadId,
          'quotation',
          `Quotation ${quotation.quotationNumber} rejected: ${reason}`,
          { quotationId: id },
        );
      }
      return { decidedAt: new Date(), rejectionReason: reason };
    });
  }

  expire(ctx: AuthContext, id: string) {
    return this.transition(ctx, id, ['sent'], 'expired', async () => ({ decidedAt: new Date() }));
  }

  /** Creates a new draft revision (same number, revision + 1) and marks this one as revised. */
  revise(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.find(tx, ctx, id, 'quotation.manage');
      this.assertStatus(
        before,
        ['sent', 'rejected', 'expired'],
        'Only sent, rejected or expired quotations can be revised',
      );
      const built = await this.builder.build(tx, ctx.organizationId, {
        customerId: before.customerId,
        placeOfSupplyState: before.placeOfSupplyState,
        items: inputsFromItems(before.items),
        overallDiscountType: before.overallDiscountType,
        overallDiscountValue: before.overallDiscountValue.toString(),
      });
      await tx.quotation.update({ where: { id }, data: { status: 'revised' } });
      const today = localDate(new Date(), ctx.timezone);
      const revision = await tx.quotation.create({
        data: {
          organizationId: ctx.organizationId,
          quotationNumber: before.quotationNumber,
          revision: before.revision + 1,
          previousRevisionId: id,
          leadId: before.leadId,
          ownerId: before.ownerId,
          createdById: ctx.userId,
          quotationDate: dateOnly(today),
          validUntil: dateOnly(addDays(today, built.settings.quotationValidityDays)),
          terms: before.terms,
          paymentTerms: before.paymentTerms,
          notes: before.notes,
          ...documentColumns(built),
          items: { createMany: { data: built.items } },
        },
        include,
      });
      await this.audit.record(tx, ctx, {
        action: 'quotation.revised',
        entityType: 'quotation',
        entityId: revision.id,
        before,
        after: revision,
      });
      return revision;
    });
  }

  convertToProforma(ctx: AuthContext, id: string) {
    if (!this.scopes.has(ctx, 'proforma.manage')) {
      throw forbidden('Requires the proforma.manage permission');
    }
    return this.db.run(ctx.organizationId, async (tx) => {
      const quotation = await this.find(tx, ctx, id, 'quotation.read');
      this.assertStatus(quotation, ['sent', 'accepted'], 'Only sent or accepted quotations can be converted');
      return this.proformas.createDraft(tx, ctx, {
        customerId: quotation.customerId,
        placeOfSupplyState: quotation.placeOfSupplyState,
        items: inputsFromItems(quotation.items),
        overallDiscountType: quotation.overallDiscountType,
        overallDiscountValue: quotation.overallDiscountValue.toString(),
        terms: quotation.terms,
        notes: quotation.notes,
        quotationId: id,
      });
    });
  }

  convertToInvoice(ctx: AuthContext, id: string) {
    if (!this.scopes.has(ctx, 'invoice.manage')) {
      throw forbidden('Requires the invoice.manage permission');
    }
    return this.db.run(ctx.organizationId, async (tx) => {
      const quotation = await this.find(tx, ctx, id, 'quotation.read');
      this.assertStatus(
        quotation,
        ['accepted'],
        'Only accepted quotations can be converted to a tax invoice',
      );
      return this.invoices.createDraft(tx, ctx, {
        customerId: quotation.customerId,
        placeOfSupplyState: quotation.placeOfSupplyState,
        items: inputsFromItems(quotation.items),
        overallDiscountType: quotation.overallDiscountType,
        overallDiscountValue: quotation.overallDiscountValue.toString(),
        terms: quotation.terms,
        notes: quotation.notes,
        quotationId: id,
      });
    });
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  private transition(
    ctx: AuthContext,
    id: string,
    from: Quotation['status'][],
    to: Quotation['status'],
    extra: (tx: Tx, quotation: Quotation) => Promise<Prisma.QuotationUpdateInput>,
  ) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.find(tx, ctx, id, 'quotation.manage');
      this.assertStatus(before, from, `Only ${from.join(' or ')} quotations can become ${to}`);
      const after = await tx.quotation.update({
        where: { id },
        data: { status: to, ...(await extra(tx, before)) },
        include,
      });
      await this.audit.record(tx, ctx, {
        action: `quotation.${to}`,
        entityType: 'quotation',
        entityId: id,
        before,
        after,
      });
      return after;
    });
  }

  private async find(
    tx: Tx,
    ctx: AuthContext,
    id: string,
    permission: 'quotation.read' | 'quotation.manage',
  ) {
    const quotation = await tx.quotation.findFirst({
      where: {
        AND: [
          { id, organizationId: ctx.organizationId },
          await this.scopes.ownerWhere(tx, ctx, permission, 'ownerId'),
        ],
      },
      include,
    });
    if (!quotation) {
      throw notFound('Quotation');
    }
    return quotation;
  }

  private assertStatus(
    quotation: Pick<Quotation, 'status'>,
    allowed: Quotation['status'][],
    message: string,
  ) {
    if (!allowed.includes(quotation.status)) {
      throw conflict('INVALID_STATUS', message, { status: quotation.status });
    }
  }

  private async resolveOwner(tx: Tx, ctx: AuthContext, ownerId: string | undefined): Promise<string> {
    if (!ownerId || ownerId === ctx.userId) {
      return ctx.userId;
    }
    const member = await tx.membership.findFirst({
      where: { organizationId: ctx.organizationId, userId: ownerId, status: 'active' },
    });
    if (!member) {
      throw unprocessable('INVALID_OWNER', 'The owner must be an active member');
    }
    if (!(await this.scopes.canActOn(tx, ctx, 'quotation.manage', ownerId))) {
      throw forbidden('You can only create quotations for yourself or your team');
    }
    return ownerId;
  }

  private async linkLead(tx: Tx, ctx: AuthContext, leadId: string | null, customerId: string) {
    if (!leadId) {
      return;
    }
    const lead = await this.leads.findVisible(tx, ctx, leadId, 'lead.read');
    if (lead.customerId && lead.customerId !== customerId) {
      throw unprocessable('LEAD_CUSTOMER_MISMATCH', 'The lead belongs to a different customer');
    }
    if (!lead.customerId) {
      await tx.lead.update({ where: { id: leadId }, data: { customerId } });
    }
  }

  private present<T extends Pick<Quotation, 'status' | 'validUntil'>>(quotation: T, today: string) {
    return {
      ...quotation,
      isExpired: quotation.status === 'sent' && (toDay(quotation.validUntil) ?? today) < today,
    };
  }
}

type IdParam = z.infer<typeof idParam>;

@ApiTags('Quotations')
@Controller('quotations')
export class QuotationsController {
  constructor(private readonly quotations: QuotationsService) {}

  @Get()
  @RequirePermission('quotation.read')
  @ApiOperation({ summary: 'List quotations (own/team/org scope by owner)' })
  list(@Ctx() ctx: AuthContext, @Query({ schema: listQuery }) query: z.infer<typeof listQuery>) {
    return this.quotations.list(ctx, query);
  }

  @Post('preview')
  @RequirePermission('quotation.manage')
  @HttpCode(200)
  @ApiOperation({ summary: 'Calculate GST and totals without saving (for the quotation builder)' })
  preview(@Ctx() ctx: AuthContext, @Body({ schema: previewInput }) body: z.infer<typeof previewInput>) {
    return this.quotations.preview(ctx, body);
  }

  @Post()
  @RequirePermission('quotation.manage')
  @ApiOperation({ summary: 'Create a draft quotation; GST is calculated on the server' })
  create(
    @Ctx() ctx: AuthContext,
    @Body({ schema: createQuotationBody }) body: z.infer<typeof createQuotationBody>,
  ) {
    return this.quotations.create(ctx, body);
  }

  @Get(':id')
  @RequirePermission('quotation.read')
  @ApiOperation({ summary: 'Get a quotation with its lines' })
  get(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.quotations.get(ctx, params.id);
  }

  @Patch(':id')
  @RequirePermission('quotation.manage')
  @ApiOperation({ summary: 'Edit a draft quotation (lines are replaced and recalculated)' })
  update(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: updateQuotationBody }) body: z.infer<typeof updateQuotationBody>,
  ) {
    return this.quotations.update(ctx, params.id, body);
  }

  @Delete(':id')
  @RequirePermission('quotation.manage')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a draft quotation' })
  async remove(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam): Promise<void> {
    await this.quotations.remove(ctx, params.id);
  }

  @Post(':id/send')
  @RequirePermission('quotation.manage')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark as sent (moves the lead to "quotation sent")' })
  send(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.quotations.send(ctx, params.id);
  }

  @Post(':id/accept')
  @RequirePermission('quotation.manage')
  @HttpCode(200)
  @ApiOperation({ summary: 'Record that the customer accepted' })
  accept(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.quotations.accept(ctx, params.id);
  }

  @Post(':id/reject')
  @RequirePermission('quotation.manage')
  @HttpCode(200)
  @ApiOperation({ summary: 'Record that the customer rejected, with a reason' })
  reject(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: rejectBody }) body: z.infer<typeof rejectBody>,
  ) {
    return this.quotations.reject(ctx, params.id, body.reason);
  }

  @Post(':id/expire')
  @RequirePermission('quotation.manage')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark a sent quotation as expired' })
  expire(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.quotations.expire(ctx, params.id);
  }

  @Post(':id/revise')
  @RequirePermission('quotation.manage')
  @ApiOperation({ summary: 'Create the next revision as a draft (same number, revision + 1)' })
  revise(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.quotations.revise(ctx, params.id);
  }

  @Post(':id/convert-to-proforma')
  @RequirePermission('quotation.read')
  @ApiOperation({
    summary: 'Create a draft proforma invoice from a sent or accepted quotation (needs proforma.manage)',
  })
  toProforma(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.quotations.convertToProforma(ctx, params.id);
  }

  @Post(':id/convert-to-invoice')
  @RequirePermission('quotation.read')
  @ApiOperation({ summary: 'Create a draft tax invoice from an accepted quotation (needs invoice.manage)' })
  toInvoice(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.quotations.convertToInvoice(ctx, params.id);
  }
}
