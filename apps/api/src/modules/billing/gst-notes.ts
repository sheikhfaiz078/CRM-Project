import { Body, Controller, Get, Injectable, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Prisma, type GstNoteType } from '@crm/db';
import { z } from 'zod';
import { dateOnly, localDate, toDay } from '../../common/dates';
import { conflict, notFound, unprocessable } from '../../common/errors';
import { pageArgs, pagination, sortParam, toOrderBy, toPage } from '../../common/pagination';
import type { AuthContext } from '../../common/request-context';
import { idParam, isoDate, money, optionalText, quantity, queryList } from '../../common/schemas';
import { TenantDb, type Tx } from '../../prisma/tenant-db.service';
import { Ctx, RequirePermission } from '../access/access.decorators';
import { AuditService } from '../core/audit.service';
import { financialYear, formatDocumentNumber, NumberingService } from '../core/numbering';
import { sellerSnapshot } from './document-builder';
import { amountInWords, calculateAdjustment, GstInputError, rupees } from './gst';
import { netReceivable, paymentStatusFor } from './tax-invoices';

const MAX_NUMBER_LENGTH = 16;

export const CREDIT_REASONS = [
  'goods_returned',
  'price_reduction',
  'discount_after_sale',
  'deficiency_in_service',
  'correction',
  'other',
] as const;
export const DEBIT_REASONS = ['price_increase', 'additional_quantity', 'correction', 'other'] as const;

const itemBody = z.object({
  invoiceItemId: z.uuid().describe('The tax invoice line being adjusted'),
  taxableValue: money.describe('Change in taxable value (before GST) for this line'),
  quantity: quantity.optional().describe('Quantity returned or added, when goods move'),
});
const baseBody = z.object({
  taxInvoiceId: z.uuid(),
  noteDate: isoDate
    .optional()
    .describe('Defaults to today; not before the invoice date or the previous note'),
  reasonText: optionalText(1000),
  items: z.array(itemBody).min(1).max(200),
});
export const creditNoteBody = baseBody.extend({ reason: z.enum(CREDIT_REASONS) });
export const debitNoteBody = baseBody.extend({ reason: z.enum(DEBIT_REASONS) });
const cancelBody = z.object({ reason: z.string().trim().min(5).max(1000) });
const listQuery = z.object({
  ...pagination,
  q: z.string().trim().max(40).optional().describe('Note number'),
  status: queryList(z.enum(['issued', 'cancelled'])).optional(),
  taxInvoiceId: z.uuid().optional(),
  customerId: z.uuid().optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  sort: sortParam(['noteDate', 'createdAt', 'grandTotal', 'noteNumber'], '-createdAt'),
});

const include = {
  customer: { select: { id: true, customerNumber: true, name: true, gstin: true } },
  taxInvoice: { select: { id: true, invoiceNumber: true, invoiceDate: true, grandTotal: true } },
  items: { orderBy: { lineNo: 'asc' as const } },
} satisfies Prisma.GstNoteInclude;

const LABEL: Record<GstNoteType, string> = { credit: 'Credit note', debit: 'Debit note' };

/** Section 34(2): a credit note must be issued by 30 November after the end of the invoice's financial year. */
export function creditNoteDeadline(invoiceFy: string, fyStartMonth: number): string {
  const startYear = Number(invoiceFy.slice(0, 4));
  // The financial year ends the day before the same month next year (calendar years: 31 December).
  const endYear = fyStartMonth === 1 ? startYear : startYear + 1;
  const endMonth = fyStartMonth === 1 ? 12 : fyStartMonth - 1;
  const deadlineYear = endMonth <= 11 ? endYear : endYear + 1;
  return `${deadlineYear}-11-30`;
}

@Injectable()
export class GstNotesService {
  constructor(
    private readonly db: TenantDb,
    private readonly numbering: NumberingService,
    private readonly audit: AuditService,
  ) {}

