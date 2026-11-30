import { createHmac } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, type WhatsappAccount, type WhatsappMessageStatus } from '@crm/db';
import { forbidden, unauthorized, unprocessable } from '../../common/errors';
import { safeEqual, SecretBox, sha256Hex } from '../../common/secret-box';
import { ENV, type Env } from '../../config/env';
import { SystemDb, TenantDb, type Tx } from '../../prisma/tenant-db.service';
import type { SystemActor } from '../core/audit.service';
import { Notifier } from '../core/notifier.service';
import { LeadsService } from '../leads/leads.service';
import { consentKeyword, parseInbound, type InboundMessage } from './whatsapp-policy';

interface StatusUpdate {
  id: string;
  status: string;
  timestamp: string;
  errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[];
}

interface WebhookValue {
  contacts?: { wa_id?: string; profile?: { name?: string } }[];
  messages?: InboundMessage[];
  statuses?: StatusUpdate[];
  /** Marketing opt-out/opt-in made in WhatsApp itself ("Stop promotions"). */
  user_preferences?: { wa_id?: string; category?: string; value?: string; detail?: string }[];
}

/** Statuses only move forward; "failed" can follow "sent" (Meta accepted, then could not deliver). */
const STATUS_ORDER: Record<WhatsappMessageStatus, number> = {
  received: 0,
  pending: 0,
  queued: 0,
  sent: 1,
  delivered: 2,
  read: 3,
  failed: 4,
};

/**
 * Meta's webhook: verification handshake, then signed deliveries of inbound messages, delivery
 * statuses and preference changes. Deliveries are verified with the app secret (HMAC-SHA256),
 * stored once (idempotent by payload hash and by message id) and applied in one transaction.
 */
@Injectable()
export class WhatsappWebhookService {
  private readonly logger = new Logger(WhatsappWebhookService.name);
  private readonly box?: SecretBox;

  constructor(
    @Inject(ENV) env: Env,
    private readonly db: TenantDb,
    private readonly system: SystemDb,
    private readonly notifier: Notifier,
    private readonly leads: LeadsService,
  ) {
    this.box = env.DATA_ENCRYPTION_KEY ? new SecretBox(env.DATA_ENCRYPTION_KEY) : undefined;
  }

  async verify(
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

  async receive(accountId: string, rawBody: Buffer | undefined, signature: string | undefined) {
    const account = await this.system.client.whatsappAccount.findUnique({ where: { id: accountId } });
    if (!account?.appSecretEncrypted || !rawBody || !signature || !this.box) {
      throw unauthorized('Invalid webhook signature', 'INVALID_SIGNATURE');
    }
    const expected = `sha256=${createHmac('sha256', this.box.open(account.appSecretEncrypted)).update(rawBody).digest('hex')}`;
    if (!safeEqual(signature, expected)) {
      throw unauthorized('Invalid webhook signature', 'INVALID_SIGNATURE');
    }
    let payload: { entry?: { changes?: { field?: string; value?: WebhookValue }[] }[] };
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
              await this.apply(tx, actor, account, change.value);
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
      this.logger.error({ err: error }, 'WhatsApp webhook processing failed; Meta will retry');
      throw error;
    }
  }

  private async apply(tx: Tx, actor: SystemActor, account: WhatsappAccount, value: WebhookValue) {
    for (const status of value.statuses ?? []) {
      await this.applyStatus(tx, status);
    }
    for (const inbound of value.messages ?? []) {
      await this.applyInbound(tx, actor, account, value, inbound);
    }
    for (const preference of value.user_preferences ?? []) {
      const status =
        preference.value === 'stop' ? 'opted_out' : preference.value === 'resume' ? 'opted_in' : null;
      if (!status || !preference.wa_id || preference.category !== 'marketing_messages') continue;
      const conversation = await tx.whatsappConversation.findUnique({
        where: {
          whatsappAccountId_contactWaId: { whatsappAccountId: account.id, contactWaId: preference.wa_id },
        },
      });
      await tx.contactConsent.create({
        data: {
          organizationId: actor.organizationId,
          contactValue: `+${preference.wa_id}`,
          leadId: conversation?.leadId,
          customerId: conversation?.customerId,
          channel: 'whatsapp',
          status,
          source: 'inbound_message',
          note:
            status === 'opted_out'
              ? 'Stopped marketing messages in WhatsApp'
              : 'Resumed marketing messages in WhatsApp',
        },
      });
    }
  }

  private async applyStatus(tx: Tx, status: StatusUpdate) {
    const next = (['sent', 'delivered', 'read', 'failed'] as const).find((s) => s === status.status);
    if (!next) return;
    const message = await tx.whatsappMessage.findUnique({ where: { wamid: status.id } });
    // Statuses can arrive out of order; never move backwards (e.g. read → delivered).
    if (!message || STATUS_ORDER[next] <= STATUS_ORDER[message.status]) return;
    const at = new Date(Number(status.timestamp) * 1000);
    const error = status.errors?.[0];
    await tx.whatsappMessage.update({
      where: { id: message.id },
      data: {
        status: next,
        statusAt: at,
        ...(next === 'delivered' ? { deliveredAt: at } : {}),
        ...(next === 'read' ? { readAt: at, deliveredAt: message.deliveredAt ?? at } : {}),
        ...(error
          ? {
              errorCode: error.code?.toString().slice(0, 20) ?? message.errorCode,
              errorMessage:
                (error.error_data?.details ?? error.message ?? error.title)?.slice(0, 500) ??
                message.errorMessage,
            }
          : {}),
      },
    });
  }

