import { Inject, Injectable } from '@nestjs/common';
import {
  Prisma,
  type WhatsappAccount,
  type WhatsappConversation,
  type WhatsappMessage,
  type WhatsappTemplate,
} from '@crm/db';
import { z } from 'zod';
import {
  conflict,
  forbidden,
  notConfigured,
  notFound,
  unprocessable,
  upstreamFailed,
} from '../../common/errors';
import { phoneE164 } from '../../common/india';
import { pageArgs, pagination, toPage } from '../../common/pagination';
import type { AuthContext } from '../../common/request-context';
import { optionalText, queryBoolean, queryList, text } from '../../common/schemas';
import { SecretBox, sha256Hex } from '../../common/secret-box';
import { ENV, type Env } from '../../config/env';
import { SystemDb, TenantDb, type Tx } from '../../prisma/tenant-db.service';
import { ScopeService } from '../access/scope.service';
import {
  BILLING_DOCUMENT_TYPES,
  DocumentPdfService,
  type BillingDocumentType,
  type RenderedPdf,
} from '../billing/pdf/document-pdf.service';
import { QuotationsService } from '../billing/quotations';
import { AuditService, type SystemActor } from '../core/audit.service';
import { Notifier } from '../core/notifier.service';
import { LeadsService } from '../leads/leads.service';
import { GraphApiError, WhatsappGraphClient } from './graph-client';
import {
  NETWORK_UNCERTAIN,
  nextRetryAt,
  renderTemplateBody,
  serviceWindowEndsAt,
  serviceWindowOpen,
  templateMessage,
  templateParameterProblem,
  templateShape,
  type TemplateShape,
} from './whatsapp-policy';

// ── Request bodies ──────────────────────────────────────────────────────────────────────────

export const accountBody = z.object({
  wabaId: z.string().regex(/^\d{5,40}$/, 'must be the numeric WhatsApp Business Account id'),
  phoneNumberId: z.string().regex(/^\d{5,40}$/, 'must be the numeric phone number id'),
  displayPhone: z.string().max(20).optional(),
  accessToken: z
    .string()
    .min(20)
    .max(1000)
    .describe('Permanent system-user token; stored encrypted, never returned'),
  appSecret: z.string().min(16).max(200).describe('Meta app secret for webhook signatures; stored encrypted'),
  webhookVerifyToken: z
    .string()
    .min(16)
    .max(200)
    .describe('Your chosen verify token; only its hash is stored'),
});
const templateInput = z.object({
  name: z.string().min(1).max(512),
  language: z.string().min(2).max(15),
  bodyParameters: z
    .array(z.string().max(1000))
    .max(20)
    .default([])
    .describe('Values for the body placeholders, in order ({{1}}, {{2}} ... or the named ones)'),
});
const messageFields = {
  type: z.enum(['text', 'template']),
  text: text(4096).optional(),
  template: templateInput.optional(),
};
const hasContent = (b: { type: string; text?: string; template?: unknown }) =>
  b.type === 'text' ? Boolean(b.text) : Boolean(b.template);
const contentMessage = {
  message: 'text messages need "text"; template messages need "template"',
  path: ['type'],
};
export const sendBody = z
  .object({
    to: z
      .object({ leadId: z.uuid().optional(), customerId: z.uuid().optional(), phone: phoneE164.optional() })
      .refine(
        (to) => [to.leadId, to.customerId, to.phone].filter(Boolean).length === 1,
        'give exactly one of leadId, customerId or phone',
      ),
    ...messageFields,
  })
  .refine(hasContent, contentMessage);
export const replyBody = z.object(messageFields).refine(hasContent, contentMessage);
export const sendDocumentBody = z.object({
  documentType: z.enum(BILLING_DOCUMENT_TYPES),
  documentId: z.uuid(),
  phone: phoneE164.optional().describe("Defaults to the customer's WhatsApp, then mobile number"),
  caption: optionalText(1000),
  template: templateInput
    .optional()
    .describe('Needed outside the 24-hour window: an approved template whose header is a DOCUMENT'),
});
export const conversationsQuery = z.object({
  ...pagination,
  q: z.string().trim().max(50).optional(),
  leadId: z.uuid().optional(),
  customerId: z.uuid().optional(),
  assigned: z.enum(['me', 'unassigned']).optional(),
  unread: queryBoolean.optional(),
});
export const updateConversationBody = z
  .object({
    assignedToId: z.uuid().nullable().optional(),
    leadId: z.uuid().nullable().optional(),
    customerId: z.uuid().nullable().optional(),
  })
  .refine(
    (b) => b.assignedToId !== undefined || b.leadId !== undefined || b.customerId !== undefined,
    'give assignedToId, leadId or customerId',
  );
const MESSAGE_STATUSES = ['received', 'pending', 'queued', 'sent', 'delivered', 'read', 'failed'] as const;
export const messageLogQuery = z.object({
  ...pagination,
  status: queryList(z.enum(MESSAGE_STATUSES)).optional(),
  direction: z.enum(['inbound', 'outbound']).optional(),
  conversationId: z.uuid().optional(),
});

// ── Stored shapes ───────────────────────────────────────────────────────────────────────────

type TemplateInput = z.infer<typeof templateInput>;
type HeaderRule = 'none' | 'document' | 'any';

/** What `whatsapp_messages.content` holds for outbound messages; enough to rebuild the message. */
export interface OutboundContent {
  text?: string;
  template?: TemplateInput;
  documentType?: BillingDocumentType;
  documentId?: string;
  number?: string | null;
  fileName?: string;
  caption?: string | null;
  /** e.g. "payment_reminder". */
  purpose?: string;
}

interface Recipient {
  phone: string;
  name: string | null;
  leadId: string | null;
  customerId: string | null;
  assignTo: string | null;
}

/** A message ready to hand to Meta. Documents are uploaded first; their payload needs the media id. */
interface Outgoing {
  conversation: WhatsappConversation;
  type: 'text' | 'template' | 'document';
  content: OutboundContent;
  pdf?: RenderedPdf;
  payload: (mediaId?: string) => Record<string, unknown>;
}

export interface BillingDocumentMessage {
  documentType: BillingDocumentType;
  documentId: string;
  phone?: string;
  caption?: string | null;
  template?: TemplateInput;
  headerRule: Exclude<HeaderRule, 'none'>;
  purpose?: string;
}

type Recorded = (tx: Tx, message: WhatsappMessage) => Promise<void>;