  list(ctx: AuthContext, type: GstNoteType, query: z.infer<typeof listQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const where: Prisma.GstNoteWhereInput = {
        organizationId: ctx.organizationId,
        noteType: type,
        status: query.status ? { in: query.status } : undefined,
        taxInvoiceId: query.taxInvoiceId,
        customerId: query.customerId,
        noteNumber: query.q ? { contains: query.q, mode: 'insensitive' } : undefined,
        noteDate: {
          gte: query.from ? dateOnly(query.from) : undefined,
          lte: query.to ? dateOnly(query.to) : undefined,
        },
      };
      const [rows, total] = await Promise.all([
        tx.gstNote.findMany({
          where,
          include: {
            customer: include.customer,
            taxInvoice: include.taxInvoice,
          },
          orderBy: toOrderBy(query.sort),
          ...pageArgs(query),
        }),
        tx.gstNote.count({ where }),
      ]);
      return toPage(rows, total, query);
    });
  }

  get(ctx: AuthContext, type: GstNoteType, id: string) {
    return this.db.run(ctx.organizationId, (tx) => this.find(tx, ctx, type, id));
  }

  /** Issues a credit or debit note in one transaction with a gapless number per financial year. */
  create(
    ctx: AuthContext,
    type: GstNoteType,
    body: z.infer<typeof creditNoteBody> | z.infer<typeof debitNoteBody>,
  ) {
    return this.db.run(ctx.organizationId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM tax_invoices WHERE id = ${body.taxInvoiceId}::uuid FOR UPDATE`;
      const invoice = await tx.taxInvoice.findFirst({
        where: { id: body.taxInvoiceId, organizationId: ctx.organizationId },
        include: { items: { orderBy: { lineNo: 'asc' } } },
      });
      if (!invoice) {
        throw notFound('Tax invoice');
      }
      if (invoice.status !== 'issued' || !invoice.invoiceDate || !invoice.financialYear) {
        throw conflict('INVALID_STATUS', `${LABEL[type]}s can only be raised against issued tax invoices`, {
          status: invoice.status,
        });
      }
      const settings = await tx.companySettings.findUniqueOrThrow({
        where: { organizationId: ctx.organizationId },
      });

      const today = localDate(new Date(), ctx.timezone);
      const noteDate = body.noteDate ?? today;
      const invoiceDate = toDay(invoice.invoiceDate)!;
      if (noteDate > today) {
        throw unprocessable('NOTE_DATE_IN_FUTURE', 'The note date cannot be in the future');
      }
      if (noteDate < invoiceDate) {
        throw unprocessable(
          'NOTE_DATE_BEFORE_INVOICE',
          `The note cannot be dated before the invoice (${invoiceDate})`,
        );
      }
      if (type === 'credit') {
        const deadline = creditNoteDeadline(invoice.financialYear, settings.fyStartMonth);
        if (noteDate > deadline) {
          throw unprocessable(
            'CREDIT_NOTE_TIME_LIMIT',
            `Credit notes for invoices of ${invoice.financialYear} had to be issued by ${deadline} (GST section 34)`,
          );
        }
      }
      const fy = financialYear(noteDate, settings.fyStartMonth);
      const latest = await tx.gstNote.findFirst({
        where: { organizationId: ctx.organizationId, noteType: type, financialYear: fy },
        orderBy: { noteDate: 'desc' },
        select: { noteDate: true, noteNumber: true },
      });
      if (latest && dateOnly(noteDate) < latest.noteDate) {
        throw unprocessable(
          'NOTE_DATE_BEFORE_PREVIOUS',
          `${LABEL[type]}s must be dated in sequence; ${latest.noteNumber} is dated ${toDay(latest.noteDate)}`,
        );
      }

      // Each line adjusts one invoice line, at that line's rates.
      const seen = new Set<string>();
      const adjustments = await this.adjustmentsByLine(tx, invoice.id);
      const lines = body.items.map((item, index) => {
        const source = invoice.items.find((line) => line.id === item.invoiceItemId);
        const path = `items.${index}`;
        if (!source || source.itemType === 'optional') {
          throw unprocessable('INVALID_INVOICE_LINE', 'Each line must be a billed line of this invoice', [
            { path: `${path}.invoiceItemId`, message: 'is not a billed line of the invoice' },
          ]);
        }
        if (seen.has(source.id)) {
          throw unprocessable('DUPLICATE_LINE', 'Each invoice line can appear once per note', [
            { path: `${path}.invoiceItemId`, message: 'appears more than once' },
          ]);
        }
        seen.add(source.id);
        const done = adjustments.get(source.id) ?? {
          credit: '0.00',
          debit: '0.00',
          creditQty: 0n,
          debitQty: 0n,
        };
        if (type === 'credit') {
          const available = rupees.sub(rupees.add(source.taxableValue.toFixed(2), done.debit), done.credit);
          if (rupees.cmp(item.taxableValue, available) > 0) {
            throw unprocessable(
              'CREDIT_EXCEEDS_INVOICE',
              `Line ${source.lineNo} can be credited by at most ${available} (taxable value)`,
              [{ path: `${path}.taxableValue`, message: `must be at most ${available}` }],
            );
          }
          if (item.quantity !== undefined) {
            const qty = milli(item.quantity);
            const availableQty = milli(source.quantity.toFixed(3)) + done.debitQty - done.creditQty;
            if (qty > availableQty) {
              throw unprocessable(
                'QUANTITY_EXCEEDS_INVOICE',
                `Line ${source.lineNo} has only ${fromMilli(availableQty)} to return`,
                [{ path: `${path}.quantity`, message: `must be at most ${fromMilli(availableQty)}` }],
              );
            }
          }
        }
        return { item, source };
      });

      let calculated;
      try {
        calculated = calculateAdjustment(
          lines.map(({ item, source }) => ({
            taxableValue: item.taxableValue,
            gstRate: source.gstRate.toFixed(2),
            cessRate: source.cessRate.toFixed(2),
          })),
          invoice.supplyType,
          settings.roundOffTotals,
        );
      } catch (error) {
        if (error instanceof GstInputError) {
          throw unprocessable('INVALID_AMOUNTS', error.message, [
            { path: error.path, message: error.message },
          ]);
        }
        throw error;
      }
      const net = netReceivable(invoice);
      if (type === 'credit' && rupees.cmp(calculated.totals.grandTotal, net.toFixed(2)) > 0) {
        throw unprocessable(
          'CREDIT_EXCEEDS_INVOICE',
          `The credit note total ${calculated.totals.grandTotal} exceeds the invoice value of ${net.toFixed(2)}`,
        );
      }

      const prefix = type === 'credit' ? settings.creditNotePrefix : settings.debitNotePrefix;
      const value = await this.numbering.next(
        tx,
        ctx.organizationId,
        type === 'credit' ? 'credit_note' : 'debit_note',
        fy,
      );
      const noteNumber = formatDocumentNumber(prefix, fy, value);
      if (noteNumber.length > MAX_NUMBER_LENGTH) {
        throw unprocessable(
          'NOTE_NUMBER_TOO_LONG',
          `${noteNumber} exceeds 16 characters; shorten the prefix`,
        );
      }

      const { taxTotal: _tax, ...totals } = calculated.totals;
      const note = await tx.gstNote.create({
        data: {
          organizationId: ctx.organizationId,
          noteType: type,
          noteNumber,
          financialYear: fy,
          taxInvoiceId: invoice.id,
          customerId: invoice.customerId,
          noteDate: dateOnly(noteDate),
          reason: body.reason,
          reasonText: body.reasonText ?? null,
          placeOfSupplyState: invoice.placeOfSupplyState,
          supplyType: invoice.supplyType,
          // The parties as printed on the original invoice.
          sellerSnapshot: invoice.sellerSnapshot ?? sellerSnapshot(settings),
          billToSnapshot: invoice.billToSnapshot ?? {},
          ...totals,
          amountInWords: amountInWords(calculated.totals.grandTotal),
          issuedById: ctx.userId,
        },
      });
      await tx.gstNoteItem.createMany({
        data: lines.map(({ item, source }, index) => ({
          organizationId: ctx.organizationId,
          gstNoteId: note.id,
          taxInvoiceItemId: source.id,
          lineNo: index + 1,
          description: source.description,
          hsnCode: source.hsnCode,
          unit: source.unit,
          quantity: item.quantity ?? null,
          taxableValue: calculated.lines[index].taxableValue,
          gstRate: source.gstRate,
          cessRate: source.cessRate,
          cgst: calculated.lines[index].cgst,
          sgst: calculated.lines[index].sgst,
          igst: calculated.lines[index].igst,
          cess: calculated.lines[index].cess,
          lineTotal: calculated.lines[index].lineTotal,
        })),
      });

      const grand = new Prisma.Decimal(calculated.totals.grandTotal);
      const creditTotal = type === 'credit' ? invoice.creditTotal.plus(grand) : invoice.creditTotal;
      const debitTotal = type === 'debit' ? invoice.debitTotal.plus(grand) : invoice.debitTotal;
      await tx.taxInvoice.update({
        where: { id: invoice.id },
        data: {
          creditTotal,
          debitTotal,
          paymentStatus: paymentStatusFor(
            invoice.amountPaid,
            netReceivable({ grandTotal: invoice.grandTotal, creditTotal, debitTotal }),
          ),
        },
      });
      const created = await this.find(tx, ctx, type, note.id);
      await this.audit.record(tx, ctx, {
        action: `${type}_note.issued`,
        entityType: `${type}_note`,
        entityId: note.id,
        after: created,
      });
      return created;
    });
  }

  /** Cancels a note (its number stays used) and reverses its effect on the invoice balance. */
  cancel(ctx: AuthContext, type: GstNoteType, id: string, reason: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.find(tx, ctx, type, id);
      await tx.$queryRaw`SELECT id FROM tax_invoices WHERE id = ${before.taxInvoiceId}::uuid FOR UPDATE`;
      if (before.status !== 'issued') {
        throw conflict('INVALID_STATUS', `This ${LABEL[type].toLowerCase()} is already cancelled`);
      }
      const invoice = await tx.taxInvoice.findUniqueOrThrow({ where: { id: before.taxInvoiceId } });
      const creditTotal =
        type === 'credit' ? invoice.creditTotal.minus(before.grandTotal) : invoice.creditTotal;
      const debitTotal = type === 'debit' ? invoice.debitTotal.minus(before.grandTotal) : invoice.debitTotal;
      const net = netReceivable({ grandTotal: invoice.grandTotal, creditTotal, debitTotal });
      if (invoice.amountPaid.gt(net)) {
        throw conflict(
          'NOTE_HAS_PAYMENTS',
          `Payments of ${invoice.amountPaid.toFixed(2)} exceed what the invoice would be worth; void a payment first`,
        );
      }
      await tx.gstNote.update({
        where: { id },
        data: {
          status: 'cancelled',
          cancelledAt: new Date(),
          cancelReason: reason,
          cancelledById: ctx.userId,
        },
      });
      if (invoice.status === 'issued') {
        await tx.taxInvoice.update({
          where: { id: invoice.id },
          data: { creditTotal, debitTotal, paymentStatus: paymentStatusFor(invoice.amountPaid, net) },
        });
      }
      const after = await this.find(tx, ctx, type, id);
      await this.audit.record(tx, ctx, {
        action: `${type}_note.cancelled`,
        entityType: `${type}_note`,
        entityId: id,
        before,
        after,
      });
      return after;
    });
  }

  async find(tx: Tx, ctx: AuthContext, type: GstNoteType, id: string) {
    const note = await tx.gstNote.findFirst({
      where: { id, organizationId: ctx.organizationId, noteType: type },
      include,
    });
    if (!note) {
      throw notFound(LABEL[type]);
    }
    return note;
  }

  /** Taxable value and quantity already credited or debited per invoice line (issued notes only). */
  private async adjustmentsByLine(tx: Tx, invoiceId: string) {
    const rows = await tx.gstNoteItem.findMany({
      where: { gstNote: { taxInvoiceId: invoiceId, status: 'issued' } },
      select: {
        taxInvoiceItemId: true,
        taxableValue: true,
        quantity: true,
        gstNote: { select: { noteType: true } },
      },
    });
    const byLine = new Map<string, { credit: string; debit: string; creditQty: bigint; debitQty: bigint }>();
    for (const row of rows) {
      const entry = byLine.get(row.taxInvoiceItemId) ?? {
        credit: '0.00',
        debit: '0.00',
        creditQty: 0n,
        debitQty: 0n,
      };
      const qty = row.quantity ? milli(row.quantity.toFixed(3)) : 0n;
      if (row.gstNote.noteType === 'credit') {
        entry.credit = rupees.add(entry.credit, row.taxableValue.toFixed(2));
        entry.creditQty += qty;
      } else {
        entry.debit = rupees.add(entry.debit, row.taxableValue.toFixed(2));
        entry.debitQty += qty;
      }
      byLine.set(row.taxInvoiceItemId, entry);
    }
    return byLine;
  }
}

function milli(value: string): bigint {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole + fraction.padEnd(3, '0').slice(0, 3));
}

function fromMilli(value: bigint): string {
  const text = value.toString().padStart(4, '0');
  return `${text.slice(0, -3)}.${text.slice(-3)}`.replace(/\.?0+$/, '');
}

type IdParam = z.infer<typeof idParam>;

@ApiTags('Credit and debit notes')
@Controller('credit-notes')
export class CreditNotesController {
  constructor(private readonly notes: GstNotesService) {}

  @Get()
  @RequirePermission('invoice.read')
  @ApiOperation({ summary: 'Search credit notes' })
  list(@Ctx() ctx: AuthContext, @Query({ schema: listQuery }) query: z.infer<typeof listQuery>) {
    return this.notes.list(ctx, 'credit', query);
  }

  @Post()
  @RequirePermission('invoice.issue')
  @ApiOperation({
    summary: 'Issue a credit note against a tax invoice (returns, price reductions, discounts after sale)',
    description:
      'Each line reduces the taxable value of one invoice line at its GST rate. Cannot exceed what was billed; must be dated by 30 November after the invoice financial year (section 34).',
  })
  create(@Ctx() ctx: AuthContext, @Body({ schema: creditNoteBody }) body: z.infer<typeof creditNoteBody>) {
    return this.notes.create(ctx, 'credit', body);
  }

  @Get(':id')
  @RequirePermission('invoice.read')
  @ApiOperation({ summary: 'Get a credit note' })
  get(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.notes.get(ctx, 'credit', params.id);
  }

  @Post(':id/cancel')
  @RequirePermission('invoice.cancel')
  @ApiOperation({ summary: 'Cancel a credit note (the number stays used)' })
  cancel(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: cancelBody }) body: z.infer<typeof cancelBody>,
  ) {
    return this.notes.cancel(ctx, 'credit', params.id, body.reason);
  }
}

@ApiTags('Credit and debit notes')
@Controller('debit-notes')
export class DebitNotesController {
  constructor(private readonly notes: GstNotesService) {}

  @Get()
  @RequirePermission('invoice.read')
  @ApiOperation({ summary: 'Search debit notes' })
  list(@Ctx() ctx: AuthContext, @Query({ schema: listQuery }) query: z.infer<typeof listQuery>) {
    return this.notes.list(ctx, 'debit', query);
  }

  @Post()
  @RequirePermission('invoice.issue')
  @ApiOperation({
    summary: 'Issue a debit note against a tax invoice (price increase, additional quantity)',
    description: 'Each line adds taxable value to one invoice line at its GST rate.',
  })
  create(@Ctx() ctx: AuthContext, @Body({ schema: debitNoteBody }) body: z.infer<typeof debitNoteBody>) {
    return this.notes.create(ctx, 'debit', body);
  }

  @Get(':id')
  @RequirePermission('invoice.read')
  @ApiOperation({ summary: 'Get a debit note' })
  get(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.notes.get(ctx, 'debit', params.id);
  }

  @Post(':id/cancel')
  @RequirePermission('invoice.cancel')
  @ApiOperation({ summary: 'Cancel a debit note (the number stays used)' })
  cancel(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: cancelBody }) body: z.infer<typeof cancelBody>,
  ) {
    return this.notes.cancel(ctx, 'debit', params.id, body.reason);
  }
}
