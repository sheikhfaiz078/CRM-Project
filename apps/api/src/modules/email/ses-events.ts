import { createVerify } from 'node:crypto';
import { Body, Controller, HttpCode, Inject, Injectable, Logger, Post } from '@nestjs/common';
import { ApiExcludeEndpoint, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Prisma, type EmailStatus } from '@crm/db';
import { forbidden, notConfigured, unauthorized, unprocessable } from '../../common/errors';
import { ENV, type Env } from '../../config/env';
import { SystemDb, TenantDb } from '../../prisma/tenant-db.service';
import { Public } from '../access/access.decorators';
import { AuditService } from '../core/audit.service';

/** The envelope Amazon SNS posts to HTTPS subscribers. */
export interface SnsMessage {
  Type: 'Notification' | 'SubscriptionConfirmation' | 'UnsubscribeConfirmation' | string;
  MessageId: string;
  TopicArn: string;
  Message: string;
  Timestamp: string;
  SignatureVersion: string;
  Signature: string;
  SigningCertURL: string;
  Subject?: string;
  Token?: string;
  SubscribeURL?: string;
}

const SNS_HOST = /^sns\.[a-z0-9-]+\.amazonaws\.com(\.cn)?$/;

/** Only Amazon SNS's own HTTPS hosts are ever contacted (no request forgery through the payload). */
export function isSnsUrl(value: string | undefined, pem = false): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' && SNS_HOST.test(url.hostname) && (!pem || url.pathname.endsWith('.pem'))
    );
  } catch {
    return false;
  }
}

/** The text SNS signs, per message type (AWS "Verifying the signatures of Amazon SNS messages"). */
export function snsStringToSign(message: SnsMessage): string {
  const keys =
    message.Type === 'Notification'
      ? [
          'Message',
          'MessageId',
          ...(message.Subject !== undefined ? ['Subject'] : []),
          'Timestamp',
          'TopicArn',
          'Type',
        ]
      : ['Message', 'MessageId', 'SubscribeURL', 'Timestamp', 'Token', 'TopicArn', 'Type'];
  return keys.map((key) => `${key}\n${String(message[key as keyof SnsMessage] ?? '')}\n`).join('');
}

/** Checks the RSA signature with the signing certificate (SignatureVersion 1: SHA1, 2: SHA256). */
export function snsSignatureValid(message: SnsMessage, certificatePem: string): boolean {
  const algorithm =
    message.SignatureVersion === '2' ? 'RSA-SHA256' : message.SignatureVersion === '1' ? 'RSA-SHA1' : null;
  if (!algorithm || !message.Signature) return false;
  try {
    return createVerify(algorithm)
      .update(snsStringToSign(message), 'utf8')
      .verify(certificatePem, message.Signature, 'base64');
  } catch {
    return false;
  }
}

/** HTTPS calls to SNS (certificate download, subscription confirmation); replaced in tests. */
@Injectable()
export class SnsHttpClient {
  private readonly certificates = new Map<string, string>();

  async certificate(url: string): Promise<string> {
    const cached = this.certificates.get(url);
    if (cached) return cached;
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`Certificate download failed (${response.status})`);
    const pem = await response.text();
    if (!pem.includes('BEGIN CERTIFICATE')) throw new Error('Not a certificate');
    this.certificates.set(url, pem);
    return pem;
  }

  async confirm(url: string): Promise<void> {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`Subscription confirmation failed (${response.status})`);
  }
}

interface SesEvent {
  eventType?: string;
  notificationType?: string;
  mail?: { messageId?: string; timestamp?: string; destination?: string[]; tags?: Record<string, string[]> };
  delivery?: { timestamp?: string; recipients?: string[]; smtpResponse?: string };
  bounce?: {
    bounceType?: string;
    bounceSubType?: string;
    timestamp?: string;
    bouncedRecipients?: { emailAddress?: string; diagnosticCode?: string; status?: string }[];
  };
  complaint?: {
    timestamp?: string;
    complaintFeedbackType?: string;
    complainedRecipients?: { emailAddress?: string }[];
  };
  deliveryDelay?: {
    timestamp?: string;
    delayType?: string;
    delayedRecipients?: { emailAddress?: string; diagnosticCode?: string }[];
  };
  reject?: { reason?: string };
  failure?: { errorMessage?: string; templateName?: string };
  send?: Record<string, unknown>;
}

const EVENT_TYPES: Record<string, string> = {
  send: 'send',
  delivery: 'delivery',
  bounce: 'bounce',
  complaint: 'complaint',
  reject: 'reject',
  deliverydelay: 'delivery_delay',
  renderingfailure: 'rendering_failure',
  open: 'open',
  click: 'click',
  subscription: 'subscription',
};

