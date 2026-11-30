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
import { Prisma, type TaxInvoice } from '@crm/db';
import { z } from 'zod';
import { addDays, dateOnly, localDate, toDay } from '../../common/dates';
import { conflict, notFound, unprocessable } from '../../common/errors';
import { pageArgs, pagination, sortParam, toOrderBy, toPage } from '../../common/pagination';
import type { AuthContext } from '../../common/request-context';
import { idParam, isoDate, queryBoolean, queryList } from '../../common/schemas';
import { TenantDb, type Tx } from '../../prisma/tenant-db.service';
import { Ctx, RequirePermission } from '../access/access.decorators';
import { AuditService } from '../core/audit.service';
import { financialYear, formatDocumentNumber, NumberingService } from '../core/numbering';
import { LeadsService } from '../leads/leads.service';
import {
  DocumentBuilder,
  documentInput,
  previewInput,
  inputsFromItems,
  partySnapshots,
  sellerSnapshot,
  type BuiltDocument,
  type DocumentInput,
} from './document-builder';
import { amountInWords } from './gst';

/** GST rule 46: invoice numbers are at most 16 characters. */
const MAX_INVOICE_NUMBER_LENGTH = 16;

const createBody = documentInput;
const updateBody = documentInput.partial();
const issueBody = z.object({
  invoiceDate: isoDate
    .optional()
    .describe('Defaults to today; cannot be in the future or before the previous invoice'),
  dueDate: isoDate.optional().describe('Defaults to the company payment period'),
});
const cancelBody = z.object({ reason: z.string().trim().min(5).max(1000) });
const listQuery = z.object({
  ...pagination,
  q: z.string().trim().max(60).optional().describe('Invoice number'),
  status: queryList(z.enum(['draft', 'issued', 'cancelled'])).optional(),
  paymentStatus: queryList(z.enum(['unpaid', 'partial', 'paid'])).optional(),
  overdue: queryBoolean.optional(),
  customerId: z.uuid().optional(),
  financialYear: z
    .string()
    .regex(/^\d{4}(-\d{2})?$/)
    .optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  sort: sortParam(['invoiceDate', 'createdAt', 'grandTotal', 'invoiceNumber', 'dueDate'], '-createdAt'),
});

const include = {
  customer: { select: { id: true, customerNumber: true, name: true, gstin: true } },
  quotation: { select: { id: true, quotationNumber: true, revision: true } },
  proformaInvoice: { select: { id: true, proformaNumber: true } },
  items: { orderBy: { lineNo: 'asc' as const } },
  payments: {
    select: { id: true, receiptNumber: true, amount: true, paidOn: true, method: true, status: true },
    orderBy: { paidOn: 'asc' as const },
  },
  gstNotes: {
    select: {
      id: true,
      noteType: true,
      noteNumber: true,
      noteDate: true,
      reason: true,
      status: true,
      grandTotal: true,
    },
    orderBy: { createdAt: 'asc' as const },
  },
} satisfies Prisma.TaxInvoiceInclude;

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

/** What the customer owes for an invoice: its total plus debit notes minus credit notes. */
export function netReceivable(
  invoice: Pick<TaxInvoice, 'grandTotal' | 'creditTotal' | 'debitTotal'>,
): Prisma.Decimal {
  return invoice.grandTotal.plus(invoice.debitTotal).minus(invoice.creditTotal);
}

export function paymentStatusFor(
  amountPaid: Prisma.Decimal,
  receivable: Prisma.Decimal,
): TaxInvoice['paymentStatus'] {
  // Fully credited invoices owe nothing.
  if (receivable.lte(0)) return 'paid';
  if (amountPaid.lte(0)) return 'unpaid';
  return amountPaid.gte(receivable) ? 'paid' : 'partial';
}

@Injectable()
export class TaxInvoicesService {
  constructor(
    private readonly db: TenantDb,
    private readonly builder: DocumentBuilder,
    private readonly numbering: NumberingService,
    private readonly audit: AuditService,
    private readonly leads: LeadsService,
  ) {}

