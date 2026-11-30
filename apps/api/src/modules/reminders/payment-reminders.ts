import { Body, Controller, Get, Injectable, Param, Post, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { toDay } from '../../common/dates';
import { forbidden, notFound, unprocessable } from '../../common/errors';
import { phoneE164 } from '../../common/india';
import type { AuthContext } from '../../common/request-context';
import { email, idParam, optionalText } from '../../common/schemas';
import { TenantDb } from '../../prisma/tenant-db.service';
import { Ctx, RequirePermission } from '../access/access.decorators';
import { formatAmount } from '../billing/pdf/pdf-renderer';
import { displayDay } from '../email/email-templates';
import { EmailService } from '../email/email.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';

export const reminderBody = z.discriminatedUnion('channel', [
  z.object({
    channel: z.literal('email'),
    to: z.array(email).min(1).max(20).optional().describe("Defaults to the customer's e-mail"),
    cc: z.array(email).max(20).default([]),
    message: optionalText(2000).describe('Personal note shown above the reminder'),
  }),
  z.object({
    channel: z.literal('whatsapp'),
    phone: phoneE164.optional().describe("Defaults to the customer's WhatsApp, then mobile number"),
    message: optionalText(1000).describe('Caption sent with the invoice PDF inside the 24-hour window'),
    template: z
      .object({
        name: z.string().min(1).max(512),
        language: z.string().min(2).max(15),
        bodyParameters: z.array(z.string().max(1000)).max(20).default([]),
      })
      .optional()
      .describe(
        'Needed outside the 24-hour window: an approved template (with or without a document header)',
      ),
  }),
]);

/**
 * Payment reminders for issued tax invoices with a balance due, by e-mail (branded, invoice PDF
 * attached) or WhatsApp (invoice PDF with a caption inside the 24-hour window, otherwise an
 * approved template). Every attempt is recorded with the balance at that moment and the status of
 * the e-mail or WhatsApp message.
 */
@Injectable()
export class PaymentRemindersService {
  constructor(
    private readonly db: TenantDb,
    private readonly emails: EmailService,
    private readonly whatsapp: WhatsappService,
  ) {}

  list(ctx: AuthContext, invoiceId: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const invoice = await tx.taxInvoice.findFirst({
        where: { id: invoiceId, organizationId: ctx.organizationId },
        select: { id: true },
      });
      if (!invoice) throw notFound('Tax invoice');
      return tx.paymentReminder.findMany({
        where: { taxInvoiceId: invoiceId },
        include: {
          sentBy: { select: { id: true, name: true } },
          emailLog: {
            select: {
              id: true,
              status: true,
              statusDetail: true,
              error: true,
              toAddresses: true,
              statusAt: true,
            },
          },
          whatsappMessage: {
            select: {
              id: true,
              status: true,
              errorMessage: true,
              statusAt: true,
              deliveredAt: true,
              readAt: true,
            },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
    });
  }

  /** Suggested values for a WhatsApp reminder template: customer, invoice number, balance, due date. */
  suggestion(ctx: AuthContext, invoiceId: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const invoice = await tx.taxInvoice.findFirst({
        where: { id: invoiceId, organizationId: ctx.organizationId, status: 'issued' },
        include: { customer: { select: { name: true, companyName: true } } },
      });
      if (!invoice) throw notFound('Issued tax invoice');
      const balance = invoice.grandTotal
        .plus(invoice.debitTotal)
        .minus(invoice.creditTotal)
        .minus(invoice.amountPaid);
      const settings = await tx.companySettings.findUniqueOrThrow({
        where: { organizationId: ctx.organizationId },
        select: { legalName: true, tradeName: true },
      });
      const amount = `₹${formatAmount(balance.toFixed(2))}`;
      const due = displayDay(toDay(invoice.dueDate));
      return {
        balanceDue: balance.toFixed(2),
        parameters: [invoice.customer.name, invoice.invoiceNumber ?? '', amount, due || 'on receipt'],
        caption:
          `Dear ${invoice.customer.name}, this is a reminder that ${amount} is due on invoice ${invoice.invoiceNumber}` +
          `${due ? ` (due ${due})` : ''}. Please ignore this if you have already paid. ${settings.tradeName ?? settings.legalName}`,
      };
    });
  }

  async send(ctx: AuthContext, invoiceId: string, body: z.infer<typeof reminderBody>) {
    const invoice = await this.db.run(ctx.organizationId, (tx) =>
      tx.taxInvoice.findFirst({ where: { id: invoiceId, organizationId: ctx.organizationId } }),
    );
    if (!invoice) throw notFound('Tax invoice');
    if (invoice.status !== 'issued') {
      throw unprocessable('DOCUMENT_NOT_ISSUED', 'Reminders can only be sent for issued tax invoices');
    }
    const balance = invoice.grandTotal
      .plus(invoice.debitTotal)
      .minus(invoice.creditTotal)
      .minus(invoice.amountPaid);
    if (balance.lte(0)) {
      throw unprocessable('NOTHING_DUE', 'This invoice has no balance due');
    }

    if (body.channel === 'email') {
      if (!ctx.permissions.has('email.send')) throw forbidden('Requires the email.send permission');
      const { log } = await this.emails.sendPaymentReminder(
        ctx,
        { invoiceId, to: body.to, cc: body.cc, message: body.message ?? undefined },
        async (tx, emailLog) => {
          await tx.paymentReminder.create({
            data: {
              organizationId: ctx.organizationId,
              taxInvoiceId: invoiceId,
              channel: 'email',
              balanceDue: balance,
              emailLogId: emailLog.id,
              sentById: ctx.userId,
            },
          });
        },
      );
      return { channel: 'email', status: log.status, emailLog: log };
    }

    if (!ctx.permissions.has('whatsapp.send')) throw forbidden('Requires the whatsapp.send permission');
    const caption = body.message ?? (await this.suggestion(ctx, invoiceId)).caption;
    const message = await this.whatsapp.sendBillingDocument(
      ctx,
      {
        documentType: 'tax_invoice',
        documentId: invoiceId,
        phone: body.phone,
        caption,
        template: body.template,
        headerRule: 'any',
        purpose: 'payment_reminder',
      },
      async (tx, whatsappMessage) => {
        await tx.paymentReminder.create({
          data: {
            organizationId: ctx.organizationId,
            taxInvoiceId: invoiceId,
            channel: 'whatsapp',
            balanceDue: balance,
            whatsappMessageId: whatsappMessage.id,
            sentById: ctx.userId,
          },
        });
      },
    );
    return { channel: 'whatsapp', status: message.status, whatsappMessage: message };
  }
}

@ApiTags('GST tax invoices')
@Controller('tax-invoices/:id/reminders')
export class PaymentRemindersController {
  constructor(private readonly reminders: PaymentRemindersService) {}

  @Get()
  @RequirePermission('invoice.read')
  @ApiOperation({ summary: 'Payment reminders sent for an invoice, with their delivery status' })
  list(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: z.infer<typeof idParam>) {
    return this.reminders.list(ctx, params.id);
  }

  @Get('suggestion')
  @RequirePermission('invoice.read')
  @ApiOperation({
    summary: 'Suggested WhatsApp caption and template values (customer, number, balance, due date)',
  })
  suggestion(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: z.infer<typeof idParam>) {
    return this.reminders.suggestion(ctx, params.id);
  }

  @Post()
  @RequirePermission('invoice.read')
  @ApiOperation({
    summary: 'Send a payment reminder by e-mail or WhatsApp',
    description:
      'Needs email.send or whatsapp.send as well. 422 NOTHING_DUE when the invoice is paid. E-mail: 503 when SES ' +
      'is not configured, 502 when SES rejects. WhatsApp: same rules as other messages; 202 when queued for retry.',
  })
  async send(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: z.infer<typeof idParam>,
    @Body({ schema: reminderBody }) body: z.infer<typeof reminderBody>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.reminders.send(ctx, params.id, body);
    res.status(result.status === 'queued' ? 202 : 201);
    return result;
  }
}