  private async applyInbound(
    tx: Tx,
    actor: SystemActor,
    account: WhatsappAccount,
    value: WebhookValue,
    inbound: InboundMessage,
  ) {
    if (await tx.whatsappMessage.findUnique({ where: { wamid: inbound.id }, select: { id: true } })) return;
    const at = new Date(Number(inbound.timestamp) * 1000);
    const phone = `+${inbound.from}`;
    const name = value.contacts?.find((c) => c.wa_id === inbound.from)?.profile?.name?.slice(0, 120);
    let conversation = await tx.whatsappConversation.findUnique({
      where: {
        whatsappAccountId_contactWaId: { whatsappAccountId: account.id, contactWaId: inbound.from },
      },
    });
    if (!conversation) {
      const link = await this.findContact(tx, actor.organizationId, phone);
      conversation = await tx.whatsappConversation.create({
        data: {
          organizationId: actor.organizationId,
          whatsappAccountId: account.id,
          contactWaId: inbound.from,
          contactName: name,
          leadId: link.leadId,
          customerId: link.customerId,
          assignedToId: link.ownerId,
        },
      });
    }
    const parsed = parseInbound(inbound);
    await tx.whatsappMessage.create({
      data: {
        organizationId: actor.organizationId,
        conversationId: conversation.id,
        wamid: inbound.id,
        direction: 'inbound',
        type: parsed.type,
        content: parsed.content as Prisma.InputJsonValue,
        status: 'received',
        statusAt: at,
      },
    });
    const later = (a: Date | null) => (a && a > at ? a : at);
    await tx.whatsappConversation.update({
      where: { id: conversation.id },
      data: {
        lastInboundAt: later(conversation.lastInboundAt),
        lastMessageAt: later(conversation.lastMessageAt),
        unreadCount: { increment: 1 },
        contactName: conversation.contactName ?? name,
      },
    });

    const keyword =
      parsed.type === 'text' || parsed.type === 'interactive' ? consentKeyword(parsed.text) : null;
    if (keyword) {
      await tx.contactConsent.create({
        data: {
          organizationId: actor.organizationId,
          contactValue: phone,
          leadId: conversation.leadId,
          customerId: conversation.customerId,
          channel: 'whatsapp',
          status: keyword,
          source: 'inbound_message',
          note: `Replied "${parsed.text.slice(0, 40)}" on WhatsApp`,
        },
      });
    }
    if (conversation.leadId && parsed.type !== 'reaction') {
      await this.leads.activity(
        tx,
        actor,
        conversation.leadId,
        'whatsapp',
        `WhatsApp received: ${parsed.text}`.slice(0, 500),
        {
          conversationId: conversation.id,
        },
      );
    }
    if (parsed.type === 'reaction') return;

    const owner =
      conversation.assignedToId ??
      (conversation.leadId
        ? (await tx.lead.findUnique({ where: { id: conversation.leadId }, select: { assignedToId: true } }))
            ?.assignedToId
        : null);
    // Nobody owns the conversation yet: tell the people who can assign it.
    const recipients = owner
      ? [owner]
      : await this.notifier.usersWithPermission(tx, actor.organizationId, 'whatsapp.assign');
    await this.notifier.notify(tx, actor.organizationId, recipients, {
      type: 'whatsapp.message_received',
      title: `New WhatsApp message from ${conversation.contactName ?? name ?? phone}`,
      body: parsed.text.slice(0, 200),
      entityType: 'whatsapp_conversation',
      entityId: conversation.id,
    });
  }

  /** Links a new conversation to the latest lead or customer with this number, and to its owner. */
  private async findContact(tx: Tx, organizationId: string, phone: string) {
    const lead = await tx.lead.findFirst({
      where: { organizationId, deletedAt: null, OR: [{ whatsappE164: phone }, { mobileE164: phone }] },
      orderBy: { createdAt: 'desc' },
      select: { id: true, assignedToId: true, customerId: true },
    });
    const customer = await tx.customer.findFirst({
      where: {
        organizationId,
        deletedAt: null,
        OR: [
          { whatsappE164: phone },
          { mobileE164: phone },
          ...(lead?.customerId ? [{ id: lead.customerId }] : []),
        ],
      },
      select: {
        id: true,
        leads: {
          where: { assignedToId: { not: null } },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { assignedToId: true },
        },
        quotations: { orderBy: { createdAt: 'desc' }, take: 1, select: { ownerId: true } },
      },
    });
    return {
      leadId: lead?.id ?? null,
      customerId: customer?.id ?? null,
      ownerId:
        lead?.assignedToId ?? customer?.leads[0]?.assignedToId ?? customer?.quotations[0]?.ownerId ?? null,
    };
  }
}
