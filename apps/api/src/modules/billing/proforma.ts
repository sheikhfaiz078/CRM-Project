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
import type { Prisma, ProformaInvoice } from '@crm/db';
import { z } from 'zod';
import { dateOnly, localDate } from '../../common/dates';
import { conflict, forbidden, notFound } from '../../common/errors';
import { pageArgs, pagination, sortParam, toOrderBy, toPage } from '../../common/pagination';
import type { AuthContext } from '../../common/request-context';
import { idParam, isoDate, queryList } from '../../common/schemas';
import { TenantDb, type Tx } from '../../prisma/tenant-db.service';
import { Ctx, RequirePermission } from '../access/access.decorators';
import { ScopeService } from '../access/scope.service';
import { AuditService } from '../core/audit.service';
import { financialYear, formatDocumentNumber, NumberingService } from '../core/numbering';
import {
  bankSnapshot,
  DocumentBuilder,
  documentInput,
  previewInput,
  inputsFromItems,
  partySnapshots,
  sellerSnapshot,
  type BuiltDocument,
  type DocumentInput,
} from './document-builder';
import { TaxInvoicesService } from './tax-invoices';

const STATUSES = ['draft', 'issued', 'converted', 'cancelled'] as const;

const createBody = documentInput.extend({ validUntil: isoDate.optional() });
const updateBody = createBody.partial();
const issueBody = z.object({ proformaDate: isoDate.optional().describe('Defaults to today') });
const cancelBody = z.object({ reason: z.string().trim().min(5).max(1000) });
const listQuery = z.object({
  ...pagination,
  q: z.string().trim().max(60).optional(),
  status: queryList(z.enum(STATUSES)).optional(),
  customerId: z.uuid().optional(),
  quotationId: z.uuid().optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  sort: sortParam(['proformaDate', 'createdAt', 'grandTotal', 'proformaNumber'], '-createdAt'),
});

const include = {
  customer: { select: { id: true, customerNumber: true, name: true, gstin: true } },
  quotation: { select: { id: true, quotationNumber: true, revision: true } },
  items: { orderBy: { lineNo: 'asc' as const } },
  payments: {
    where: { status: 'received' as const },
    select: { id: true, receiptNumber: true, amount: true, paidOn: true },
  },
} satisfies Prisma.ProformaInvoiceInclude;

