import { createHmac } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, type WhatsappAccount } from '@crm/db';
import { z } from 'zod';
import {
  conflict,
  forbidden,
  notConfigured,
  notFound,
  unauthorized,
  unprocessable,
  upstreamFailed,
} from '../../common/errors';
import { phoneE164 } from '../../common/india';
import { pageArgs, pagination, toPage } from '../../common/pagination';
import type { AuthContext } from '../../common/request-context';
import { safeEqual, SecretBox, sha256Hex } from '../../common/secret-box';
import { text } from '../../common/schemas';
import { ENV, type Env } from '../../config/env';
import { SystemDb, TenantDb, type Tx } from '../../prisma/tenant-db.service';
import { AuditService, type SystemActor } from '../core/audit.service';
import { Notifier } from '../core/notifier.service';
import { LeadsService } from '../leads/leads.service';
import { GraphApiError, WhatsappGraphClient } from './graph-client';

const SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;
const STATUS_ORDER = { received: 0, sent: 1, delivered: 2, read: 3, failed: 4 } as const;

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
export const sendBody = z
  .object({
    to: z
      .object({ leadId: z.uuid().optional(), customerId: z.uuid().optional(), phone: phoneE164.optional() })
      .refine(
        (to) => [to.leadId, to.customerId, to.phone].filter(Boolean).length === 1,
        'give exactly one of leadId, customerId or phone',
      ),
    type: z.enum(['text', 'template']),
    text: text(4096).optional(),
    template: z
      .object({
        name: z.string().min(1).max(512),
        language: z.string().min(2).max(15),
        bodyParameters: z.array(z.string().max(1000)).max(20).default([]),
      })
      .optional(),
  })
  .refine((b) => (b.type === 'text' ? Boolean(b.text) : Boolean(b.template)), {
    message: 'text messages need "text"; template messages need "template"',
    path: ['type'],
  });
export const conversationsQuery = z.object({
  ...pagination,
  q: z.string().trim().max(50).optional(),
  leadId: z.uuid().optional(),
  customerId: z.uuid().optional(),
});

interface WebhookValue {
  contacts?: { wa_id?: string; profile?: { name?: string } }[];
  messages?: { id: string; from: string; timestamp: string; type: string; text?: { body?: string } }[];
  statuses?: {
    id: string;
    status: string;
    timestamp: string;
    errors?: { code?: number; title?: string }[];
  }[];
}

function publicAccount(account: WhatsappAccount | null) {
  if (!account) {
    return null;
  }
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
    webhookPath: `/api/v1/webhooks/whatsapp/${account.id}`,
  };
}

@Injectable()
export class WhatsappService {
  private readonly logger = new Logger(WhatsappService.name);
  private readonly box?: SecretBox;

  constructor(
    @Inject(ENV) env: Env,
    private readonly db: TenantDb,
    private readonly system: SystemDb,
    private readonly graph: WhatsappGraphClient,
    private readonly audit: AuditService,
    private readonly notifier: Notifier,
    private readonly leads: LeadsService,
  ) {
    this.box = env.DATA_ENCRYPTION_KEY ? new SecretBox(env.DATA_ENCRYPTION_KEY) : undefined;
  }

  // ── Account ───────────────────────────────────────────────────────────────