/** Rank of each status: an event only moves an e-mail forward (a late "delivery" never hides a bounce). */
const RANK: Record<EmailStatus, number> = {
  sending: 0,
  sent: 1,
  delayed: 2,
  delivered: 3,
  bounced: 4,
  complained: 5,
  failed: 6,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What an SES event means for the e-mail log: new status, recipients concerned and a readable reason. */
export function interpretSesEvent(event: SesEvent): {
  type: string;
  status: EmailStatus | null;
  recipients: string[];
  detail: string | null;
  occurredAt: Date;
} {
  const type = EVENT_TYPES[(event.eventType ?? event.notificationType ?? '').toLowerCase()] ?? 'other';
  const at = (value?: string) => (value && !Number.isNaN(Date.parse(value)) ? new Date(value) : new Date());
  const lower = (list: (string | undefined)[] | undefined) =>
    (list ?? []).filter((v): v is string => Boolean(v)).map((v) => v.toLowerCase());
  switch (type) {
    case 'send':
      return {
        type,
        status: 'sent',
        recipients: lower(event.mail?.destination),
        detail: null,
        occurredAt: at(event.mail?.timestamp),
      };
    case 'delivery':
      return {
        type,
        status: 'delivered',
        recipients: lower(event.delivery?.recipients),
        detail: event.delivery?.smtpResponse ?? null,
        occurredAt: at(event.delivery?.timestamp),
      };
    case 'bounce': {
      const first = event.bounce?.bouncedRecipients?.[0];
      return {
        type,
        status: 'bounced',
        recipients: lower(event.bounce?.bouncedRecipients?.map((r) => r.emailAddress)),
        detail: [
          `${event.bounce?.bounceType ?? 'Bounce'}${event.bounce?.bounceSubType ? ` (${event.bounce.bounceSubType})` : ''}`,
          first?.diagnosticCode,
        ]
          .filter(Boolean)
          .join(': '),
        occurredAt: at(event.bounce?.timestamp),
      };
    }
    case 'complaint':
      return {
        type,
        status: 'complained',
        recipients: lower(event.complaint?.complainedRecipients?.map((r) => r.emailAddress)),
        detail: `Marked as spam${event.complaint?.complaintFeedbackType ? ` (${event.complaint.complaintFeedbackType})` : ''}`,
        occurredAt: at(event.complaint?.timestamp),
      };
    case 'delivery_delay': {
      const first = event.deliveryDelay?.delayedRecipients?.[0];
      return {
        type,
        status: 'delayed',
        recipients: lower(event.deliveryDelay?.delayedRecipients?.map((r) => r.emailAddress)),
        detail: [event.deliveryDelay?.delayType, first?.diagnosticCode].filter(Boolean).join(': ') || null,
        occurredAt: at(event.deliveryDelay?.timestamp),
      };
    }
    case 'reject':
      return {
        type,
        status: 'failed',
        recipients: [],
        detail: `Rejected by SES: ${event.reject?.reason ?? 'unknown reason'}`,
        occurredAt: at(event.mail?.timestamp),
      };
    case 'rendering_failure':
      return {
        type,
        status: 'failed',
        recipients: [],
        detail: event.failure?.errorMessage ?? 'Rendering failed',
        occurredAt: at(event.mail?.timestamp),
      };
    default:
      return { type, status: null, recipients: [], detail: null, occurredAt: at(event.mail?.timestamp) };
  }
}

/**
 * Amazon SES delivery events published to an SNS topic, posted here by SNS. Messages must come from
 * the configured topic and carry a valid SNS signature (certificate fetched only from sns.*.amazonaws.com).
 * Each SNS message is stored once; complaints also opt the recipient out of e-mail.
 */
@Injectable()
export class SesEventsService {
  private readonly logger = new Logger(SesEventsService.name);

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly system: SystemDb,
    private readonly db: TenantDb,
    private readonly sns: SnsHttpClient,
    private readonly audit: AuditService,
  ) {}

  async receive(body: unknown) {
    const topic = this.env.SES_EVENTS_TOPIC_ARN;
    if (!topic) {
      throw notConfigured('SES delivery events (SES_EVENTS_TOPIC_ARN)');
    }
    const message = this.parse(body);
    if (message.TopicArn !== topic) {
      throw forbidden('Unknown SNS topic', 'UNKNOWN_TOPIC');
    }
    if (!isSnsUrl(message.SigningCertURL, true)) {
      throw unauthorized('Invalid SNS signing certificate URL', 'INVALID_SIGNATURE');
    }
    let pem: string;
    try {
      pem = await this.sns.certificate(message.SigningCertURL);
    } catch {
      throw unauthorized('The SNS signing certificate could not be loaded', 'INVALID_SIGNATURE');
    }
    if (!snsSignatureValid(message, pem)) {
      throw unauthorized('Invalid SNS signature', 'INVALID_SIGNATURE');
    }

    if (message.Type === 'SubscriptionConfirmation') {
      if (!isSnsUrl(message.SubscribeURL)) {
        throw unprocessable('INVALID_SUBSCRIBE_URL', 'The subscription URL is not an Amazon SNS address');
      }
      await this.sns.confirm(message.SubscribeURL as string);
      this.logger.log(`Confirmed the SNS subscription to ${topic}`);
      return { confirmed: true };
    }
    if (message.Type !== 'Notification') {
      return { received: true };
    }
    let event: SesEvent;
    try {
      event = JSON.parse(message.Message) as SesEvent;
    } catch {
      throw unprocessable('INVALID_PAYLOAD', 'The SNS message is not an SES event');
    }
    return this.apply(message.MessageId, event);
  }

  private parse(body: unknown): SnsMessage {
    let value = body;
    if (typeof body === 'string') {
      try {
        value = JSON.parse(body);
      } catch {
        throw unprocessable('INVALID_PAYLOAD', 'The body is not an SNS message');
      }
    }
    const m = value as Partial<SnsMessage> | null;
    if (
      !m ||
      typeof m !== 'object' ||
      !m.Type ||
      !m.MessageId ||
      !m.TopicArn ||
      !m.Signature ||
      !m.SigningCertURL
    ) {
      throw unprocessable('INVALID_PAYLOAD', 'The body is not an SNS message');
    }
    return m as SnsMessage;
  }

  private async apply(snsMessageId: string, event: SesEvent) {
    const meaning = interpretSesEvent(event);
    const messageId = event.mail?.messageId;
    const logId = event.mail?.tags?.log_id?.[0];
    // E-mails of every organisation share the SES account: find the owner first.
    const log = await this.system.client.emailLog.findFirst({
      where: {
        OR: [
          ...(messageId ? [{ providerMessageId: messageId }] : []),
          ...(logId && UUID.test(logId) ? [{ id: logId }] : []),
        ],
      },
      select: { id: true, organizationId: true },
    });
    if (!log || (!messageId && !logId)) {
      // Not ours (or already deleted): acknowledge so SNS does not retry.
      return { received: true, matched: false };
    }
    try {
      return await this.db.run(log.organizationId, async (tx) => {
        if (
          await tx.emailEvent.findUnique({ where: { providerEventId: snsMessageId }, select: { id: true } })
        ) {
          return { received: true, duplicate: true };
        }
        const current = await tx.emailLog.findUniqueOrThrow({ where: { id: log.id } });
        await tx.emailEvent.create({
          data: {
            organizationId: log.organizationId,
            emailLogId: log.id,
            eventType: meaning.type,
            recipients: meaning.recipients,
            detail: (event[
              meaning.type === 'delivery_delay' ? 'deliveryDelay' : (meaning.type as keyof SesEvent)
            ] ?? null) as Prisma.InputJsonValue,
            occurredAt: meaning.occurredAt,
            providerEventId: snsMessageId,
          },
        });
        const moves = meaning.status !== null && RANK[meaning.status] > RANK[current.status];
        await tx.emailLog.update({
          where: { id: log.id },
          data: {
            providerMessageId: current.providerMessageId ?? messageId,
            ...(moves ? { status: meaning.status as EmailStatus, statusAt: meaning.occurredAt } : {}),
            ...(moves && meaning.detail ? { statusDetail: meaning.detail.slice(0, 1000) } : {}),
          },
        });
        if (meaning.type === 'complaint') {
          // Someone who marks an e-mail as spam gets no more e-mail from this organisation.
          for (const address of meaning.recipients) {
            await tx.contactConsent.create({
              data: {
                organizationId: log.organizationId,
                contactValue: address,
                channel: 'email',
                status: 'opted_out',
                source: 'email_complaint',
                note: 'Marked an e-mail as spam',
              },
            });
          }
        }
        if (meaning.type === 'bounce' || meaning.type === 'complaint') {
          await this.audit.record(
            tx,
            { organizationId: log.organizationId },
            {
              action: `email.${meaning.type === 'bounce' ? 'bounced' : 'complained'}`,
              entityType: 'email',
              entityId: log.id,
              after: { recipients: meaning.recipients, detail: meaning.detail },
            },
          );
        }
        return { received: true, duplicate: false };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return { received: true, duplicate: true };
      }
      throw error;
    }
  }
}

/** Called by Amazon SNS with SES delivery events. Authenticated by the SNS message signature. */
@ApiTags('Webhooks')
@SkipThrottle()
@Controller('webhooks/ses')
export class SesEventsController {
  constructor(private readonly events: SesEventsService) {}

  @Post()
  @Public()
  @HttpCode(200)
  @ApiExcludeEndpoint()
  receive(@Body() body: unknown) {
    return this.events.receive(body);
  }
}
