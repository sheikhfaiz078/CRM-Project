import { Inject, Injectable, Logger } from '@nestjs/common';
import type { CompanySettings, EmailLog, Prisma } from '@crm/db';
import { z } from 'zod';
import { localDate, toDay } from '../../common/dates';
import { notConfigured, notFound, unprocessable, upstreamFailed } from '../../common/errors';
import { GST_STATES } from '../../common/gst-reference';
import { pageArgs, pagination, toPage } from '../../common/pagination';
import type { AuthContext } from '../../common/request-context';
import { email, optionalText, queryList, text } from '../../common/schemas';
import { ENV, type Env } from '../../config/env';
import { TenantDb, type Tx } from '../../prisma/tenant-db.service';
import { ScopeService } from '../access/scope.service';
import { formatAmount } from '../billing/pdf/pdf-renderer';
import { BILLING_DOCUMENT_TYPES, DocumentPdfService } from '../billing/pdf/document-pdf.service';
import { QuotationsService } from '../billing/quotations';
import { AuditService } from '../core/audit.service';
import {
  displayDay,
  renderEmail,
  type EmailCompany,
  type EmailContent,
  type EmailFact,
} from './email-templates';
import { FileStore } from '../files/files';
import { EmailTransport, type OutgoingAttachment } from './email-transport';

const ENTITY_TYPES = [
  'lead',
  'customer',
  'quotation',
  'proforma_invoice',
  'tax_invoice',
  'credit_note',
  'debit_note',
] as const;
const EMAIL_STATUSES = [
  'sending',
  'sent',
  'failed',
  'delayed',
  'delivered',
  'bounced',
  'complained',
] as const;

export const sendEmailBody = z.object({
  to: z.array(email).min(1).max(20),
  cc: z.array(email).max(20).default([]),
  subject: text(300),
  text: text(20_000).describe('Sent in the branded layout (and as the plain-text version)'),
  html: z.string().max(100_000).optional().describe('Your own HTML instead of the branded layout'),
  entityType: z.enum(ENTITY_TYPES).optional(),
  entityId: z.uuid().optional(),
});
export const documentEmailBody = z.object({
  documentType: z.enum(BILLING_DOCUMENT_TYPES),
  documentId: z.uuid(),
  to: z.array(email).min(1).max(20).optional().describe("Defaults to the customer's e-mail"),
  cc: z.array(email).max(20).default([]),
  message: optionalText(5000).describe('Personal note shown above the document summary'),
});
export const emailListQuery = z.object({
  ...pagination,
  status: queryList(z.enum(EMAIL_STATUSES)).optional(),
  entityType: z.enum(ENTITY_TYPES).optional(),
  entityId: z.uuid().optional(),
});

type Recorded = (tx: Tx, log: EmailLog) => Promise<void>;

interface Branding {
  company: EmailCompany;
  logo?: OutgoingAttachment;
  replyTo?: string;
  settings: CompanySettings;
  signOff: string[];
}

interface Composed {
  status: string;
  defaultTo: string[];
  subject: string;
  content: Omit<EmailContent, 'company' | 'signOff'>;
}

