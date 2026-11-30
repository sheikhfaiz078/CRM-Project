import { Body, Controller, Get, HttpCode, Injectable, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@crm/db';
import { z } from 'zod';
import { dateOnly, localDate } from '../../common/dates';
import { conflict, notFound, unprocessable } from '../../common/errors';
import { pageArgs, pagination, sortParam, toOrderBy, toPage } from '../../common/pagination';
import type { AuthContext } from '../../common/request-context';
import { idParam, isoDate, money, optionalText, queryList } from '../../common/schemas';
import { TenantDb, type Tx } from '../../prisma/tenant-db.service';
import { Ctx, RequirePermission } from '../access/access.decorators';
import { AuditService } from '../core/audit.service';
import { Notifier } from '../core/notifier.service';
import { financialYear, formatDocumentNumber, NumberingService } from '../core/numbering';
import { netReceivable, paymentStatusFor } from './tax-invoices';

const METHODS = ['bank_transfer', 'upi', 'cheque', 'cash', 'card', 'other'] as const;

const recordBody = z
  .object({
    taxInvoiceId: z.uuid().optional(),
    proformaInvoiceId: z.uuid().optional().describe('Advance payment against an issued proforma'),
    customerId: z.uuid().optional().describe('On-account payment when no document is given'),
    amount: money.refine((value) => Number(value) > 0, 'must be greater than zero'),
    paidOn: isoDate,
    method: z.enum(METHODS),
    reference: optionalText(100).describe('UTR, cheque number or transaction id'),
    notes: optionalText(1000),
  })
  .refine((b) => [b.taxInvoiceId, b.proformaInvoiceId, b.customerId].filter(Boolean).length === 1, {
    message: 'give exactly one of taxInvoiceId, proformaInvoiceId or customerId',
    path: ['taxInvoiceId'],
  })
  .refine((b) => b.method === 'cash' || b.method === 'other' || b.reference, {
    message: 'a reference (UTR, cheque or transaction number) is required for this method',
    path: ['reference'],
  });
const voidBody = z.object({ reason: z.string().trim().min(5).max(1000) });
const listQuery = z.object({
  ...pagination,
  customerId: z.uuid().optional(),
  taxInvoiceId: z.uuid().optional(),
  proformaInvoiceId: z.uuid().optional(),
  method: queryList(z.enum(METHODS)).optional(),
  status: queryList(z.enum(['received', 'void'])).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  sort: sortParam(['paidOn', 'createdAt', 'amount'], '-paidOn'),
});

const include = {
  customer: { select: { id: true, customerNumber: true, name: true } },
  taxInvoice: {
    select: { id: true, invoiceNumber: true, grandTotal: true, amountPaid: true, paymentStatus: true },
  },
  proformaInvoice: { select: { id: true, proformaNumber: true, grandTotal: true } },
  recordedBy: { select: { id: true, name: true } },
} satisfies Prisma.PaymentInclude;

@Injectable()
export class PaymentsService {
  constructor(
    private readonly db: TenantDb,
    private readonly numbering: NumberingService,
    private readonly audit: AuditService,
    private readonly notifier: Notifier,
  ) {}

  list(ctx: AuthContext, query: z.infer<typeof listQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const where: Prisma.PaymentWhereInput = {
        organizationId: ctx.organizationId,
        customerId: query.customerId,
        taxInvoiceId: query.taxInvoiceId,
        proformaInvoiceId: query.proformaInvoiceId,
        method: query.method ? { in: query.method } : undefined,
        status: query.status ? { in: query.status } : undefined,
        paidOn: {
          gte: query.from ? dateOnly(query.from) : undefined,
          lte: query.to ? dateOnly(query.to) : undefined,
        },
      };
      const [rows, total, sum] = await Promise.all([
        tx.payment.findMany({ where, include, orderBy: toOrderBy(query.sort), ...pageArgs(query) }),
        tx.payment.count({ where }),
        tx.payment.aggregate({ where: { ...where, status: 'received' }, _sum: { amount: true } }),
      ]);
      return {
        ...toPage(rows, total, query),
        summary: { receivedTotal: (sum._sum.amount ?? new Prisma.Decimal(0)).toFixed(2) },
      };
    });
  }

  get(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, (tx) => this.find(tx, ctx, id));
  }

  /**
   * Records a payment in one transaction. The invoice (or proforma) row is locked first, so
   * concurrent payments are applied one after another and can never exceed the amount due.
   */
  record(ctx: AuthContext, body: z.infer<typeof recordBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const today = localDate(new Date(), ctx.timezone);
      if (body.paidOn > today) {
        throw unprocessable('PAYMENT_DATE_IN_FUTURE', 'The payment date cannot be in the future');
      }
      const amount = new Prisma.Decimal(body.amount);
      let customerId = body.customerId;

      if (body.taxInvoiceId) {
        await tx.$queryRaw`SELECT id FROM tax_invoices WHERE id = ${body.taxInvoiceId}::uuid FOR UPDATE`;
        const invoice = await tx.taxInvoice.findFirst({
          where: { id: body.taxInvoiceId, organizationId: ctx.organizationId },
        });
        if (!invoice) throw notFound('Tax invoice');
        if (invoice.status !== 'issued') {
          throw unprocessable(
            'INVOICE_NOT_PAYABLE',
            `Payments can only be recorded against issued invoices (this one is ${invoice.status})`,
          );
        }
        // Credit notes reduce and debit notes increase what is owed.
        const due = netReceivable(invoice).minus(invoice.amountPaid);
        if (amount.gt(due)) {
          throw unprocessable('OVERPAYMENT', `The amount exceeds the balance due of ${due.toFixed(2)}`, {
            balanceDue: due.toFixed(2),
          });
        }
        if (invoice.invoiceDate && dateOnly(body.paidOn) < invoice.invoiceDate) {
          throw unprocessable(
            'PAYMENT_BEFORE_INVOICE',
            'Record payments made before the invoice against its proforma instead',
          );
        }
        customerId = invoice.customerId;
        const amountPaid = invoice.amountPaid.plus(amount);
        await tx.taxInvoice.update({
          where: { id: invoice.id },
          data: { amountPaid, paymentStatus: paymentStatusFor(amountPaid, netReceivable(invoice)) },
        });
      } else if (body.proformaInvoiceId) {
        await tx.$queryRaw`SELECT id FROM proforma_invoices WHERE id = ${body.proformaInvoiceId}::uuid FOR UPDATE`;
        const proforma = await tx.proformaInvoice.findFirst({
          where: { id: body.proformaInvoiceId, organizationId: ctx.organizationId },
        });
        if (!proforma) throw notFound('Proforma invoice');
        if (proforma.status !== 'issued') {
          throw unprocessable(
            'PROFORMA_NOT_PAYABLE',
            `Advances can only be recorded against issued proforma invoices (this one is ${proforma.status})`,
          );
        }
        const received = await tx.payment.aggregate({
          where: { proformaInvoiceId: proforma.id, status: 'received' },
          _sum: { amount: true },
        });
        const due = proforma.grandTotal.minus(received._sum.amount ?? 0);
        if (amount.gt(due)) {
          throw unprocessable('OVERPAYMENT', `The amount exceeds the balance of ${due.toFixed(2)}`, {
            balanceDue: due.toFixed(2),
          });
        }
        customerId = proforma.customerId;
      } else {
        const customer = await tx.customer.findFirst({
          where: { id: body.customerId, organizationId: ctx.organizationId, deletedAt: null },
        });
        if (!customer) throw notFound('Customer');
      }

      const settings = await tx.companySettings.findUniqueOrThrow({
        where: { organizationId: ctx.organizationId },
      });
      const fy = financialYear(body.paidOn, settings.fyStartMonth);
      const value = await this.numbering.next(tx, ctx.organizationId, 'receipt', fy);
      const payment = await tx.payment.create({
        data: {
          organizationId: ctx.organizationId,
          receiptNumber: formatDocumentNumber(settings.receiptPrefix, fy, value),
          customerId: customerId as string,
          taxInvoiceId: body.taxInvoiceId ?? null,
          proformaInvoiceId: body.proformaInvoiceId ?? null,
          paidOn: dateOnly(body.paidOn),
          amount,
          method: body.method,
          reference: body.reference,
          notes: body.notes,
          recordedById: ctx.userId,
        },
        include,
      });
      const accounts = await this.notifier.usersWithPermission(tx, ctx.organizationId, 'payment.read');
      await this.notifier.notify(
        tx,
        ctx.organizationId,
        accounts.filter((id) => id !== ctx.userId),
        {
          type: 'payment.received',
          title: `Payment ${payment.receiptNumber} of ${amount.toFixed(2)} recorded`,
          body: payment.customer.name,
          entityType: 'payment',
          entityId: payment.id,
        },
      );
      await this.audit.record(tx, ctx, {
        action: 'payment.recorded',
        entityType: 'payment',
        entityId: payment.id,
        after: payment,
      });
      return payment;
    });
  }

  /** Voids a payment and reverses it on the invoice in the same transaction. */
  void(ctx: AuthContext, id: string, reason: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${id}::uuid FOR UPDATE`;
      const before = await this.find(tx, ctx, id);
      if (before.status !== 'received') {
        throw conflict('INVALID_STATUS', 'This payment is already void');
      }
      if (before.taxInvoiceId) {
        await tx.$queryRaw`SELECT id FROM tax_invoices WHERE id = ${before.taxInvoiceId}::uuid FOR UPDATE`;
        const invoice = await tx.taxInvoice.findUniqueOrThrow({ where: { id: before.taxInvoiceId } });
        const amountPaid = invoice.amountPaid.minus(before.amount);
        await tx.taxInvoice.update({
          where: { id: invoice.id },
          data: { amountPaid, paymentStatus: paymentStatusFor(amountPaid, netReceivable(invoice)) },
        });
      }
      const after = await tx.payment.update({
        where: { id },
        data: { status: 'void', voidedAt: new Date(), voidedById: ctx.userId, voidReason: reason },
        include,
      });
      await this.audit.record(tx, ctx, {
        action: 'payment.voided',
        entityType: 'payment',
        entityId: id,
        before,
        after,
      });
      return after;
    });
  }

  private async find(tx: Tx, ctx: AuthContext, id: string) {
    const payment = await tx.payment.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include,
    });
    if (!payment) {
      throw notFound('Payment');
    }
    return payment;
  }
}

type IdParam = z.infer<typeof idParam>;

@ApiTags('Payments')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get()
  @RequirePermission('payment.read')
  @ApiOperation({ summary: 'List payments with the received total for the filter' })
  list(@Ctx() ctx: AuthContext, @Query({ schema: listQuery }) query: z.infer<typeof listQuery>) {
    return this.payments.list(ctx, query);
  }

  @Post()
  @RequirePermission('payment.record')
  @ApiOperation({
    summary: 'Record a payment against a tax invoice, a proforma (advance) or a customer (on account)',
    description:
      'Transactional: locks the invoice, rejects overpayment and updates amount paid and payment status.',
  })
  record(@Ctx() ctx: AuthContext, @Body({ schema: recordBody }) body: z.infer<typeof recordBody>) {
    return this.payments.record(ctx, body);
  }

  @Get(':id')
  @RequirePermission('payment.read')
  @ApiOperation({ summary: 'Get a payment / receipt' })
  get(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.payments.get(ctx, params.id);
  }

  @Post(':id/void')
  @RequirePermission('payment.void')
  @HttpCode(200)
  @ApiOperation({ summary: 'Void a payment (e.g. bounced cheque); the invoice balance is restored' })
  void(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: voidBody }) body: z.infer<typeof voidBody>,
  ) {
    return this.payments.void(ctx, params.id, body.reason);
  }
}