  list(ctx: AuthContext, query: z.infer<typeof listQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const today = dateOnly(localDate(new Date(), ctx.timezone));
      const where: Prisma.TaxInvoiceWhereInput = {
        organizationId: ctx.organizationId,
        status: query.status ? { in: query.status } : undefined,
        paymentStatus: query.paymentStatus ? { in: query.paymentStatus } : undefined,
        customerId: query.customerId,
        financialYear: query.financialYear,
        invoiceNumber: query.q ? { contains: query.q.toUpperCase() } : undefined,
        invoiceDate: {
          gte: query.from ? dateOnly(query.from) : undefined,
          lte: query.to ? dateOnly(query.to) : undefined,
        },
        ...(query.overdue
          ? { status: 'issued', paymentStatus: { not: 'paid' }, dueDate: { lt: today } }
          : {}),
      };
      const [rows, total] = await Promise.all([
        tx.taxInvoice.findMany({
          where,
          include: { customer: include.customer },
          orderBy: toOrderBy(query.sort),
          ...pageArgs(query),
        }),
        tx.taxInvoice.count({ where }),
      ]);
      return toPage(
        rows.map((invoice) => this.present(invoice, today)),
        total,
        query,
      );
    });
  }

  get(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) =>
      this.present(await this.find(tx, ctx, id), dateOnly(localDate(new Date(), ctx.timezone))),
    );
  }

  create(ctx: AuthContext, body: z.infer<typeof createBody>) {
    return this.db.run(ctx.organizationId, (tx) => this.createDraft(tx, ctx, body));
  }

  /** Also used to convert quotations and proforma invoices. Drafts have no number yet. */
  async createDraft(
    tx: Tx,
    ctx: AuthContext,
    input: Omit<DocumentInput, 'terms' | 'notes'> & {
      terms?: string | null;
      notes?: string | null;
      quotationId?: string;
      proformaInvoiceId?: string;
    },
  ) {
    const converted = Boolean(input.quotationId || input.proformaInvoiceId);
    const built = await this.builder.build(tx, ctx.organizationId, input, {
      requireActiveCustomer: !converted,
      pricing: converted ? undefined : { ctx, date: localDate(new Date(), ctx.timezone), mode: 'enforce' },
    });
    const invoice = await tx.taxInvoice.create({
      data: {
        organizationId: ctx.organizationId,
        quotationId: input.quotationId ?? null,
        proformaInvoiceId: input.proformaInvoiceId ?? null,
        createdById: ctx.userId,
        terms: input.terms ?? built.settings.defaultTerms,
        notes: input.notes,
        ...columns(built),
        items: { createMany: { data: built.items } },
      },
      include,
    });
    await this.audit.record(tx, ctx, {
      action: 'tax_invoice.created',
      entityType: 'tax_invoice',
      entityId: invoice.id,
      after: invoice,
    });
    return invoice;
  }

  update(ctx: AuthContext, id: string, body: z.infer<typeof updateBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.find(tx, ctx, id);
      this.assertDraft(before);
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
      await tx.taxInvoiceItem.deleteMany({ where: { taxInvoiceId: id } });
      const after = await tx.taxInvoice.update({
        where: { id },
        data: {
          ...columns(built),
          terms: body.terms,
          notes: body.notes,
          items: { createMany: { data: built.items } },
        },
        include,
      });
      await this.audit.record(tx, ctx, {
        action: 'tax_invoice.updated',
        entityType: 'tax_invoice',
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
      this.assertDraft(before);
      await tx.taxInvoice.delete({ where: { id } });
      await this.audit.record(tx, ctx, {
        action: 'tax_invoice.deleted',
        entityType: 'tax_invoice',
        entityId: id,
        before,
      });
    });
  }

  /**
   * Issues a draft in one transaction: recalculates with the current GST state, takes the next
   * gapless number for the financial year, freezes seller/buyer details and applies any advance
   * payments received against the proforma. After this the invoice is immutable (database trigger).
   */
  issue(ctx: AuthContext, id: string, body: z.infer<typeof issueBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM tax_invoices WHERE id = ${id}::uuid FOR UPDATE`;
      const before = await this.find(tx, ctx, id);
      this.assertDraft(before);

      const built = await this.builder.build(tx, ctx.organizationId, {
        customerId: before.customerId,
        placeOfSupplyState: before.placeOfSupplyState,
        items: inputsFromItems(before.items),
        overallDiscountType: before.overallDiscountType,
        overallDiscountValue: before.overallDiscountValue.toString(),
      });
      const settings = built.settings;
      if (!settings.gstin) {
        throw unprocessable(
          'COMPANY_GSTIN_REQUIRED',
          'Add your GSTIN in company settings before issuing tax invoices',
        );
      }
      if (built.items.every((item) => item.itemType === 'optional')) {
        throw unprocessable('NO_BILLABLE_LINES', 'The invoice has no billable lines');
      }

      const today = localDate(new Date(), ctx.timezone);
      const invoiceDate = body.invoiceDate ?? today;
      if (invoiceDate > today) {
        throw unprocessable('INVOICE_DATE_IN_FUTURE', 'The invoice date cannot be in the future');
      }
      const fy = financialYear(invoiceDate, settings.fyStartMonth);
      const latest = await tx.taxInvoice.findFirst({
        where: { organizationId: ctx.organizationId, financialYear: fy, status: { not: 'draft' } },
        orderBy: { invoiceDate: 'desc' },
        select: { invoiceDate: true, invoiceNumber: true },
      });
      if (latest?.invoiceDate && dateOnly(invoiceDate) < latest.invoiceDate) {
        throw unprocessable(
          'INVOICE_DATE_BEFORE_PREVIOUS',
          `Invoices must be dated in sequence; ${latest.invoiceNumber} is dated ${toDay(latest.invoiceDate)}`,
        );
      }
      const dueDate = body.dueDate ?? addDays(invoiceDate, settings.invoiceDueDays);
      if (dueDate < invoiceDate) {
        throw unprocessable('INVALID_DUE_DATE', 'The due date cannot be before the invoice date');
      }

      const value = await this.numbering.next(tx, ctx.organizationId, 'tax_invoice', fy);
      const invoiceNumber = formatDocumentNumber(settings.invoicePrefix, fy, value);
      if (invoiceNumber.length > MAX_INVOICE_NUMBER_LENGTH) {
        throw unprocessable(
          'INVOICE_NUMBER_TOO_LONG',
          `${invoiceNumber} exceeds 16 characters; shorten the invoice prefix`,
        );
      }
      const parties = partySnapshots(built.customer);

      // Recalculate lines while still a draft (the trigger freezes them once issued).
      await tx.taxInvoiceItem.deleteMany({ where: { taxInvoiceId: id } });
      await tx.taxInvoiceItem.createMany({
        data: built.items.map((item) => ({ ...item, taxInvoiceId: id })),
      });

      // Advance payments received against the source proforma are applied to this invoice.
      const grandTotal = new Prisma.Decimal(built.totals.grandTotal);
      let amountPaid = new Prisma.Decimal(0);
      if (before.proformaInvoiceId) {
        const advances = await tx.payment.findMany({
          where: { proformaInvoiceId: before.proformaInvoiceId, status: 'received', taxInvoiceId: null },
          orderBy: { paidOn: 'asc' },
        });
        for (const advance of advances) {
          if (amountPaid.plus(advance.amount).gt(grandTotal)) {
            break;
          }
          amountPaid = amountPaid.plus(advance.amount);
          await tx.payment.update({ where: { id: advance.id }, data: { taxInvoiceId: id } });
        }
        await tx.proformaInvoice.update({
          where: { id: before.proformaInvoiceId },
          data: { status: 'converted' },
        });
      }

      const after = await tx.taxInvoice.update({
        where: { id },
        data: {
          ...columns(built),
          status: 'issued',
          invoiceNumber,
          financialYear: fy,
          invoiceDate: dateOnly(invoiceDate),
          dueDate: dateOnly(dueDate),
          customerGstin: built.customer.gstin,
          sellerSnapshot: sellerSnapshot(settings),
          billToSnapshot: parties.billTo,
          shipToSnapshot: parties.shipTo,
          amountInWords: amountInWords(built.totals.grandTotal),
          amountPaid,
          paymentStatus: paymentStatusFor(amountPaid, grandTotal),
          issuedAt: new Date(),
          issuedById: ctx.userId,
        },
        include,
      });

      if (before.quotationId) {
        const quotation = await tx.quotation.findUnique({
          where: { id: before.quotationId },
          select: { leadId: true },
        });
        if (quotation?.leadId) {
          const lead = await tx.lead.findUniqueOrThrow({
            where: { id: quotation.leadId },
            select: { status: true },
          });
          if (lead.status !== 'won' && lead.status !== 'lost') {
            await tx.lead.update({
              where: { id: quotation.leadId },
              data: { status: 'won', wonAt: new Date() },
            });
          }
          await this.leads.activity(
            tx,
            ctx,
            quotation.leadId,
            'system',
            `Tax invoice ${invoiceNumber} issued`,
            { taxInvoiceId: id },
          );
        }
      }
      await this.audit.record(tx, ctx, {
        action: 'tax_invoice.issued',
        entityType: 'tax_invoice',
        entityId: id,
        before,
        after,
      });
      return after;
    });
  }

  /** Cancels an issued invoice. Its number stays used (no gaps); payments must be voided first. */
  cancel(ctx: AuthContext, id: string, reason: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM tax_invoices WHERE id = ${id}::uuid FOR UPDATE`;
      const before = await this.find(tx, ctx, id);
      if (before.status !== 'issued') {
        throw conflict('INVALID_STATUS', 'Only issued invoices can be cancelled; delete drafts instead', {
          status: before.status,
        });
      }
      if (before.amountPaid.gt(0)) {
        throw conflict('INVOICE_HAS_PAYMENTS', 'Void the payments recorded against this invoice first');
      }
      if (before.gstNotes.some((note) => note.status === 'issued')) {
        throw conflict(
          'INVOICE_HAS_NOTES',
          'Cancel the credit and debit notes raised against this invoice first',
        );
      }
      const after = await tx.taxInvoice.update({
        where: { id },
        data: {
          status: 'cancelled',
          cancelledAt: new Date(),
          cancelReason: reason,
          cancelledById: ctx.userId,
        },
        include,
      });
      await this.audit.record(tx, ctx, {
        action: 'tax_invoice.cancelled',
        entityType: 'tax_invoice',
        entityId: id,
        before,
        after,
      });
      return after;
    });
  }

  async find(tx: Tx, ctx: AuthContext, id: string) {
    const invoice = await tx.taxInvoice.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include,
    });
    if (!invoice) {
      throw notFound('Tax invoice');
    }
    return invoice;
  }

  private assertDraft(invoice: Pick<TaxInvoice, 'status'>) {
    if (invoice.status !== 'draft') {
      throw conflict(
        'IMMUTABLE_DOCUMENT',
        'Issued invoices cannot be changed; cancel it or raise a credit note',
        {
          status: invoice.status,
        },
      );
    }
  }

  private present<
    T extends Pick<
      TaxInvoice,
      'status' | 'paymentStatus' | 'dueDate' | 'grandTotal' | 'amountPaid' | 'creditTotal' | 'debitTotal'
    >,
  >(invoice: T, today: Date) {
    return {
      ...invoice,
      netTotal: netReceivable(invoice).toFixed(2),
      balanceDue:
        invoice.status === 'issued' ? netReceivable(invoice).minus(invoice.amountPaid).toFixed(2) : '0.00',
      isOverdue:
        invoice.status === 'issued' &&
        invoice.paymentStatus !== 'paid' &&
        invoice.dueDate !== null &&
        invoice.dueDate < today,
    };
  }
}