const conversationInclude = {
  lead: { select: { id: true, leadNumber: true, contactName: true, assignedToId: true } },
  customer: { select: { id: true, name: true, companyName: true } },
  assignedTo: { select: { id: true, name: true } },
} as const;

function publicAccount(account: WhatsappAccount | null, publicApiUrl?: string) {
  if (!account) {
    return null;
  }
  const webhookPath = `/api/v1/webhooks/whatsapp/${account.id}`;
  return {
    id: account.id,
    wabaId: account.wabaId,
    phoneNumberId: account.phoneNumberId,
    displayPhone: account.displayPhone,
    connectionStatus: account.connectionStatus,
    lastError: account.lastError,
    metaVerifiedStatus: account.metaVerifiedStatus,
    lastCheckedAt: account.lastCheckedAt,
    hasAccessToken: Boolean(account.accessTokenEncrypted),
    hasAppSecret: Boolean(account.appSecretEncrypted),
    webhookPath,
    webhookUrl: publicApiUrl ? `${publicApiUrl.replace(/\/$/, '')}${webhookPath}` : null,
  };
}

function presentTemplate(template: WhatsappTemplate) {
  const shape = templateShape(template.components);
  return {
    ...template,
    bodyText: shape.bodyText,
    parameters: shape.bodyPlaceholders,
    header: shape.header,
    sendable: template.status === 'approved' && !shape.unsupported,
    unsupportedReason: shape.unsupported,
  };
}

function presentConversation<T extends WhatsappConversation>(conversation: T) {
  return {
    ...conversation,
    serviceWindowOpen: serviceWindowOpen(conversation.lastInboundAt),
    serviceWindowEndsAt: serviceWindowEndsAt(conversation.lastInboundAt),
  };
}

const DOCUMENT_LABELS: Record<BillingDocumentType, string> = {
  quotation: 'Quotation',
  proforma_invoice: 'Proforma invoice',
  tax_invoice: 'Tax invoice',
  credit_note: 'Credit note',
  debit_note: 'Debit note',
};

/** One line for the lead's history. */
function summary(content: OutboundContent): string {
  if (content.purpose === 'payment_reminder') {
    return `Payment reminder for ${content.number ?? 'an invoice'} sent on WhatsApp`;
  }
  if (content.documentType) {
    return `${DOCUMENT_LABELS[content.documentType]} ${content.number ?? ''} sent on WhatsApp`.replace(
      '  ',
      ' ',
    );
  }
  if (content.template) {
    return `WhatsApp template "${content.template.name}" sent`;
  }
  return `WhatsApp sent: ${content.text ?? ''}`.slice(0, 500);
}

/**
 * WhatsApp Business Cloud API: account, templates, inbox, sending and retries. Webhooks are in
 * WhatsappWebhookService; the automatic retry schedule in WhatsappRetryService.
 *
 * Access follows conversation assignment: `whatsapp.read` / `whatsapp.send` with scope `own` cover
 * conversations assigned to the user (or about their leads) and customers they work with; `team`
 * adds their team and unassigned conversations; `org` everything.
 */
