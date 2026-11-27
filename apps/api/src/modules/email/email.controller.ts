import { Body, Controller, Get, Injectable, Logger, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Prisma } from '@crm/db';
import { z } from 'zod';
import { toDay } from '../../common/dates';
import { notConfigured, notFound, unprocessable, upstreamFailed } from '../../common/errors';
import { pageArgs, pagination, toPage } from '../../common/pagination';
import type { AuthContext } from '../../common/request-context';
import { email, idParam, optionalText, queryList, text } from '../../common/schemas';
import { TenantDb, type Tx } from '../../prisma/tenant-db.service';
import { Ctx, RequirePermission } from '../access/access.decorators';
import { ScopeService } from '../access/scope.service';
import { AuditService } from '../core/audit.service';
import { EmailTransport } from './email-transport';

const ENTITY_TYPES = ['lead', 'customer', 'quotation', 'proforma_invoice', 'tax_invoice'] as const;

const sendBody = z.object({
  to: z.array(email).min(1).max(20),
  cc: z.array(email).max(20).default([]),
  subject: text(300),
  text: text(20_000),
  html: z.string().max(100_000).optional(),
  entityType: z.enum(ENTITY_TYPES).optional(),
  entityId: z.uuid().optional(),
});
const documentBody = z.object({
  documentType: z.enum(['quotation', 'proforma_invoice', 'tax_invoice']),
  documentId: z.uuid(),
  to: z.array(email).min(1).max(20).optional().describe("Defaults to the customer's e-mail"),
  cc: z.array(email).max(20).default([]),
  message: optionalText(5000).describe('Personal note added above the document summary'),
});
const listQuery = z.object({
  ...pagination,
  status: queryList(z.enum(['sent', 'failed', 'delivered', 'bounced', 'complained'])).optional(),
  entityType: z.enum(ENTITY_TYPES).optional(),
  entityId: z.uuid().optional(),
});

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  constructor(
    private readonly db: TenantDb,
    private readonly transport: EmailTransport,
    private readonly scopes: ScopeService,
    private readonly audit: AuditService,
  ) {}

  list(ctx: AuthContext, query: z.infer<typeof listQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const where: Prisma.EmailLogWhereInput = {
        organizationId: ctx.organizationId,
        status: query.status ? { in: query.status } : undefined,
        entityType: query.entityType,
        entityId: query.entityId,
      };
      const [rows, total] = await Promise.all([
        tx.emailLog.findMany({
          where,
          include: { sentBy: { select: { id: true, name: true } } },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          ...pageArgs(query),
        }),
        tx.emailLog.count({ where }),
      ]);
      return toPage(rows, total, query);
    });
  }

  get(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const log = await tx.emailLog.findFirst({ where: { id, organizationId: ctx.organizationId } });
      if (!log) throw notFound('E-mail');
      return log;
    });
  }

  send(ctx: AuthContext, body: z.infer<typeof sendBody>) {
    return this.deliver(ctx, { ...body, template: 'custom' });
  }

  /** E-mails a summary of a quotation, proforma or tax invoice to the customer. */
  async sendDocument(ctx: AuthContext, body: z.infer<typeof documentBody>) {
    const composed = await this.db.run(ctx.organizationId, (tx) => this.compose(tx, ctx, body));
    return this.deliver(ctx, {
      to: body.to ?? composed.defaultTo,
      cc: body.cc,
      subject: composed.subject,
      text: composed.text,
      entityType: body.documentType,
      entityId: body.documentId,
      template: body.documentType,
    });
  }

  /**
   * Checks consent, sends through the provider and logs the outcome. A message is only logged as
   * "sent" when the provider accepted it; failures are logged and reported (502).
   */
  private async deliver(
    ctx: AuthContext,
    message: {
      to: string[];
      cc: string[];
      subject: string;
      text: string;
      html?: string;
      entityType?: string;
      entityId?: string;
      template: string;
    },
  ) {
    if (!this.transport.configured) {
      throw notConfigured('E-mail (Amazon SES)');
    }
    const replyTo = await this.db.run(ctx.organizationId, async (tx) => {
      const optedOut = await tx.contactConsent.findMany({
        where: {
          organizationId: ctx.organizationId,
          channel: 'email',
          contactValue: { in: [...message.to, ...message.cc] },
        },
        orderBy: { recordedAt: 'desc' },
        distinct: ['contactValue'],
      });
      const blocked = optedOut.filter((c) => c.status === 'opted_out').map((c) => c.contactValue);
      if (blocked.length > 0) {
        throw unprocessable('CONTACT_OPTED_OUT', 'Some recipients have opted out of e-mail', {
          recipients: blocked,
        });
      }
      const settings = await tx.companySettings.findUniqueOrThrow({
        where: { organizationId: ctx.organizationId },
        select: { email: true },
      });
      return settings.email ?? undefined;
    });

    let providerMessageId: string | undefined;
    let error: string | undefined;
    try {
      providerMessageId = await this.transport.send({ ...message, replyTo });
    } catch (failure) {
      error = failure instanceof Error ? failure.message : 'Sending failed';
      this.logger.warn(`E-mail sending failed: ${error}`);
    }

    const log = await this.db.run(ctx.organizationId, async (tx) => {
      const created = await tx.emailLog.create({
        data: {
          organizationId: ctx.organizationId,
          toAddresses: message.to,
          ccAddresses: message.cc,
          subject: message.subject,
          template: message.template,
          entityType: message.entityType,
          entityId: message.entityId,
          providerMessageId,
          status: providerMessageId ? 'sent' : 'failed',
          error: error?.slice(0, 1000),
          sentById: ctx.userId,
        },
      });
      await this.audit.record(tx, ctx, {
        action: providerMessageId ? 'email.sent' : 'email.failed',
        entityType: 'email',
        entityId: created.id,
        after: created,
      });
      return created;
    });
    if (!providerMessageId) {
      throw upstreamFailed('Amazon SES', error ?? 'sending failed');
    }
    return log;
  }

  private async compose(tx: Tx, ctx: AuthContext, body: z.infer<typeof documentBody>) {
    const settings = await tx.companySettings.findUniqueOrThrow({
      where: { organizationId: ctx.organizationId },
    });
    const company = settings.tradeName ?? settings.legalName;
    const note = body.message ? `${body.message}\n\n` : '';
    const customerSelect = { name: true, email: true } as const;

    if (body.documentType === 'quotation') {
      this.scopes.require(ctx, 'quotation.read');
      const quotation = await tx.quotation.findFirst({
        where: {
          AND: [
            { id: body.documentId, organizationId: ctx.organizationId },
            await this.scopes.ownerWhere(tx, ctx, 'quotation.read', 'ownerId'),
          ],
        },
        include: { customer: { select: customerSelect } },
      });
      if (!quotation) throw notFound('Quotation');
      const number = `${quotation.quotationNumber}${quotation.revision ? ` (revision ${quotation.revision})` : ''}`;
      return {
        defaultTo: this.recipients(quotation.customer.email),
        subject: `Quotation ${number} from ${company}`,
        text: `Dear ${quotation.customer.name},\n\n${note}Please find our quotation ${number}.\nTotal: INR ${quotation.grandTotal.toFixed(2)} (incl. GST)\nValid until: ${toDay(quotation.validUntil)}\n\nRegards,\n${company}`,
      };
    }
    if (body.documentType === 'proforma_invoice') {
      this.scopes.require(ctx, 'proforma.read');
      const proforma = await tx.proformaInvoice.findFirst({
        where: {
          id: body.documentId,
          organizationId: ctx.organizationId,
          status: { in: ['issued', 'converted'] },
        },
        include: { customer: { select: customerSelect } },
      });
      if (!proforma) throw notFound('Issued proforma invoice');
      return {
        defaultTo: this.recipients(proforma.customer.email),
        subject: `Proforma invoice ${proforma.proformaNumber} from ${company}`,
        text: `Dear ${proforma.customer.name},\n\n${note}Please find proforma invoice ${proforma.proformaNumber} (this is not a tax invoice).\nAmount: INR ${proforma.grandTotal.toFixed(2)}\n\nRegards,\n${company}`,
      };
    }
    this.scopes.require(ctx, 'invoice.read');
    const invoice = await tx.taxInvoice.findFirst({
      where: { id: body.documentId, organizationId: ctx.organizationId, status: 'issued' },
      include: { customer: { select: customerSelect } },
    });
    if (!invoice) throw notFound('Issued tax invoice');
    const due = invoice.grandTotal.minus(invoice.amountPaid);
    return {
      defaultTo: this.recipients(invoice.customer.email),
      subject: `Tax invoice ${invoice.invoiceNumber} from ${company}`,
      text: `Dear ${invoice.customer.name},\n\n${note}Please find tax invoice ${invoice.invoiceNumber} dated ${toDay(invoice.invoiceDate)}.\nInvoice total: INR ${invoice.grandTotal.toFixed(2)}\nBalance due: INR ${due.toFixed(2)} by ${toDay(invoice.dueDate)}\n\nRegards,\n${company}`,
    };
  }

  private recipients(customerEmail: string | null): string[] {
    if (!customerEmail) {
      throw unprocessable('RECIPIENT_REQUIRED', 'The customer has no e-mail address; give "to" explicitly');
    }
    return [customerEmail];
  }
}