type IdParam = z.infer<typeof idParam>;

@ApiTags('GST tax invoices')
@Controller('tax-invoices')
export class TaxInvoicesController {
  constructor(
    private readonly invoices: TaxInvoicesService,
    private readonly builder: DocumentBuilder,
  ) {}

  @Get()
  @RequirePermission('invoice.read')
  @ApiOperation({
    summary: 'List tax invoices (filters: status, payment status, overdue, customer, FY, dates)',
  })
  list(@Ctx() ctx: AuthContext, @Query({ schema: listQuery }) query: z.infer<typeof listQuery>) {
    return this.invoices.list(ctx, query);
  }

  @Post()
  @RequirePermission('invoice.manage')
  @ApiOperation({ summary: 'Create a draft tax invoice (numbered when issued)' })
  create(@Ctx() ctx: AuthContext, @Body({ schema: createBody }) body: z.infer<typeof createBody>) {
    return this.invoices.create(ctx, body);
  }

  @Post('preview')
  @RequirePermission('invoice.manage')
  @HttpCode(200)
  @ApiOperation({ summary: 'Calculate GST and totals without saving (for the document builder)' })
  preview(@Ctx() ctx: AuthContext, @Body({ schema: previewInput }) body: z.infer<typeof previewInput>) {
    return this.builder.preview(ctx, body);
  }