@Injectable()
export class WhatsappService {
  private readonly box?: SecretBox;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: TenantDb,
    private readonly system: SystemDb,
    private readonly graph: WhatsappGraphClient,
    private readonly audit: AuditService,
    private readonly notifier: Notifier,
    private readonly leads: LeadsService,
    private readonly scopes: ScopeService,
    private readonly pdfs: DocumentPdfService,
    private readonly quotations: QuotationsService,
  ) {
    this.box = env.DATA_ENCRYPTION_KEY ? new SecretBox(env.DATA_ENCRYPTION_KEY) : undefined;
  }

  // ── Account ───────────────────────────────────────────────────────────────

  getAccount(ctx: AuthContext) {
    return this.db.run(ctx.organizationId, async (tx) =>
      publicAccount(
        await tx.whatsappAccount.findUnique({ where: { organizationId: ctx.organizationId } }),
        this.env.PUBLIC_API_URL,
      ),
    );
  }

  async saveAccount(ctx: AuthContext, body: z.infer<typeof accountBody>) {
    const box = this.requireBox();
    // phone_number_id is unique across the platform; another organisation's row is invisible here.
    const taken = await this.system.client.whatsappAccount.findUnique({
      where: { phoneNumberId: body.phoneNumberId },
      select: { organizationId: true },
    });
    if (taken && taken.organizationId !== ctx.organizationId) {
      throw conflict('PHONE_NUMBER_IN_USE', 'This WhatsApp number is connected to another organisation');
    }
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await tx.whatsappAccount.findUnique({ where: { organizationId: ctx.organizationId } });
      const data = {
        wabaId: body.wabaId,
        phoneNumberId: body.phoneNumberId,
        displayPhone: body.displayPhone,
        accessTokenEncrypted: box.seal(body.accessToken),
        appSecretEncrypted: box.seal(body.appSecret),
        webhookVerifyTokenHash: sha256Hex(body.webhookVerifyToken),
        connectionStatus: 'not_verified' as const,
        lastError: null,
        metaVerifiedStatus: null,
      };
      const account = await tx.whatsappAccount.upsert({
        where: { organizationId: ctx.organizationId },
        create: { organizationId: ctx.organizationId, ...data },
        update: data,
      });
      await this.audit.record(tx, ctx, {
        action: 'whatsapp.account_saved',
        entityType: 'whatsapp_account',
        entityId: account.id,
        before: publicAccount(before),
        after: publicAccount(account),
      });
      return publicAccount(account, this.env.PUBLIC_API_URL);
    });
  }

  /** Calls Meta to confirm the token and phone number work; records what Meta reports. */
  async verifyAccount(ctx: AuthContext) {
    const account = await this.loadAccount(ctx);
    let update: Prisma.WhatsappAccountUpdateInput;
    try {
      const phone = await this.graph.getPhoneNumber(account.phoneNumberId, this.token(account));
      update = {
        connectionStatus: 'connected',
        lastError: null,
        displayPhone: phone.display_phone_number ?? account.displayPhone,
        metaVerifiedStatus: phone.code_verification_status ?? null,
        lastCheckedAt: new Date(),
      };
    } catch (error) {
      const message = error instanceof GraphApiError ? error.message : 'Verification failed';
      update = { connectionStatus: 'error', lastError: message.slice(0, 500), lastCheckedAt: new Date() };
    }
    return this.db.run(ctx.organizationId, async (tx) => {
      const after = await tx.whatsappAccount.update({ where: { id: account.id }, data: update });
      await this.audit.record(tx, ctx, {
        action: 'whatsapp.account_verified',
        entityType: 'whatsapp_account',
        entityId: account.id,
        after: publicAccount(after),
      });
      return publicAccount(after, this.env.PUBLIC_API_URL);
    });
  }

  removeAccount(ctx: AuthContext) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const account = await tx.whatsappAccount.findUnique({ where: { organizationId: ctx.organizationId } });
      if (!account) throw notFound('WhatsApp account');
      await tx.whatsappAccount.delete({ where: { id: account.id } });
      await this.audit.record(tx, ctx, {
        action: 'whatsapp.account_removed',
        entityType: 'whatsapp_account',
        entityId: account.id,
        before: publicAccount(account),
      });
    });
  }

  // ── Templates ─────────────────────────────────────────────────────────────

  async syncTemplates(ctx: AuthContext) {
    const account = await this.loadAccount(ctx);
    let templates;
    try {
      templates = await this.graph.listTemplates(account.wabaId, this.token(account));
    } catch (error) {
      throw upstreamFailed(
        'WhatsApp Cloud API',
        error instanceof Error ? error.message : 'template sync failed',
      );
    }
    return this.db.run(ctx.organizationId, async (tx) => {
      const now = new Date();
      for (const t of templates) {
        const status =
          (['approved', 'pending', 'rejected', 'paused', 'disabled'] as const).find(
            (s) => s === t.status.toLowerCase(),
          ) ?? 'pending';
        const fields = {
          metaTemplateId: t.id,
          category: t.category.toLowerCase(),
          status,
          components: t.components as Prisma.InputJsonValue,
          syncedAt: now,
        };
        await tx.whatsappTemplate.upsert({
          where: {
            whatsappAccountId_name_language: {
              whatsappAccountId: account.id,
              name: t.name,
              language: t.language,
            },
          },
          create: {
            organizationId: ctx.organizationId,
            whatsappAccountId: account.id,
            name: t.name,
            language: t.language,
            ...fields,
          },
          update: fields,
        });
      }
      await tx.whatsappTemplate.deleteMany({
        where: { whatsappAccountId: account.id, syncedAt: { lt: now } },
      });
      const rows = await tx.whatsappTemplate.findMany({
        where: { whatsappAccountId: account.id },
        orderBy: [{ name: 'asc' }, { language: 'asc' }],
      });
      return rows.map(presentTemplate);
    });
  }

  listTemplates(ctx: AuthContext) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const rows = await tx.whatsappTemplate.findMany({
        where: { organizationId: ctx.organizationId },
        orderBy: [{ name: 'asc' }, { language: 'asc' }],
      });
      return rows.map(presentTemplate);
    });
  }

  // ── Inbox ─────────────────────────────────────────────────────────────────

  listConversations(ctx: AuthContext, query: z.infer<typeof conversationsQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const filters: Prisma.WhatsappConversationWhereInput[] = [
        { organizationId: ctx.organizationId },
        await this.conversationScope(tx, ctx, 'whatsapp.read'),
      ];
      if (query.leadId) filters.push({ leadId: query.leadId });
      if (query.customerId) filters.push({ customerId: query.customerId });
      if (query.assigned === 'me') filters.push({ assignedToId: ctx.userId });
      if (query.assigned === 'unassigned') filters.push({ assignedToId: null });
      if (query.unread) filters.push({ unreadCount: { gt: 0 } });
      if (query.q) {
        const digits = query.q.replace(/\D/g, '');
        filters.push({
          OR: [
            ...(digits ? [{ contactWaId: { contains: digits } }] : []),
            { contactName: { contains: query.q, mode: 'insensitive' } },
            { customer: { companyName: { contains: query.q, mode: 'insensitive' } } },
            { lead: { leadNumber: { contains: query.q.toUpperCase() } } },
          ],
        });
      }
      const where = { AND: filters };
      const rows = await tx.whatsappConversation.findMany({
        where,
        include: { ...conversationInclude, messages: { orderBy: { createdAt: 'desc' }, take: 1 } },
        orderBy: [{ lastMessageAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
        ...pageArgs(query),
      });
      const total = await tx.whatsappConversation.count({ where });
      return toPage(
        rows.map(({ messages, ...conversation }) => ({
          ...presentConversation(conversation),
          lastMessage: messages[0] ?? null,
        })),
        total,
        query,
      );
    });
  }

  /** Counts for the inbox tabs and the navigation badge. */
  inboxSummary(ctx: AuthContext) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const scope = {
        AND: [{ organizationId: ctx.organizationId }, await this.conversationScope(tx, ctx, 'whatsapp.read')],
      };
      const unread = await tx.whatsappConversation.count({ where: { ...scope, unreadCount: { gt: 0 } } });
      const mine = await tx.whatsappConversation.count({ where: { ...scope, assignedToId: ctx.userId } });
      const unassigned = await tx.whatsappConversation.count({ where: { ...scope, assignedToId: null } });
      const queued = await tx.whatsappMessage.count({
        where: { organizationId: ctx.organizationId, status: 'queued', conversation: scope },
      });
      return { unreadConversations: unread, assignedToMe: mine, unassigned, queuedMessages: queued };
    });
  }

  conversation(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const conversation = await this.findConversation(tx, ctx, id, 'whatsapp.read');
      const consent = await this.latestConsent(tx, ctx.organizationId, `+${conversation.contactWaId}`);
      const canSend =
        this.scopes.has(ctx, 'whatsapp.send') &&
        (await tx.whatsappConversation.count({
          where: { AND: [{ id }, await this.conversationScope(tx, ctx, 'whatsapp.send')] },
        })) > 0;
      const canAssign =
        this.scopes.has(ctx, 'whatsapp.assign') &&
        (await tx.whatsappConversation.count({
          where: { AND: [{ id }, await this.conversationScope(tx, ctx, 'whatsapp.assign')] },
        })) > 0;
      return {
        ...presentConversation(conversation),
        consent: consent
          ? {
              status: consent.status,
              source: consent.source,
              note: consent.note,
              recordedAt: consent.recordedAt,
            }
          : null,
        canSend,
        canAssign,
      };
    });
  }

  /** The latest 300 messages of a conversation, oldest first. */
  messages(ctx: AuthContext, conversationId: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      await this.findConversation(tx, ctx, conversationId, 'whatsapp.read');
      const rows = await tx.whatsappMessage.findMany({
        where: { conversationId },
        include: { sentBy: { select: { id: true, name: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 300,
      });
      return rows.reverse().map(({ payload: _payload, ...message }) => message);
    });
  }

  markRead(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      await this.findConversation(tx, ctx, id, 'whatsapp.read');
      await tx.whatsappConversation.update({ where: { id }, data: { unreadCount: 0 } });
      return { unreadCount: 0 };
    });
  }

  /** Assigns a conversation and links it to a lead or customer. */
  updateConversation(ctx: AuthContext, id: string, body: z.infer<typeof updateConversationBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.findConversation(tx, ctx, id, 'whatsapp.assign');
      const data: Prisma.WhatsappConversationUncheckedUpdateInput = {};
      if (body.assignedToId !== undefined) {
        if (body.assignedToId) {
          const ids = await this.scopes.userIds(tx, ctx, 'whatsapp.assign');
          if (ids !== null && !ids.includes(body.assignedToId)) {
            throw forbidden('You can only assign conversations to members of your team');
          }
          const member = await tx.membership.findFirst({
            where: { organizationId: ctx.organizationId, userId: body.assignedToId, status: 'active' },
          });
          if (!member) {
            throw unprocessable('INVALID_ASSIGNEE', 'The user is not an active member of this organisation');
          }
        }
        data.assignedToId = body.assignedToId;
      }
      if (body.leadId) {
        const lead = await tx.lead.findFirst({
          where: { id: body.leadId, organizationId: ctx.organizationId, deletedAt: null },
        });
        if (!lead) throw notFound('Lead');
      }
      if (body.leadId !== undefined) data.leadId = body.leadId;
      if (body.customerId) {
        const customer = await tx.customer.findFirst({
          where: { id: body.customerId, organizationId: ctx.organizationId, deletedAt: null },
        });
        if (!customer) throw notFound('Customer');
      }
      if (body.customerId !== undefined) data.customerId = body.customerId;

      const after = await tx.whatsappConversation.update({
        where: { id },
        data,
        include: conversationInclude,
      });
      await this.audit.record(tx, ctx, {
        action: 'whatsapp.conversation_updated',
        entityType: 'whatsapp_conversation',
        entityId: id,
        before: { assignedToId: before.assignedToId, leadId: before.leadId, customerId: before.customerId },
        after: { assignedToId: after.assignedToId, leadId: after.leadId, customerId: after.customerId },
      });
      if (
        after.assignedToId &&
        after.assignedToId !== before.assignedToId &&
        after.assignedToId !== ctx.userId
      ) {
        await this.notifier.notify(tx, ctx.organizationId, [after.assignedToId], {
          type: 'whatsapp.conversation_assigned',
          title: `WhatsApp conversation with ${after.contactName ?? `+${after.contactWaId}`} assigned to you`,
          entityType: 'whatsapp_conversation',
          entityId: id,
        });
      }
      return presentConversation(after);
    });
  }

  /** Message log across conversations the caller may see (delivery status, failures, retries). */
  messageLog(ctx: AuthContext, query: z.infer<typeof messageLogQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const where: Prisma.WhatsappMessageWhereInput = {
        organizationId: ctx.organizationId,
        status: query.status ? { in: query.status } : undefined,
        direction: query.direction,
        conversationId: query.conversationId,
        conversation: await this.conversationScope(tx, ctx, 'whatsapp.read'),
      };
      const rows = await tx.whatsappMessage.findMany({
        where,
        include: {
          sentBy: { select: { id: true, name: true } },
          conversation: {
            select: {
              id: true,
              contactWaId: true,
              contactName: true,
              lead: { select: { id: true, leadNumber: true } },
              customer: { select: { id: true, name: true, companyName: true } },
            },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...pageArgs(query),
      });
      const total = await tx.whatsappMessage.count({ where });
      return toPage(
        rows.map(({ payload: _payload, ...message }) => message),
        total,
        query,
      );
    });
  }

  /** Downloads a photo, document or voice note a customer sent (through the API; the token stays here). */
  async media(ctx: AuthContext, messageId: string) {
    const account = await this.loadAccount(ctx);
    const message = await this.db.run(ctx.organizationId, async (tx) =>
      tx.whatsappMessage.findFirst({
        where: {
          id: messageId,
          organizationId: ctx.organizationId,
          conversation: await this.conversationScope(tx, ctx, 'whatsapp.read'),
        },
      }),
    );
    if (!message) throw notFound('Message');
    const media = (message.content as { media?: { id?: string; mimeType?: string; fileName?: string } })
      .media;
    if (!media?.id) throw notFound('Attachment');
    try {
      const token = this.token(account);
      const info = await this.graph.getMedia(media.id, token);
      const file = await this.graph.downloadMedia(info.url, token);
      const contentType = (media.mimeType ?? file.contentType).split(';')[0].trim();
      const extension = contentType.split('/')[1]?.replace(/[^a-z0-9]/g, '') || 'bin';
      return {
        fileName: media.fileName ?? `whatsapp-${message.id}.${extension}`,
        contentType,
        content: file.content,
      };
    } catch (error) {
      throw upstreamFailed('WhatsApp Cloud API', error instanceof Error ? error.message : 'download failed');
    }
  }

  // ── Sending ───────────────────────────────────────────────────────────────

  /** Starts or continues a conversation with a lead, customer or number. */
  async send(ctx: AuthContext, body: z.infer<typeof sendBody>) {
    const account = await this.loadAccount(ctx);
    const out = await this.db.run(ctx.organizationId, async (tx) => {
      const recipient = await this.resolveRecipient(tx, ctx, account.id, body.to);
      const conversation = await this.openConversation(tx, ctx, account, recipient);
      return this.prepareMessage(tx, ctx, account, conversation, body);
    });
    return this.deliver(ctx, account, out);
  }

  /** Replies in an existing conversation (the inbox composer). */
  async reply(ctx: AuthContext, conversationId: string, body: z.infer<typeof replyBody>) {
    const account = await this.loadAccount(ctx);
    const out = await this.db.run(ctx.organizationId, async (tx) => {
      const conversation = await this.findConversation(tx, ctx, conversationId, 'whatsapp.send');
      this.assertSameAccount(conversation, account);
      return this.prepareMessage(tx, ctx, account, conversation, body);
    });
    return this.deliver(ctx, account, out);
  }

  /** Sends a quotation, proforma, tax invoice or credit/debit note PDF. */
  sendDocument(ctx: AuthContext, body: z.infer<typeof sendDocumentBody>) {
    return this.sendBillingDocument(ctx, { ...body, headerRule: 'document' });
  }

  /**
   * Sends a billing document PDF to the document's customer. Inside the 24-hour window it goes as a
   * document message (with a caption); outside it, an approved template is required. With
   * `headerRule: "document"` the template must have a DOCUMENT header (the PDF goes in it); with
   * `"any"` (payment reminders) a template without a header sends only its text.
   */
  async sendBillingDocument(ctx: AuthContext, input: BillingDocumentMessage, onRecorded?: Recorded) {
    // Rendering first also checks that the caller may see the document.
    const pdf = await this.pdfs.render(ctx, input.documentType, input.documentId);
    const account = await this.loadAccount(ctx);
    const out = await this.db.run(ctx.organizationId, async (tx) => {
      const doc = await this.documentParties(tx, ctx, input.documentType, input.documentId);
      const recipient = await this.documentRecipient(tx, ctx, doc, input.phone);
      const conversation = await this.openConversation(tx, ctx, account, recipient);
      return this.prepareDocument(tx, ctx, account, conversation, {
        content: {
          documentType: input.documentType,
          documentId: input.documentId,
          number: doc.number,
          fileName: pdf.fileName,
          caption: input.caption ?? null,
          template: input.template,
          purpose: input.purpose,
        },
        pdf,
        headerRule: input.headerRule,
      });
    });
    return this.deliver(ctx, account, out, onRecorded);
  }

  /** Sends a failed message again, after checking consent, the window and the template again. */
  async retry(ctx: AuthContext, messageId: string) {
    const account = await this.loadAccount(ctx);
    const failed = await this.db.run(ctx.organizationId, async (tx) => {
      const message = await tx.whatsappMessage.findFirst({
        where: {
          id: messageId,
          organizationId: ctx.organizationId,
          direction: 'outbound',
          conversation: await this.conversationScope(tx, ctx, 'whatsapp.send'),
        },
        include: { conversation: true },
      });
      if (!message) throw notFound('Message');
      if (message.status !== 'failed') {
        throw unprocessable('NOT_FAILED', 'Only failed messages can be sent again');
      }
      this.assertSameAccount(message.conversation, account);
      return message;
    });
    const content = failed.content as OutboundContent;
    const pdf =
      content.documentType && content.documentId
        ? await this.pdfs.render(ctx, content.documentType, content.documentId)
        : undefined;
    const out = await this.db.run(ctx.organizationId, async (tx) => {
      const conversation = await tx.whatsappConversation.findUniqueOrThrow({
        where: { id: failed.conversationId },
      });
      if (pdf) {
        return this.prepareDocument(tx, ctx, account, conversation, {
          content: { ...content, fileName: pdf.fileName },
          pdf,
          headerRule: content.purpose === 'payment_reminder' ? 'any' : 'document',
        });
      }
      return this.prepareMessage(
        tx,
        ctx,
        account,
        conversation,
        content.template
          ? { type: 'template', template: content.template }
          : { type: 'text', text: content.text },
      );
    });
    return this.deliver(ctx, account, out, undefined, failed.id);
  }

  /**
   * Retry job: sends a queued message again with the request stored at the first attempt. Consent
   * and the 24-hour window are checked again, because they may have changed in the meantime.
   */
  async retryQueued(organizationId: string, messageId: string): Promise<void> {
    const actor: SystemActor = { organizationId };
    const message = await this.db.run(organizationId, (tx) =>
      tx.whatsappMessage.findUnique({
        where: { id: messageId },
        include: { conversation: { include: { whatsappAccount: true } } },
      }),
    );
    if (!message || message.status !== 'pending' || !message.payload) {
      return;
    }
    const account = message.conversation.whatsappAccount;
    const content = message.content as OutboundContent;
    const blocked = await this.db.run(organizationId, async (tx) => {
      const consent = await this.latestConsent(tx, organizationId, `+${message.conversation.contactWaId}`);
      const open = serviceWindowOpen(message.conversation.lastInboundAt);
      if (consent?.status === 'opted_out') {
        return new GraphApiError(0, 'CONTACT_OPTED_OUT', 'The contact opted out before the retry');
      }
      if (!content.template && !open) {
        return new GraphApiError(0, 'OUTSIDE_SERVICE_WINDOW', 'The 24-hour window closed before the retry');
      }
      if (content.template && !open && consent?.status !== 'opted_in') {
        return new GraphApiError(0, 'OPT_IN_REQUIRED', 'The contact has no recorded opt-in');
      }
      if (!this.box) {
        return new GraphApiError(0, 'NOT_CONFIGURED', 'DATA_ENCRYPTION_KEY is not set');
      }
      return null;
    });
    const payload = message.payload as Record<string, unknown>;
    const result = blocked
      ? { error: blocked, final: true }
      : await this.attempt(account.phoneNumberId, this.token(account), payload);
    await this.db.run(organizationId, (tx) => this.recordAttempt(tx, actor, message, payload, result));
  }

  // ── Building messages ─────────────────────────────────────────────────────

  private async prepareMessage(
    tx: Tx,
    ctx: AuthContext,
    account: WhatsappAccount,
    conversation: WhatsappConversation,
    body: { type: 'text' | 'template'; text?: string; template?: TemplateInput },
  ): Promise<Outgoing> {
    const open = serviceWindowOpen(conversation.lastInboundAt);
    const to = conversation.contactWaId;
    if (body.type === 'text' || !body.template) {
      await this.assertMayMessage(tx, ctx.organizationId, to, false);
      if (!open) {
        throw unprocessable(
          'OUTSIDE_SERVICE_WINDOW',
          'Free-form messages can only be sent within 24 hours of the customer’s last message; use an approved template',
        );
      }
      const message = body.text ?? '';
      return {
        conversation,
        type: 'text',
        content: { text: message },
        payload: () => ({ to, type: 'text', text: { preview_url: false, body: message } }),
      };
    }
    const template = body.template;
    await this.assertMayMessage(tx, ctx.organizationId, to, !open);
    const shape = await this.approvedTemplate(tx, account.id, template, 'none');
    return {
      conversation,
      type: 'template',
      content: { template, text: renderTemplateBody(shape, template.bodyParameters) },
      payload: () => ({ to, type: 'template', template: templateMessage(shape, template) }),
    };
  }

  private async prepareDocument(
    tx: Tx,
    ctx: AuthContext,
    account: WhatsappAccount,
    conversation: WhatsappConversation,
    input: { content: OutboundContent; pdf: RenderedPdf; headerRule: Exclude<HeaderRule, 'none'> },
  ): Promise<Outgoing> {
    const open = serviceWindowOpen(conversation.lastInboundAt);
    const to = conversation.contactWaId;
    const { content, pdf } = input;
    const template = content.template;
    await this.assertMayMessage(tx, ctx.organizationId, to, Boolean(template) && !open);
    if (!template) {
      if (!open) {
        throw unprocessable(
          'OUTSIDE_SERVICE_WINDOW',
          'Outside the 24-hour window documents can only be sent with an approved template',
        );
      }
      const caption = content.caption ?? undefined;
      return {
        conversation,
        type: 'document',
        content,
        pdf,
        payload: (mediaId) => ({
          to,
          type: 'document',
          document: { id: mediaId, filename: pdf.fileName, ...(caption ? { caption } : {}) },
        }),
      };
    }
    const shape = await this.approvedTemplate(tx, account.id, template, input.headerRule);
    const withDocument = shape.header === 'DOCUMENT';
    return {
      conversation,
      type: withDocument ? 'document' : 'template',
      content: { ...content, text: renderTemplateBody(shape, template.bodyParameters) },
      pdf: withDocument ? pdf : undefined,
      payload: (mediaId) => ({
        to,
        type: 'template',
        template: templateMessage(
          shape,
          template,
          withDocument && mediaId ? { id: mediaId, filename: pdf.fileName } : undefined,
        ),
      }),
    };
  }

  /**
   * Logs the message before calling Meta (so nothing is lost if the process stops), uploads the PDF
   * if there is one, sends, and records the outcome. Nothing is reported as sent unless Meta
   * accepted it: permanent failures are recorded and returned as 502; temporary ones are queued for
   * an automatic retry and returned as "queued".
   */
  private async deliver(
    ctx: AuthContext,
    account: WhatsappAccount,
    out: Outgoing,
    onRecorded?: Recorded,
    existingId?: string,
  ): Promise<WhatsappMessage> {
    const token = this.token(account);
    const pending = await this.db.run(ctx.organizationId, async (tx) => {
      if (existingId) {
        const claimed = await tx.whatsappMessage.updateMany({
          where: { id: existingId, status: 'failed' },
          data: {
            status: 'pending',
            content: out.content as Prisma.InputJsonValue,
            statusAt: new Date(),
            nextAttemptAt: null,
          },
        });
        if (claimed.count === 0) {
          throw conflict('ALREADY_RETRYING', 'This message is already being sent again');
        }
        return tx.whatsappMessage.findUniqueOrThrow({ where: { id: existingId } });
      }
      return tx.whatsappMessage.create({
        data: {
          organizationId: ctx.organizationId,
          conversationId: out.conversation.id,
          direction: 'outbound',
          type: out.type,
          content: out.content as Prisma.InputJsonValue,
          status: 'pending',
          sentById: ctx.userId,
          statusAt: new Date(),
        },
      });
    });

    let payload: Record<string, unknown> | null = null;
    let result: AttemptResult;
    try {
      const mediaId = out.pdf
        ? (await this.graph.uploadMedia(account.phoneNumberId, token, out.pdf)).id
        : undefined;
      payload = out.payload(mediaId);
      result = await this.attempt(account.phoneNumberId, token, payload);
    } catch (error) {
      // The PDF upload failed (after its own retries); there is no request to queue.
      const failure =
        error instanceof GraphApiError ? error : new GraphApiError(0, NETWORK_UNCERTAIN, 'Upload failed');
      result = {
        error: new GraphApiError(
          failure.status,
          failure.code,
          `Uploading the PDF failed: ${failure.message}`,
        ),
        final: true,
      };
    }

    const message = await this.db.run(ctx.organizationId, (tx) =>
      this.recordAttempt(tx, ctx, pending, payload, result, onRecorded),
    );
    if (message.status === 'failed') {
      throw upstreamFailed('WhatsApp Cloud API', message.errorMessage ?? 'sending failed');
    }
    return message;
  }

  private async attempt(
    phoneNumberId: string,
    token: string,
    payload: Record<string, unknown>,
  ): Promise<AttemptResult> {
    try {
      const response = await this.graph.sendMessage(phoneNumberId, token, payload);
      const wamid = response.messages?.[0]?.id;
      return wamid
        ? { wamid }
        : {
            error: new GraphApiError(200, NETWORK_UNCERTAIN, 'Meta answered without a message id'),
            final: true,
          };
    } catch (error) {
      return {
        error:
          error instanceof GraphApiError ? error : new GraphApiError(0, NETWORK_UNCERTAIN, 'Sending failed'),
      };
    }
  }

  private async recordAttempt(
    tx: Tx,
    actor: AuthContext | SystemActor,
    message: WhatsappMessage,
    payload: Record<string, unknown> | null,
    result: AttemptResult,
    onRecorded?: Recorded,
  ): Promise<WhatsappMessage> {
    const now = new Date();
    const attempts = message.attempts + 1;
    let data: Prisma.WhatsappMessageUpdateInput;
    if ('wamid' in result) {
      data = {
        status: 'sent',
        wamid: result.wamid,
        errorCode: null,
        errorMessage: null,
        nextAttemptAt: null,
      };
    } else {
      const retryAt = payload && !result.final && result.error.temporary ? nextRetryAt(attempts, now) : null;
      data = {
        status: retryAt ? 'queued' : 'failed',
        nextAttemptAt: retryAt,
        errorCode: result.error.code.slice(0, 20),
        errorMessage: result.error.message.slice(0, 500),
      };
    }
    const updated = await tx.whatsappMessage.update({
      where: { id: message.id },
      data: {
        ...data,
        payload: payload ? (payload as Prisma.InputJsonValue) : Prisma.DbNull,
        attempts,
        statusAt: now,
      },
      include: { sentBy: { select: { id: true, name: true } } },
    });
    await tx.whatsappConversation.update({
      where: { id: message.conversationId },
      data: { lastMessageAt: now },
    });
    const content = updated.content as OutboundContent;
    if (updated.status === 'sent') {
      const conversation = await tx.whatsappConversation.findUniqueOrThrow({
        where: { id: updated.conversationId },
        select: { leadId: true },
      });
      if (conversation.leadId) {
        await this.leads.activity(tx, actor, conversation.leadId, 'whatsapp', summary(content), {
          messageId: updated.id,
          ...(content.documentType
            ? { documentType: content.documentType, documentId: content.documentId }
            : {}),
        });
        await tx.lead.update({ where: { id: conversation.leadId }, data: { lastContactedAt: now } });
      }
      if (content.documentType === 'quotation' && content.documentId) {
        await this.quotations.markSentAfterDelivery(tx, actor, content.documentId);
      }
    }
    await this.audit.record(tx, actor, {
      action: `whatsapp.message_${updated.status}`,
      entityType: content.documentType ?? 'whatsapp_message',
      entityId: content.documentId ?? updated.id,
      after: {
        messageId: updated.id,
        type: updated.type,
        status: updated.status,
        attempts,
        errorCode: updated.errorCode,
        purpose: content.purpose ?? null,
      },
    });
    if (onRecorded) {
      await onRecorded(tx, updated);
    }
    return updated;
  }

  // ── Rules ─────────────────────────────────────────────────────────────────

  /**
   * Opted-out contacts receive nothing. Business-initiated messages (a template outside the
   * 24-hour window) also need a recorded opt-in, as WhatsApp's Business Messaging Policy requires.
   */
  private async assertMayMessage(tx: Tx, organizationId: string, waId: string, businessInitiated: boolean) {
    const consent = await this.latestConsent(tx, organizationId, `+${waId}`);
    if (consent?.status === 'opted_out') {
      throw unprocessable('CONTACT_OPTED_OUT', 'This contact has opted out of WhatsApp messages');
    }
    if (businessInitiated && consent?.status !== 'opted_in') {
      throw unprocessable(
        'OPT_IN_REQUIRED',
        'This contact has not opted in to WhatsApp messages. Record their opt-in (how and when they gave it) before sending a template',
      );
    }
  }

  private async approvedTemplate(
    tx: Tx,
    accountId: string,
    input: TemplateInput,
    header: HeaderRule,
  ): Promise<TemplateShape> {
    const template = await tx.whatsappTemplate.findFirst({
      where: { whatsappAccountId: accountId, name: input.name, language: input.language },
    });
    if (!template || template.status !== 'approved') {
      throw unprocessable('TEMPLATE_NOT_APPROVED', 'Use a template approved by Meta (sync templates first)');
    }
    const shape = templateShape(template.components);
    if (shape.unsupported) {
      throw unprocessable(
        'TEMPLATE_NOT_SUPPORTED',
        `Template "${template.name}" cannot be sent from the CRM because ${shape.unsupported}`,
      );
    }
    if (header === 'document' && shape.header !== 'DOCUMENT') {
      throw unprocessable(
        'TEMPLATE_NEEDS_DOCUMENT_HEADER',
        `Template "${template.name}" has no document header; choose one that does`,
      );
    }
    if (header === 'none' && shape.header === 'DOCUMENT') {
      throw unprocessable(
        'TEMPLATE_NEEDS_DOCUMENT',
        `Template "${template.name}" carries a document; send it from a quotation, proforma or invoice`,
      );
    }
    const problem = templateParameterProblem(shape, input.bodyParameters);
    if (problem) {
      throw unprocessable('TEMPLATE_PARAMETERS', `Template "${template.name}": ${problem}`);
    }
    return shape;
  }

  // ── Access ────────────────────────────────────────────────────────────────

  /** Conversations within the caller's scope for a WhatsApp permission. */
  async conversationScope(
    tx: Tx,
    ctx: AuthContext,
    permission: 'whatsapp.read' | 'whatsapp.send' | 'whatsapp.assign',
  ): Promise<Prisma.WhatsappConversationWhereInput> {
    const scope = this.scopes.require(ctx, permission);
    const ids = await this.scopes.userIds(tx, ctx, permission);
    if (ids === null) {
      return {};
    }
    const visible: Prisma.WhatsappConversationWhereInput[] = [
      { assignedToId: { in: ids } },
      { lead: { assignedToId: { in: ids } } },
    ];
    if (scope === 'team') {
      // Team leads pick up conversations nobody owns yet (e.g. a new number writing in).
      visible.push({ assignedToId: null });
    }
    return { OR: visible };
  }

  private async findConversation(
    tx: Tx,
    ctx: AuthContext,
    id: string,
    permission: 'whatsapp.read' | 'whatsapp.send' | 'whatsapp.assign',
  ) {
    const conversation = await tx.whatsappConversation.findFirst({
      where: {
        AND: [{ id, organizationId: ctx.organizationId }, await this.conversationScope(tx, ctx, permission)],
      },
      include: conversationInclude,
    });
    if (!conversation) throw notFound('Conversation');
    return conversation;
  }

  /** A customer "assigned" to a user: one of their leads, quotations or conversations is about it. */
  private async customerInScope(tx: Tx, ctx: AuthContext, customerId: string, ids: string[] | null) {
    if (ids === null) return true;
    const found = await tx.customer.findFirst({
      where: {
        id: customerId,
        organizationId: ctx.organizationId,
        OR: [
          { leads: { some: { assignedToId: { in: ids }, deletedAt: null } } },
          { quotations: { some: { ownerId: { in: ids } } } },
          { whatsappConversations: { some: { assignedToId: { in: ids } } } },
        ],
      },
      select: { id: true },
    });
    return Boolean(found);
  }

  private async resolveRecipient(
    tx: Tx,
    ctx: AuthContext,
    accountId: string,
    to: z.infer<typeof sendBody>['to'],
  ): Promise<Recipient> {
    const ids = await this.scopes.userIds(tx, ctx, 'whatsapp.send');
    if (to.leadId) {
      const lead = await this.leads.findVisible(tx, ctx, to.leadId, 'lead.read');
      if (ids !== null && !(lead.assignedToId && ids.includes(lead.assignedToId))) {
        throw forbidden('You can only message leads assigned to you or your team', 'NOT_ASSIGNED');
      }
      const phone = lead.whatsappE164 ?? lead.mobileE164;
      if (!phone) throw unprocessable('NO_PHONE', 'The lead has no mobile or WhatsApp number');
      return {
        phone,
        name: lead.contactName,
        leadId: lead.id,
        customerId: lead.customerId,
        assignTo: lead.assignedToId ?? ctx.userId,
      };
    }
    if (to.customerId) {
      const customer = await tx.customer.findFirst({
        where: { id: to.customerId, organizationId: ctx.organizationId, deletedAt: null },
      });
      if (!customer) throw notFound('Customer');
      if (!(await this.customerInScope(tx, ctx, customer.id, ids))) {
        throw forbidden('You can only message customers assigned to you or your team', 'NOT_ASSIGNED');
      }
      const phone = customer.whatsappE164 ?? customer.mobileE164;
      if (!phone) throw unprocessable('NO_PHONE', 'The customer has no mobile or WhatsApp number');
      return { phone, name: customer.name, leadId: null, customerId: customer.id, assignTo: ctx.userId };
    }
    const phone = to.phone as string;
    if (ids !== null) {
      const existing = await tx.whatsappConversation.count({
        where: {
          AND: [
            { whatsappAccountId: accountId, contactWaId: phone.replace(/^\+/, '') },
            await this.conversationScope(tx, ctx, 'whatsapp.send'),
          ],
        },
      });
      if (existing === 0) {
        throw forbidden(
          'Messaging a number that is not one of your leads or customers needs organisation-wide WhatsApp access',
          'NOT_ASSIGNED',
        );
      }
    }
    return { phone, name: null, leadId: null, customerId: null, assignTo: ctx.userId };
  }

  private async documentRecipient(
    tx: Tx,
    ctx: AuthContext,
    doc: { customerId: string; leadId: string | null },
    phone: string | undefined,
  ): Promise<Recipient> {
    const ids = await this.scopes.userIds(tx, ctx, 'whatsapp.send');
    if (!(await this.customerInScope(tx, ctx, doc.customerId, ids))) {
      throw forbidden('You can only message customers assigned to you or your team', 'NOT_ASSIGNED');
    }
    const customer = await tx.customer.findFirstOrThrow({
      where: { id: doc.customerId, organizationId: ctx.organizationId },
    });
    const number = phone ?? customer.whatsappE164 ?? customer.mobileE164;
    if (!number) throw unprocessable('NO_PHONE', 'The customer has no mobile or WhatsApp number');
    return {
      phone: number,
      name: phone ? null : customer.name,
      leadId: doc.leadId,
      customerId: customer.id,
      assignTo: ctx.userId,
    };
  }

  private async openConversation(tx: Tx, ctx: AuthContext, account: WhatsappAccount, recipient: Recipient) {
    const waId = recipient.phone.replace(/^\+/, '');
    const conversation = await tx.whatsappConversation.upsert({
      where: { whatsappAccountId_contactWaId: { whatsappAccountId: account.id, contactWaId: waId } },
      create: {
        organizationId: ctx.organizationId,
        whatsappAccountId: account.id,
        contactWaId: waId,
        contactName: recipient.name,
        leadId: recipient.leadId,
        customerId: recipient.customerId,
        assignedToId: recipient.assignTo,
      },
      update: { leadId: recipient.leadId ?? undefined, customerId: recipient.customerId ?? undefined },
    });
    if (!conversation.assignedToId && recipient.assignTo) {
      // Whoever writes first to an unassigned contact picks the conversation up.
      return tx.whatsappConversation.update({
        where: { id: conversation.id },
        data: { assignedToId: recipient.assignTo },
      });
    }
    return conversation;
  }

  /** Customer, lead and number of a billing document (for addressing and history). */
  private async documentParties(tx: Tx, ctx: AuthContext, type: BillingDocumentType, id: string) {
    const where = { id, organizationId: ctx.organizationId };
    switch (type) {
      case 'quotation': {
        const q = await tx.quotation.findFirstOrThrow({
          where,
          select: { customerId: true, leadId: true, quotationNumber: true },
        });
        return { customerId: q.customerId, leadId: q.leadId, number: q.quotationNumber };
      }
      case 'proforma_invoice': {
        const p = await tx.proformaInvoice.findFirstOrThrow({
          where,
          select: {
            customerId: true,
            status: true,
            proformaNumber: true,
            quotation: { select: { leadId: true } },
          },
        });
        if (p.status === 'draft' || p.status === 'cancelled') {
          throw unprocessable('DOCUMENT_NOT_ISSUED', 'Issue the proforma invoice before sending it');
        }
        return { customerId: p.customerId, leadId: p.quotation?.leadId ?? null, number: p.proformaNumber };
      }
      case 'tax_invoice': {
        const i = await tx.taxInvoice.findFirstOrThrow({
          where,
          select: {
            customerId: true,
            status: true,
            invoiceNumber: true,
            quotation: { select: { leadId: true } },
          },
        });
        if (i.status !== 'issued') {
          throw unprocessable('DOCUMENT_NOT_ISSUED', 'Only issued tax invoices can be sent');
        }
        return { customerId: i.customerId, leadId: i.quotation?.leadId ?? null, number: i.invoiceNumber };
      }
      default: {
        const n = await tx.gstNote.findFirstOrThrow({
          where: { ...where, noteType: type === 'credit_note' ? 'credit' : 'debit' },
          select: { customerId: true, status: true, noteNumber: true },
        });
        if (n.status !== 'issued') {
          throw unprocessable('DOCUMENT_NOT_ISSUED', 'Cancelled notes cannot be sent');
        }
        return { customerId: n.customerId, leadId: null, number: n.noteNumber };
      }
    }
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  private requireBox(): SecretBox {
    if (!this.box) {
      throw notConfigured('Encryption of stored secrets (DATA_ENCRYPTION_KEY)');
    }
    return this.box;
  }

  private token(account: WhatsappAccount): string {
    return this.requireBox().open(account.accessTokenEncrypted);
  }

  private assertSameAccount(conversation: WhatsappConversation, account: WhatsappAccount) {
    if (conversation.whatsappAccountId !== account.id) {
      throw unprocessable(
        'ACCOUNT_CHANGED',
        'This conversation belongs to a WhatsApp number that is no longer connected',
      );
    }
  }

  private async loadAccount(ctx: AuthContext) {
    const account = await this.db.run(ctx.organizationId, (tx) =>
      tx.whatsappAccount.findUnique({ where: { organizationId: ctx.organizationId } }),
    );
    if (!account) {
      throw unprocessable('WHATSAPP_NOT_CONNECTED', 'Connect a WhatsApp Business account first');
    }
    return account;
  }

  latestConsent(tx: Tx, organizationId: string, contactValue: string) {
    return tx.contactConsent.findFirst({
      where: { organizationId, channel: 'whatsapp', contactValue },
      orderBy: { recordedAt: 'desc' },
    });
  }
}

type AttemptResult = { wamid: string } | { error: GraphApiError; final?: boolean };