const rupees = (value: Prisma.Decimal) => `₹${formatAmount(value.toFixed(2))}`;

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: TenantDb,
    private readonly transport: EmailTransport,
    private readonly scopes: ScopeService,
    private readonly audit: AuditService,
    private readonly pdfs: DocumentPdfService,
    private readonly quotations: QuotationsService,
    private readonly files: FileStore,
  ) {}

  /** Sender, identity verification and delivery-event set-up, as Amazon SES reports them. */
  async status() {
    const status = await this.transport.status(this.env);
    const path = '/api/v1/webhooks/ses';
    return {
      ...status,
      eventsWebhook: {
        path,
        url: this.env.PUBLIC_API_URL ? `${this.env.PUBLIC_API_URL.replace(/\/$/, '')}${path}` : null,
      },
    };
  }

  list(ctx: AuthContext, query: z.infer<typeof emailListQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const where: Prisma.EmailLogWhereInput = {
        organizationId: ctx.organizationId,
        status: query.status ? { in: query.status } : undefined,
        entityType: query.entityType,
        entityId: query.entityId,
      };
      const rows = await tx.emailLog.findMany({
        where,
        include: { sentBy: { select: { id: true, name: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...pageArgs(query),
      });
      const total = await tx.emailLog.count({ where });
      return toPage(rows, total, query);
    });
  }

  get(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const log = await tx.emailLog.findFirst({
        where: { id, organizationId: ctx.organizationId },
        include: {
          sentBy: { select: { id: true, name: true } },
          events: { orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }] },
        },
      });
      if (!log) throw notFound('E-mail');
      return log;
    });
  }

  async send(ctx: AuthContext, body: z.infer<typeof sendEmailBody>) {
    const branding = await this.db.run(ctx.organizationId, (tx) => this.branding(tx, ctx.organizationId));
    const [greeting, ...rest] = body.text.split(/\r?\n\r?\n/);
    const rendered = renderEmail({
      company: branding.company,
      preheader: body.text.slice(0, 120),
      title: body.subject,
      greeting: rest.length ? greeting : '',
      paragraphs: rest.length ? rest : [greeting],
      signOff: branding.signOff,
    });
    return this.deliver(ctx, branding, {
      to: body.to,
      cc: body.cc,
      subject: body.subject,
      text: body.text,
      html: body.html ?? rendered.html,
      entityType: body.entityType,
      entityId: body.entityId,
      template: 'custom',
    });
  }

  /**
   * E-mails a quotation, proforma, tax invoice or credit/debit note to the customer with its PDF
   * attached. A draft quotation is marked as sent once SES has accepted the e-mail.
   */
  async sendDocument(ctx: AuthContext, body: z.infer<typeof documentEmailBody>) {
    const { composed, branding } = await this.db.run(ctx.organizationId, async (tx) => ({
      composed: await this.compose(tx, ctx, body),
      branding: await this.branding(tx, ctx.organizationId),
    }));
    const pdf = await this.pdfs.render(ctx, body.documentType, body.documentId);
    const rendered = renderEmail({
      ...composed.content,
      note: body.message ?? undefined,
      company: branding.company,
      signOff: branding.signOff,
    });
    return this.deliver(
      ctx,
      branding,
      {
        to: body.to ?? composed.defaultTo,
        cc: body.cc,
        subject: composed.subject,
        text: rendered.text,
        html: rendered.html,
        attachments: [{ fileName: pdf.fileName, contentType: pdf.contentType, content: pdf.content }],
        entityType: body.documentType,
        entityId: body.documentId,
        template: body.documentType,
      },
      body.documentType === 'quotation' && composed.status === 'draft'
        ? async (tx, log) => {
            if (log.providerMessageId) await this.quotations.markSentAfterDelivery(tx, ctx, body.documentId);
          }
        : undefined,
    );
  }

  /** Payment reminder for an issued tax invoice with a balance due, with the invoice PDF attached. */
  async sendPaymentReminder(
    ctx: AuthContext,
    input: { invoiceId: string; to?: string[]; cc: string[]; message?: string },
    onRecorded: Recorded,
  ) {
    const { invoice, branding, today } = await this.db.run(ctx.organizationId, async (tx) => {
      const found = await tx.taxInvoice.findFirst({
        where: { id: input.invoiceId, organizationId: ctx.organizationId, status: 'issued' },
        include: { customer: { select: { name: true, companyName: true, email: true } } },
      });
      if (!found) throw notFound('Issued tax invoice');
      const org = await tx.organization.findUniqueOrThrow({
        where: { id: ctx.organizationId },
        select: { timezone: true },
      });
      return {
        invoice: found,
        branding: await this.branding(tx, ctx.organizationId),
        today: localDate(new Date(), org.timezone),
      };
    });
    const balance = invoice.grandTotal
      .plus(invoice.debitTotal)
      .minus(invoice.creditTotal)
      .minus(invoice.amountPaid);
    if (balance.lte(0)) {
      throw unprocessable('NOTHING_DUE', 'This invoice has no balance due');
    }
    const due = toDay(invoice.dueDate);
    const overdueDays = due ? Math.round((Date.parse(today) - Date.parse(due)) / 86_400_000) : 0;
    const facts: EmailFact[] = [
      { label: 'Invoice number', value: invoice.invoiceNumber ?? '' },
      { label: 'Invoice date', value: displayDay(toDay(invoice.invoiceDate)) },
      { label: 'Invoice total', value: rupees(invoice.grandTotal) },
      ...(invoice.creditTotal.gt(0)
        ? [{ label: 'Credit notes', value: `-${rupees(invoice.creditTotal)}` }]
        : []),
      ...(invoice.debitTotal.gt(0) ? [{ label: 'Debit notes', value: rupees(invoice.debitTotal) }] : []),
      ...(invoice.amountPaid.gt(0)
        ? [{ label: 'Received so far', value: `-${rupees(invoice.amountPaid)}` }]
        : []),
      { label: 'Balance due', value: rupees(balance), strong: true },
      ...(due
        ? [
            {
              label: 'Due date',
              value: `${displayDay(due)}${overdueDays > 0 ? ` (${overdueDays} day${overdueDays === 1 ? '' : 's'} overdue)` : ''}`,
            },
          ]
        : []),
    ];
    const s = branding.settings;
    const payment: EmailFact[] = [
      ...(s.bankAccountName ? [{ label: 'Account name', value: s.bankAccountName }] : []),
      ...(s.bankName
        ? [{ label: 'Bank', value: s.bankBranch ? `${s.bankName}, ${s.bankBranch}` : s.bankName }]
        : []),
      ...(s.bankAccountNumber ? [{ label: 'Account number', value: s.bankAccountNumber }] : []),
      ...(s.bankIfsc ? [{ label: 'IFSC', value: s.bankIfsc }] : []),
      ...(s.upiId ? [{ label: 'UPI', value: s.upiId }] : []),
    ];
    const rendered = renderEmail({
      company: branding.company,
      preheader: `Balance due ${rupees(balance)} on invoice ${invoice.invoiceNumber}`,
      title: overdueDays > 0 ? 'Payment overdue' : 'Payment reminder',
      greeting: `Dear ${invoice.customer.name},`,
      note: input.message,
      paragraphs: [
        overdueDays > 0
          ? `Our records show that the balance on invoice ${invoice.invoiceNumber} is overdue. We would be grateful if you could arrange the payment.`
          : `This is a friendly reminder that the balance on invoice ${invoice.invoiceNumber} is due${due ? ` on ${displayDay(due)}` : ''}.`,
        'If you have already paid, please ignore this reminder or reply with the payment reference so we can match it.',
      ],
      facts,
      payment,
      attachmentNote: 'The invoice is attached as a PDF.',
      signOff: branding.signOff,
    });
    const pdf = await this.pdfs.render(ctx, 'tax_invoice', invoice.id);
    const company = branding.company.name;
    return this.deliver(
      ctx,
      branding,
      {
        to: input.to ?? this.recipients(invoice.customer.email),
        cc: input.cc,
        subject: `${overdueDays > 0 ? 'Overdue payment' : 'Payment reminder'}: invoice ${invoice.invoiceNumber} from ${company}`,
        text: rendered.text,
        html: rendered.html,
        attachments: [{ fileName: pdf.fileName, contentType: pdf.contentType, content: pdf.content }],
        entityType: 'tax_invoice',
        entityId: invoice.id,
        template: 'payment_reminder',
      },
      onRecorded,
    ).then((log) => ({ log, balance }));
  }

  /**
   * Checks consent, logs the e-mail ("sending"), hands it to SES and records the outcome. It is only
   * "sent" when SES accepted it; failures are logged and returned as 502. Delivery, bounces and
   * complaints arrive later through the SES events webhook.
   */
  private async deliver(
    ctx: AuthContext,
    branding: Branding,
    message: {
      to: string[];
      cc: string[];
      subject: string;
      text: string;
      html?: string;
      attachments?: OutgoingAttachment[];
      entityType?: string;
      entityId?: string;
      template: string;
    },
    onRecorded?: Recorded,
  ): Promise<EmailLog> {
    if (!this.transport.configured) {
      throw notConfigured('E-mail (Amazon SES)');
    }
    const to = message.to.map((a) => a.toLowerCase());
    const cc = message.cc.map((a) => a.toLowerCase());
    const pending = await this.db.run(ctx.organizationId, async (tx) => {
      const consents = await tx.contactConsent.findMany({
        where: { organizationId: ctx.organizationId, channel: 'email', contactValue: { in: [...to, ...cc] } },
        orderBy: { recordedAt: 'desc' },
        distinct: ['contactValue'],
      });
      const blocked = consents.filter((c) => c.status === 'opted_out').map((c) => c.contactValue);
      if (blocked.length > 0) {
        throw unprocessable('CONTACT_OPTED_OUT', 'Some recipients have opted out of e-mail', {
          recipients: blocked,
        });
      }
      return tx.emailLog.create({
        data: {
          organizationId: ctx.organizationId,
          toAddresses: to,
          ccAddresses: cc,
          subject: message.subject,
          template: message.template,
          entityType: message.entityType,
          entityId: message.entityId,
          status: 'sending',
          statusAt: new Date(),
          sentById: ctx.userId,
        },
      });
    });

    let providerMessageId: string | undefined;
    let error: string | undefined;
    try {
      providerMessageId = await this.transport.send({
        to,
        cc,
        subject: message.subject,
        text: message.text,
        html: message.html,
        replyTo: branding.replyTo,
        attachments: [
          ...(branding.logo && message.html?.includes('cid:') ? [branding.logo] : []),
          ...(message.attachments ?? []),
        ],
        tags: { log_id: pending.id, template: message.template },
      });
    } catch (failure) {
      error = failure instanceof Error ? failure.message : 'Sending failed';
      this.logger.warn(`E-mail sending failed: ${error}`);
    }

    const log = await this.db.run(ctx.organizationId, async (tx) => {
      // A delivery event may already have moved the status on; only "sending" is replaced.
      await tx.emailLog.updateMany({
        where: { id: pending.id, status: 'sending' },
        data: { status: providerMessageId ? 'sent' : 'failed', statusAt: new Date() },
      });
      const updated = await tx.emailLog.update({
        where: { id: pending.id },
        data: { providerMessageId, error: error?.slice(0, 1000) },
      });
      await this.audit.record(tx, ctx, {
        action: providerMessageId ? 'email.sent' : 'email.failed',
        entityType: 'email',
        entityId: updated.id,
        after: updated,
      });
      if (onRecorded) {
        await onRecorded(tx, updated);
      }
      return updated;
    });
    if (!providerMessageId) {
      throw upstreamFailed('Amazon SES', error ?? 'sending failed');
    }
    return log;
  }

  private async branding(tx: Tx, organizationId: string): Promise<Branding> {
    const settings = await tx.companySettings.findUniqueOrThrow({ where: { organizationId } });
    const name = settings.tradeName ?? settings.legalName;
    const logoFile = settings.logoFileId
      ? await tx.storedFile.findFirst({
          where: { id: settings.logoFileId, organizationId },
          select: { contentType: true, content: true, storageKey: true },
        })
      : null;
    const logoContent = logoFile ? await this.files.contentOf(logoFile) : null;
    const cityLine = [settings.city, settings.pincode].filter(Boolean).join(' ');
    const state = settings.stateCode ? GST_STATES[settings.stateCode] : undefined;
    return {
      settings,
      company: {
        name,
        logoCid: logoFile ? 'company-logo' : undefined,
        brandColor: settings.brandColor,
        addressLines: [
          ...(settings.tradeName && settings.tradeName !== settings.legalName ? [settings.legalName] : []),
          ...[settings.addressLine1, settings.addressLine2].filter((v): v is string => Boolean(v)),
          ...(cityLine || state ? [[cityLine, state].filter(Boolean).join(', ')] : []),
        ],
        gstin: settings.gstin,
        phone: settings.phone,
        email: settings.email,
        website: settings.website,
      },
      logo: logoFile
        ? {
            fileName: logoFile.contentType === 'image/png' ? 'logo.png' : 'logo.jpg',
            contentType: logoFile.contentType,
            content: logoContent as Buffer,
            contentId: 'company-logo',
          }
        : undefined,
      replyTo: settings.email ?? undefined,
      signOff: ['Regards,', ...(settings.signatoryName ? [settings.signatoryName] : []), name],
    };
  }

  private async compose(
    tx: Tx,
    ctx: AuthContext,
    body: z.infer<typeof documentEmailBody>,
  ): Promise<Composed> {
    const settings = await tx.companySettings.findUniqueOrThrow({
      where: { organizationId: ctx.organizationId },
      select: { legalName: true, tradeName: true },
    });
    const company = settings.tradeName ?? settings.legalName;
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
        status: quotation.status,
        defaultTo: this.recipients(quotation.customer.email),
        subject: `Quotation ${number} from ${company}`,
        content: {
          preheader: `Quotation ${number}: ${rupees(quotation.grandTotal)} including GST`,
          title: `Quotation ${number}`,
          greeting: `Dear ${quotation.customer.name},`,
          paragraphs: ['Thank you for your enquiry. Please find our quotation below and attached.'],
          facts: [
            { label: 'Quotation number', value: number },
            { label: 'Date', value: displayDay(toDay(quotation.quotationDate)) },
            { label: 'Valid until', value: displayDay(toDay(quotation.validUntil)) },
            { label: 'Total (including GST)', value: rupees(quotation.grandTotal), strong: true },
          ],
          attachmentNote: 'The full quotation with item details and terms is attached as a PDF.',
        },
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
        status: proforma.status,
        defaultTo: this.recipients(proforma.customer.email),
        subject: `Proforma invoice ${proforma.proformaNumber} from ${company}`,
        content: {
          preheader: `Proforma invoice ${proforma.proformaNumber}: ${rupees(proforma.grandTotal)}`,
          title: `Proforma invoice ${proforma.proformaNumber}`,
          greeting: `Dear ${proforma.customer.name},`,
          paragraphs: ['Please find our proforma invoice for your order below and attached.'],
          facts: [
            { label: 'Proforma number', value: proforma.proformaNumber ?? '' },
            { label: 'Date', value: displayDay(toDay(proforma.proformaDate)) },
            ...(proforma.validUntil
              ? [{ label: 'Valid until', value: displayDay(toDay(proforma.validUntil)) }]
              : []),
            { label: 'Amount (including GST)', value: rupees(proforma.grandTotal), strong: true },
          ],
          notice: 'This is a proforma invoice, not a tax invoice. The tax invoice follows on supply.',
          attachmentNote: 'The proforma invoice is attached as a PDF.',
        },
      };
    }
    this.scopes.require(ctx, 'invoice.read');
    if (body.documentType === 'credit_note' || body.documentType === 'debit_note') {
      const type = body.documentType === 'credit_note' ? 'credit' : 'debit';
      const gstNote = await tx.gstNote.findFirst({
        where: { id: body.documentId, organizationId: ctx.organizationId, noteType: type, status: 'issued' },
        include: { customer: { select: customerSelect }, taxInvoice: { select: { invoiceNumber: true } } },
      });
      if (!gstNote) throw notFound(`Issued ${type} note`);
      const label = type === 'credit' ? 'Credit note' : 'Debit note';
      return {
        status: gstNote.status,
        defaultTo: this.recipients(gstNote.customer.email),
        subject: `${label} ${gstNote.noteNumber} from ${company}`,
        content: {
          preheader: `${label} ${gstNote.noteNumber} against invoice ${gstNote.taxInvoice.invoiceNumber}`,
          title: `${label} ${gstNote.noteNumber}`,
          greeting: `Dear ${gstNote.customer.name},`,
          paragraphs: [
            `Please find ${label.toLowerCase()} ${gstNote.noteNumber} against tax invoice ${gstNote.taxInvoice.invoiceNumber}.`,
          ],
          facts: [
            { label: `${label} number`, value: gstNote.noteNumber },
            { label: 'Date', value: displayDay(toDay(gstNote.noteDate)) },
            { label: 'Against invoice', value: gstNote.taxInvoice.invoiceNumber ?? '' },
            { label: 'Amount (including GST)', value: rupees(gstNote.grandTotal), strong: true },
          ],
          attachmentNote: `The ${label.toLowerCase()} is attached as a PDF.`,
        },
      };
    }
    const invoice = await tx.taxInvoice.findFirst({
      where: { id: body.documentId, organizationId: ctx.organizationId, status: 'issued' },
      include: { customer: { select: customerSelect } },
    });
    if (!invoice) throw notFound('Issued tax invoice');
    const due = invoice.grandTotal
      .plus(invoice.debitTotal)
      .minus(invoice.creditTotal)
      .minus(invoice.amountPaid);
    return {
      status: invoice.status,
      defaultTo: this.recipients(invoice.customer.email),
      subject: `Tax invoice ${invoice.invoiceNumber} from ${company}`,
      content: {
        preheader: `Tax invoice ${invoice.invoiceNumber}: balance due ${rupees(due)}`,
        title: `Tax invoice ${invoice.invoiceNumber}`,
        greeting: `Dear ${invoice.customer.name},`,
        paragraphs: ['Thank you for your business. Please find our tax invoice below and attached.'],
        facts: [
          { label: 'Invoice number', value: invoice.invoiceNumber ?? '' },
          { label: 'Invoice date', value: displayDay(toDay(invoice.invoiceDate)) },
          { label: 'Invoice total', value: rupees(invoice.grandTotal) },
          ...(invoice.amountPaid.gt(0)
            ? [{ label: 'Received so far', value: `-${rupees(invoice.amountPaid)}` }]
            : []),
          { label: 'Balance due', value: rupees(due), strong: true },
          ...(invoice.dueDate ? [{ label: 'Due date', value: displayDay(toDay(invoice.dueDate)) }] : []),
        ],
        attachmentNote: 'The tax invoice is attached as a PDF.',
      },
    };
  }

  private recipients(customerEmail: string | null): string[] {
    if (!customerEmail) {
      throw unprocessable('RECIPIENT_REQUIRED', 'The customer has no e-mail address; give "to" explicitly');
    }
    return [customerEmail];
  }
}