function columns(built: BuiltDocument) {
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
export class ProformaService {
  constructor(
    private readonly db: TenantDb,
    private readonly builder: DocumentBuilder,
    private readonly numbering: NumberingService,
    private readonly audit: AuditService,
    private readonly scopes: ScopeService,
    private readonly invoices: TaxInvoicesService,
  ) {}

  list(ctx: AuthContext, query: z.infer<typeof listQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const where: Prisma.ProformaInvoiceWhereInput = {
        organizationId: ctx.organizationId,
        status: query.status ? { in: query.status } : undefined,
        customerId: query.customerId,
        quotationId: query.quotationId,
        proformaNumber: query.q ? { contains: query.q.toUpperCase() } : undefined,
        proformaDate: {
          gte: query.from ? dateOnly(query.from) : undefined,
          lte: query.to ? dateOnly(query.to) : undefined,
        },
      };
      const [rows, total] = await Promise.all([
        tx.proformaInvoice.findMany({
          where,
          include: { customer: include.customer, quotation: include.quotation },
          orderBy: toOrderBy(query.sort),
          ...pageArgs(query),
        }),
        tx.proformaInvoice.count({ where }),
      ]);
      return toPage(rows, total, query);
    });
  }

  get(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, (tx) => this.find(tx, ctx, id));
  }

  create(ctx: AuthContext, body: z.infer<typeof createBody>) {
    return this.db.run(ctx.organizationId, (tx) => this.createDraft(tx, ctx, body));
  }

  /** Also used to convert a quotation. */
  async createDraft(
    tx: Tx,
    ctx: AuthContext,
    input: Omit<DocumentInput, 'terms' | 'notes'> & {
      terms?: string | null;
      notes?: string | null;
      validUntil?: string;
      quotationId?: string;
    },
  ) {
    const built = await this.builder.build(tx, ctx.organizationId, input, {
      requireActiveCustomer: !input.quotationId,
      pricing: input.quotationId
        ? undefined
        : { ctx, date: localDate(new Date(), ctx.timezone), mode: 'enforce' },
    });
    const proforma = await tx.proformaInvoice.create({
      data: {
        organizationId: ctx.organizationId,
        quotationId: input.quotationId ?? null,
        createdById: ctx.userId,
        proformaDate: dateOnly(localDate(new Date(), ctx.timezone)),
        validUntil: input.validUntil ? dateOnly(input.validUntil) : null,
        terms: input.terms ?? built.settings.defaultTerms,
        notes: input.notes,
        ...columns(built),
        items: { createMany: { data: built.items } },
      },
      include,
    });
    await this.audit.record(tx, ctx, {
      action: 'proforma.created',
      entityType: 'proforma_invoice',
      entityId: proforma.id,
      after: proforma,
    });
    return proforma;
  }

  update(ctx: AuthContext, id: string, body: z.infer<typeof updateBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.find(tx, ctx, id);
      this.assertStatus(before, ['draft'], 'Only draft proforma invoices can be edited');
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
            date: localDate(new Date(), ctx.timezone),
            mode: 'enforce',
            existing: before.items,
          },
        },
      );
      await tx.proformaInvoiceItem.deleteMany({ where: { proformaInvoiceId: id } });
      const after = await tx.proformaInvoice.update({
        where: { id },
        data: {
          ...columns(built),
          validUntil: body.validUntil ? dateOnly(body.validUntil) : undefined,
          terms: body.terms,
          notes: body.notes,
          items: { createMany: { data: built.items } },
        },
        include,
      });
      await this.audit.record(tx, ctx, {
        action: 'proforma.updated',
        entityType: 'proforma_invoice',
        entityId: id,
        before,
        after,
      });
      return after;
    });
  }

  remove(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.find(tx, ctx, id);
      this.assertStatus(before, ['draft'], 'Only draft proforma invoices can be deleted');
      await tx.proformaInvoice.delete({ where: { id } });
      await this.audit.record(tx, ctx, {
        action: 'proforma.deleted',
        entityType: 'proforma_invoice',
        entityId: id,
        before,
      });
    });
  }

  /** Assigns the proforma number and freezes seller, buyer and bank details. */
  issue(ctx: AuthContext, id: string, body: z.infer<typeof issueBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM proforma_invoices WHERE id = ${id}::uuid FOR UPDATE`;
      const before = await this.find(tx, ctx, id);
      this.assertStatus(before, ['draft'], 'This proforma invoice is already issued');
      const built = await this.builder.build(tx, ctx.organizationId, {
        customerId: before.customerId,
        placeOfSupplyState: before.placeOfSupplyState,
        items: inputsFromItems(before.items),
        overallDiscountType: before.overallDiscountType,
        overallDiscountValue: before.overallDiscountValue.toString(),
      });
      const date = body.proformaDate ?? localDate(new Date(), ctx.timezone);
      const fy = financialYear(date, built.settings.fyStartMonth);
      const value = await this.numbering.next(tx, ctx.organizationId, 'proforma_invoice', fy);
      const parties = partySnapshots(built.customer);
      await tx.proformaInvoiceItem.deleteMany({ where: { proformaInvoiceId: id } });
      const after = await tx.proformaInvoice.update({
        where: { id },
        data: {
          ...columns(built),
          status: 'issued',
          proformaNumber: formatDocumentNumber(built.settings.proformaPrefix, fy, value),
          financialYear: fy,
          proformaDate: dateOnly(date),
          sellerSnapshot: sellerSnapshot(built.settings),
          billToSnapshot: parties.billTo,
          shipToSnapshot: parties.shipTo,
          bankDetailsSnapshot: bankSnapshot(built.settings),
          issuedAt: new Date(),
          items: { createMany: { data: built.items } },
        },
        include,
      });
      await this.audit.record(tx, ctx, {
        action: 'proforma.issued',
        entityType: 'proforma_invoice',
        entityId: id,
        before,
        after,
      });
      return after;
    });
  }

  cancel(ctx: AuthContext, id: string, reason: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM proforma_invoices WHERE id = ${id}::uuid FOR UPDATE`;
      const before = await this.find(tx, ctx, id);
      this.assertStatus(
        before,
        ['draft', 'issued'],
        'Only draft or issued proforma invoices can be cancelled',
      );
      if (before.payments.length > 0) {
        throw conflict(
          'PROFORMA_HAS_PAYMENTS',
          'Void the advance payments received against this proforma first',
        );
      }
      const after = await tx.proformaInvoice.update({
        where: { id },
        data: { status: 'cancelled', cancelledAt: new Date(), cancelReason: reason },
        include,
      });
      await this.audit.record(tx, ctx, {
        action: 'proforma.cancelled',
        entityType: 'proforma_invoice',
        entityId: id,
        before,
        after,
      });
      return after;
    });
  }

  convertToInvoice(ctx: AuthContext, id: string) {
    if (!this.scopes.has(ctx, 'invoice.manage')) {
      throw forbidden('Requires the invoice.manage permission');
    }
    return this.db.run(ctx.organizationId, async (tx) => {
      const proforma = await this.find(tx, ctx, id);
      this.assertStatus(proforma, ['issued'], 'Only issued proforma invoices can be converted');
      const existing = await tx.taxInvoice.findFirst({
        where: { proformaInvoiceId: id, status: { not: 'cancelled' } },
        select: { id: true },
      });
      if (existing) {
        throw conflict('ALREADY_CONVERTED', 'A tax invoice already exists for this proforma', {
          taxInvoiceId: existing.id,
        });
      }
      return this.invoices.createDraft(tx, ctx, {
        customerId: proforma.customerId,
        placeOfSupplyState: proforma.placeOfSupplyState,
        items: inputsFromItems(proforma.items),
        overallDiscountType: proforma.overallDiscountType,
        overallDiscountValue: proforma.overallDiscountValue.toString(),
        terms: proforma.terms,
        notes: proforma.notes,
        quotationId: proforma.quotationId ?? undefined,
        proformaInvoiceId: id,
      });
    });
  }

  private async find(tx: Tx, ctx: AuthContext, id: string) {
    const proforma = await tx.proformaInvoice.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include,
    });
    if (!proforma) {
      throw notFound('Proforma invoice');
    }
    return proforma;
  }

  private assertStatus(
    proforma: Pick<ProformaInvoice, 'status'>,
    allowed: ProformaInvoice['status'][],
    message: string,
  ) {
    if (!allowed.includes(proforma.status)) {
      throw conflict('INVALID_STATUS', message, { status: proforma.status });
    }
  }
}