  @Get(':id')
  @RequirePermission('invoice.read')
  @ApiOperation({ summary: 'Get a tax invoice with lines, payments, balance due and overdue flag' })
  get(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.invoices.get(ctx, params.id);
  }

  @Patch(':id')
  @RequirePermission('invoice.manage')
  @ApiOperation({ summary: 'Edit a draft invoice (issued invoices are immutable: 409)' })
  update(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: updateBody }) body: z.infer<typeof updateBody>,
  ) {
    return this.invoices.update(ctx, params.id, body);
  }

  @Delete(':id')
  @RequirePermission('invoice.manage')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a draft invoice' })
  async remove(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam): Promise<void> {
    await this.invoices.remove(ctx, params.id);
  }

  @Post(':id/issue')
  @RequirePermission('invoice.issue')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Issue the invoice',
    description:
      'One transaction with a row lock: recalculates GST, assigns the next gapless number for the financial year ' +
      '(unique per organisation), freezes party details and applies proforma advances.',
  })
  issue(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: issueBody }) body: z.infer<typeof issueBody>,
  ) {
    return this.invoices.issue(ctx, params.id, body);
  }

  @Post(':id/cancel')
  @RequirePermission('invoice.cancel')
  @HttpCode(200)
  @ApiOperation({ summary: 'Cancel an issued invoice with a reason (its number stays used)' })
  cancel(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: cancelBody }) body: z.infer<typeof cancelBody>,
  ) {
    return this.invoices.cancel(ctx, params.id, body.reason);
  }
}