  getAccount(ctx: AuthContext) {
    return this.db.run(ctx.organizationId, async (tx) =>
      publicAccount(await tx.whatsappAccount.findUnique({ where: { organizationId: ctx.organizationId } })),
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
      return publicAccount(account);
    });
  }

  /** Calls Meta to confirm the token and phone number work; records what Meta reports. */
  async verifyAccount(ctx: AuthContext) {
    const account = await this.loadAccount(ctx);
    let update: Prisma.WhatsappAccountUpdateInput;
    try {
      const phone = await this.graph.getPhoneNumber(
        account.phoneNumberId,
        this.requireBox().open(account.accessTokenEncrypted),
      );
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
      return publicAccount(after);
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
      templates = await this.graph.listTemplates(
        account.wabaId,
        this.requireBox().open(account.accessTokenEncrypted),
      );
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
            metaTemplateId: t.id,
            name: t.name,
            language: t.language,
            category: t.category.toLowerCase(),
            status,
            components: t.components as Prisma.InputJsonValue,
            syncedAt: now,
          },
          update: {
            metaTemplateId: t.id,
            category: t.category.toLowerCase(),
            status,
            components: t.components as Prisma.InputJsonValue,
            syncedAt: now,
          },
        });
      }
      await tx.whatsappTemplate.deleteMany({
        where: { whatsappAccountId: account.id, syncedAt: { lt: now } },
      });
      return tx.whatsappTemplate.findMany({
        where: { whatsappAccountId: account.id },
        orderBy: [{ name: 'asc' }, { language: 'asc' }],
      });
    });
  }

  listTemplates(ctx: AuthContext) {
    return this.db.run(ctx.organizationId, (tx) =>
      tx.whatsappTemplate.findMany({
        where: { organizationId: ctx.organizationId },
        orderBy: [{ name: 'asc' }, { language: 'asc' }],
      }),
    );
  }

  // ── Conversations ─────────────────────────────────────────────────────────

  listConversations(ctx: AuthContext, query: z.infer<typeof conversationsQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const where: Prisma.WhatsappConversationWhereInput = {
        organizationId: ctx.organizationId,
        leadId: query.leadId,
        customerId: query.customerId,
        ...(query.q
          ? {
              OR: [
                { contactWaId: { contains: query.q.replace(/\D/g, '') || query.q } },
                { contactName: { contains: query.q, mode: 'insensitive' } },
              ],
            }
          : {}),
      };
      const [rows, total] = await Promise.all([
        tx.whatsappConversation.findMany({
          where,
          include: {
            lead: { select: { id: true, leadNumber: true, contactName: true } },
            customer: { select: { id: true, name: true } },
            messages: { orderBy: { createdAt: 'desc' }, take: 1 },
          },
          orderBy: [{ lastMessageAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
          ...pageArgs(query),
        }),
        tx.whatsappConversation.count({ where }),
      ]);
      const now = Date.now();
      return toPage(
        rows.map(({ messages, ...conversation }) => ({
          ...conversation,
          lastMessage: messages[0] ?? null,
          serviceWindowOpen: Boolean(
            conversation.lastInboundAt && now - conversation.lastInboundAt.getTime() < SERVICE_WINDOW_MS,
          ),
        })),
        total,
        query,
      );
    });
  }

  messages(ctx: AuthContext, conversationId: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const conversation = await tx.whatsappConversation.findFirst({
        where: { id: conversationId, organizationId: ctx.organizationId },
      });
      if (!conversation) throw notFound('Conversation');
      return tx.whatsappMessage.findMany({
        where: { conversationId },
        include: { sentBy: { select: { id: true, name: true } } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 500,
      });
    });
  }

  // ── Sending ───────────────────────────────────────────────────────────────

  /**
   * Sends a message after enforcing WhatsApp policy: opted-out contacts receive nothing, free-form
   * text only inside the 24-hour customer-service window, otherwise an approved template. The
   * result Meta returns (accepted or error) is recorded; nothing is reported as sent unless Meta
   * accepted it.
   */
  async send(ctx: AuthContext, body: z.infer<typeof sendBody>) {
    const account = await this.loadAccount(ctx);
    const token = this.requireBox().open(account.accessTokenEncrypted);
    const prepared = await this.db.run(ctx.organizationId, async (tx) => {
      const target = await this.resolveRecipient(tx, ctx, body.to);
      const consent = await this.latestConsent(tx, ctx.organizationId, target.phone);
      if (consent?.status === 'opted_out') {
        throw unprocessable('CONTACT_OPTED_OUT', 'This contact has opted out of WhatsApp messages');
      }
      const waId = target.phone.replace(/^\+/, '');
      const conversation = await tx.whatsappConversation.upsert({
        where: { whatsappAccountId_contactWaId: { whatsappAccountId: account.id, contactWaId: waId } },
        create: {
          organizationId: ctx.organizationId,
          whatsappAccountId: account.id,
          contactWaId: waId,
          contactName: target.name,
          leadId: target.leadId,
          customerId: target.customerId,
          // Replies are routed to the lead owner, or to whoever started the conversation.
          assignedToId: target.ownerId ?? ctx.userId,
        },
        update: { leadId: target.leadId ?? undefined, customerId: target.customerId ?? undefined },
      });
      if (body.type === 'text') {
        const open =
          conversation.lastInboundAt && Date.now() - conversation.lastInboundAt.getTime() < SERVICE_WINDOW_MS;
        if (!open) {
          throw unprocessable(
            'OUTSIDE_SERVICE_WINDOW',
            'Free-form messages can only be sent within 24 hours of the customer’s last message; use an approved template',
          );
        }
      } else {
        const template = await tx.whatsappTemplate.findFirst({
          where: {
            whatsappAccountId: account.id,
            name: body.template?.name,
            language: body.template?.language,
          },
        });
        if (!template || template.status !== 'approved') {
          throw unprocessable(
            'TEMPLATE_NOT_APPROVED',
            'Use a template approved by Meta (sync templates first)',
          );
        }
      }
      return { conversation, target, waId };
    });

    const payload =
      body.type === 'text'
        ? { to: prepared.waId, type: 'text', text: { preview_url: false, body: body.text } }
        : {
            to: prepared.waId,
            type: 'template',
            template: {
              name: body.template?.name,
              language: { code: body.template?.language },
              components: body.template?.bodyParameters.length
                ? [
                    {
                      type: 'body',
                      parameters: body.template.bodyParameters.map((value) => ({
                        type: 'text',
                        text: value,
                      })),
                    },
                  ]
                : undefined,
            },
          };
    const content = (
      body.type === 'text' ? { text: body.text } : { template: body.template }
    ) as Prisma.InputJsonValue;

    let wamid: string | undefined;
    let failure: GraphApiError | undefined;
    try {
      wamid = (await this.graph.sendMessage(account.phoneNumberId, token, payload)).messages?.[0]?.id;
    } catch (error) {
      failure = error instanceof GraphApiError ? error : new GraphApiError(0, 'UNKNOWN', 'Send failed');
    }

    const message = await this.db.run(ctx.organizationId, async (tx) => {
      const created = await tx.whatsappMessage.create({
        data: {
          organizationId: ctx.organizationId,
          conversationId: prepared.conversation.id,
          wamid: wamid ?? null,
          direction: 'outbound',
          type: body.type,
          content,
          status: failure || !wamid ? 'failed' : 'sent',
          errorCode: failure?.code ?? (wamid ? null : 'NO_MESSAGE_ID'),
          errorMessage: failure?.message.slice(0, 500) ?? null,
          sentById: ctx.userId,
          statusAt: new Date(),
        },
      });
      await tx.whatsappConversation.update({
        where: { id: prepared.conversation.id },
        data: { lastMessageAt: new Date() },
      });
      if (prepared.target.leadId && !failure) {
        await this.leads.activity(
          tx,
          ctx,
          prepared.target.leadId,
          'whatsapp',
          body.type === 'text' ? (body.text ?? '') : `Template "${body.template?.name}" sent`,
          {
            messageId: created.id,
          },
        );
        await tx.lead.update({
          where: { id: prepared.target.leadId },
          data: { lastContactedAt: new Date() },
        });
      }
      return created;
    });

    if (failure || !wamid) {
      throw upstreamFailed('WhatsApp Cloud API', failure?.message ?? 'no message id returned');
    }
    return message;
  }

  // ── Webhook ───────────────────────────────────────────────────────────────

  async verifyWebhook(
    accountId: string,
    mode: string | undefined,
    token: string | undefined,
    challenge: string | undefined,
  ) {
    const account = await this.system.client.whatsappAccount.findUnique({ where: { id: accountId } });
    if (mode !== 'subscribe' || !token || !challenge || !account?.webhookVerifyTokenHash) {
      throw forbidden('Webhook verification failed', 'WEBHOOK_VERIFICATION_FAILED');
    }
    if (!safeEqual(sha256Hex(token), account.webhookVerifyTokenHash)) {
      throw forbidden('Webhook verification failed', 'WEBHOOK_VERIFICATION_FAILED');
    }
    return challenge;
  }

  /**
   * Processes a webhook delivery: verifies the X-Hub-Signature-256 HMAC with the app secret, stores
   * the event once (idempotent by payload hash) and applies delivery statuses and inbound messages.
   */
  async receiveWebhook(accountId: string, rawBody: Buffer | undefined, signature: string | undefined) {
    const account = await this.system.client.whatsappAccount.findUnique({ where: { id: accountId } });
    if (!account?.appSecretEncrypted || !rawBody || !signature || !this.box) {
      throw unauthorized('Invalid webhook signature', 'INVALID_SIGNATURE');
    }
    const expected = `sha256=${createHmac('sha256', this.box.open(account.appSecretEncrypted)).update(rawBody).digest('hex')}`;
    if (!safeEqual(signature, expected)) {
      throw unauthorized('Invalid webhook signature', 'INVALID_SIGNATURE');
    }
    let payload: { entry?: { changes?: { value?: WebhookValue }[] }[] };
    try {
      payload = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw unprocessable('INVALID_PAYLOAD', 'The webhook body is not JSON');
    }
    const eventKey = sha256Hex(rawBody);
    const actor: SystemActor = { organizationId: account.organizationId };

    try {
      return await this.db.run(account.organizationId, async (tx) => {
        if (await tx.whatsappWebhookEvent.findUnique({ where: { eventKey }, select: { id: true } })) {
          return { received: true, duplicate: true };
        }
        for (const entry of payload.entry ?? []) {
          for (const change of entry.changes ?? []) {
            if (change.value) {
              await this.applyChange(tx, actor, account, change.value);
            }
          }
        }
        await tx.whatsappWebhookEvent.create({
          data: {
            organizationId: account.organizationId,
            whatsappAccountId: account.id,
            eventKey,
            payload: payload as Prisma.InputJsonValue,
            processedAt: new Date(),
          },
        });
        return { received: true, duplicate: false };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return { received: true, duplicate: true };
      }
      throw error;
    }
  }

  private async applyChange(tx: Tx, actor: SystemActor, account: WhatsappAccount, value: WebhookValue) {
    for (const status of value.statuses ?? []) {
      const next = (['sent', 'delivered', 'read', 'failed'] as const).find((s) => s === status.status);
      if (!next) continue;
      const message = await tx.whatsappMessage.findUnique({ where: { wamid: status.id } });
      // Statuses can arrive out of order; never move backwards (e.g. read → delivered).
      if (!message || STATUS_ORDER[next] <= STATUS_ORDER[message.status]) continue;
      await tx.whatsappMessage.update({
        where: { id: message.id },
        data: {
          status: next,
          statusAt: new Date(Number(status.timestamp) * 1000),
          errorCode: status.errors?.[0]?.code?.toString() ?? message.errorCode,
          errorMessage: status.errors?.[0]?.title?.slice(0, 500) ?? message.errorMessage,
        },
      });
    }

    for (const inbound of value.messages ?? []) {
      if (await tx.whatsappMessage.findUnique({ where: { wamid: inbound.id }, select: { id: true } }))
        continue;
      const at = new Date(Number(inbound.timestamp) * 1000);
      const phone = `+${inbound.from}`;
      const name = value.contacts?.find((c) => c.wa_id === inbound.from)?.profile?.name;
      let conversation = await tx.whatsappConversation.findUnique({
        where: {
          whatsappAccountId_contactWaId: { whatsappAccountId: account.id, contactWaId: inbound.from },
        },
      });
      if (!conversation) {
        const lead = await tx.lead.findFirst({
          where: {
            organizationId: actor.organizationId,
            deletedAt: null,
            OR: [{ whatsappE164: phone }, { mobileE164: phone }],
          },
          orderBy: { createdAt: 'desc' },
        });
        const customer = await tx.customer.findFirst({
          where: {
            organizationId: actor.organizationId,
            deletedAt: null,
            OR: [{ whatsappE164: phone }, { mobileE164: phone }],
          },
        });
        conversation = await tx.whatsappConversation.create({
          data: {
            organizationId: actor.organizationId,
            whatsappAccountId: account.id,
            contactWaId: inbound.from,
            contactName: name?.slice(0, 120),
            leadId: lead?.id,
            customerId: customer?.id,
            assignedToId: lead?.assignedToId,
          },
        });
      }
      const body = inbound.text?.body ?? '';
      await tx.whatsappMessage.create({
        data: {
          organizationId: actor.organizationId,
          conversationId: conversation.id,
          wamid: inbound.id,
          direction: 'inbound',
          type:
            inbound.type === 'text'
              ? 'text'
              : inbound.type === 'image'
                ? 'image'
                : inbound.type === 'document'
                  ? 'document'
                  : 'other',
          content: (inbound.type === 'text'
            ? { text: body }
            : { type: inbound.type }) as Prisma.InputJsonValue,
          status: 'received',
          statusAt: at,
        },
      });
      await tx.whatsappConversation.update({
        where: { id: conversation.id },
        data: {
          lastInboundAt: at,
          lastMessageAt: at,
          contactName: conversation.contactName ?? name?.slice(0, 120),
        },
      });

      const keyword = body.trim().toUpperCase();
      if (['STOP', 'UNSUBSCRIBE'].includes(keyword) || ['START', 'SUBSCRIBE'].includes(keyword)) {
        await tx.contactConsent.create({
          data: {
            organizationId: actor.organizationId,
            contactValue: phone,
            leadId: conversation.leadId,
            customerId: conversation.customerId,
            channel: 'whatsapp',
            status: ['STOP', 'UNSUBSCRIBE'].includes(keyword) ? 'opted_out' : 'opted_in',
            source: 'inbound_message',
          },
        });
      }
      if (conversation.leadId) {
        await this.leads.activity(
          tx,
          actor,
          conversation.leadId,
          'whatsapp',
          `WhatsApp received: ${body || `(${inbound.type})`}`,
        );
      }
      const owner =
        conversation.assignedToId ??
        (conversation.leadId
          ? (await tx.lead.findUnique({ where: { id: conversation.leadId }, select: { assignedToId: true } }))
              ?.assignedToId
          : null);
      await this.notifier.notify(tx, actor.organizationId, [owner], {
        type: 'whatsapp.message_received',
        title: `New WhatsApp message from ${conversation.contactName ?? phone}`,
        body: body.slice(0, 200),
        entityType: 'whatsapp_conversation',
        entityId: conversation.id,
      });
    }
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  private requireBox(): SecretBox {
    if (!this.box) {
      throw notConfigured('Encryption of stored secrets (DATA_ENCRYPTION_KEY)');
    }
    return this.box;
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

  private async latestConsent(tx: Tx, organizationId: string, contactValue: string) {
    return tx.contactConsent.findFirst({
      where: { organizationId, channel: 'whatsapp', contactValue },
      orderBy: { recordedAt: 'desc' },
    });
  }

  private async resolveRecipient(tx: Tx, ctx: AuthContext, to: z.infer<typeof sendBody>['to']) {
    if (to.leadId) {
      const lead = await this.leads.findVisible(tx, ctx, to.leadId, 'lead.read');
      const phone = lead.whatsappE164 ?? lead.mobileE164;
      if (!phone) throw unprocessable('NO_PHONE', 'The lead has no mobile or WhatsApp number');
      return {
        phone,
        name: lead.contactName,
        leadId: lead.id,
        customerId: lead.customerId,
        ownerId: lead.assignedToId,
      };
    }
    if (to.customerId) {
      const customer = await tx.customer.findFirst({
        where: { id: to.customerId, organizationId: ctx.organizationId, deletedAt: null },
      });
      if (!customer) throw notFound('Customer');
      const phone = customer.whatsappE164 ?? customer.mobileE164;
      if (!phone) throw unprocessable('NO_PHONE', 'The customer has no mobile or WhatsApp number');
      return { phone, name: customer.name, leadId: null, customerId: customer.id, ownerId: null };
    }
    return { phone: to.phone as string, name: null, leadId: null, customerId: null, ownerId: null };
  }
}