type IdParam = z.infer<typeof idParam>;

@ApiTags('Proforma invoices')
@Controller('proforma-invoices')
export class ProformaController {
  constructor(
    private readonly proformas: ProformaService,
    private readonly builder: DocumentBuilder,
  ) {}

  @Get()
  @RequirePermission('proforma.read')
  @ApiOperation({ summary: 'List proforma invoices' })
  list(@Ctx() ctx: AuthContext, @Query({ schema: listQuery }) query: z.infer<typeof listQuery>) {
    return this.proformas.list(ctx, query);
  }

  @Post()
  @RequirePermission('proforma.manage')
  @ApiOperation({ summary: 'Create a draft proforma invoice (clearly not a tax invoice)' })
  create(@Ctx() ctx: AuthContext, @Body({ schema: createBody }) body: z.infer<typeof createBody>) {
    return this.proformas.create(ctx, body);
  }

  @Post('preview')
  @RequirePermission('proforma.manage')
  @HttpCode(200)
  @ApiOperation({ summary: 'Calculate GST and totals without saving (for the document builder)' })
  preview(@Ctx() ctx: AuthContext, @Body({ schema: previewInput }) body: z.infer<typeof previewInput>) {
    return this.builder.preview(ctx, body);
  }

  @Get(':id')
  @RequirePermission('proforma.read')
  @ApiOperation({ summary: 'Get a proforma invoice with lines and advance payments' })
  get(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.proformas.get(ctx, params.id);
  }

  @Patch(':id')
  @RequirePermission('proforma.manage')
  @ApiOperation({ summary: 'Edit a draft proforma invoice' })
  update(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: updateBody }) body: z.infer<typeof updateBody>,
  ) {
    return this.proformas.update(ctx, params.id, body);
  }

  @Delete(':id')
  @RequirePermission('proforma.manage')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a draft proforma invoice' })
  async remove(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam): Promise<void> {
    await this.proformas.remove(ctx, params.id);
  }

  @Post(':id/issue')
  @RequirePermission('proforma.manage')
  @HttpCode(200)
  @ApiOperation({ summary: 'Issue: assigns the proforma number and freezes party and bank details' })
  issue(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: issueBody }) body: z.infer<typeof issueBody>,
  ) {
    return this.proformas.issue(ctx, params.id, body);
  }

  @Post(':id/cancel')
  @RequirePermission('proforma.manage')
  @HttpCode(200)
  @ApiOperation({ summary: 'Cancel (blocked while advance payments are recorded against it)' })
  cancel(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: cancelBody }) body: z.infer<typeof cancelBody>,
  ) {
    return this.proformas.cancel(ctx, params.id, body.reason);
  }

  @Post(':id/convert-to-invoice')
  @RequirePermission('proforma.read')
  @ApiOperation({ summary: 'Create the draft tax invoice for an issued proforma (needs invoice.manage)' })
  convert(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.proformas.convertToInvoice(ctx, params.id);
  }
}