@ApiTags('E-mail')
@Controller('emails')
export class EmailController {
  constructor(private readonly emails: EmailService) {}

  @Get()
  @RequirePermission('email.read')
  @ApiOperation({ summary: 'Sent e-mail log' })
  list(@Ctx() ctx: AuthContext, @Query({ schema: listQuery }) query: z.infer<typeof listQuery>) {
    return this.emails.list(ctx, query);
  }

  @Get(':id')
  @RequirePermission('email.read')
  @ApiOperation({ summary: 'One e-mail log entry' })
  get(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: z.infer<typeof idParam>) {
    return this.emails.get(ctx, params.id);
  }

  @Post()
  @RequirePermission('email.send')
  @ApiOperation({
    summary: 'Send an e-mail through Amazon SES',
    description:
      '503 when SES is not configured; 422 when a recipient opted out; 502 when SES rejects (logged as failed).',
  })
  send(@Ctx() ctx: AuthContext, @Body({ schema: sendBody }) body: z.infer<typeof sendBody>) {
    return this.emails.send(ctx, body);
  }

  @Post('documents')
  @RequirePermission('email.send')
  @ApiOperation({ summary: 'E-mail a quotation, proforma or tax invoice summary to the customer' })
  sendDocument(@Ctx() ctx: AuthContext, @Body({ schema: documentBody }) body: z.infer<typeof documentBody>) {
    return this.emails.sendDocument(ctx, body);
  }
}
