import {
  GetAccountCommand,
  GetEmailIdentityCommand,
  NotFoundException,
  SendEmailCommand,
  SESv2Client,
} from '@aws-sdk/client-sesv2';
import { Inject, Injectable } from '@nestjs/common';
import { ENV, type Env } from '../../config/env';

export interface OutgoingAttachment {
  fileName: string;
  contentType: string;
  content: Buffer;
  /** Set for images shown inside the HTML (`<img src="cid:...">`) instead of attached. */
  contentId?: string;
}

export interface OutgoingEmail {
  to: string[];
  cc: string[];
  replyTo?: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: OutgoingAttachment[];
  /** Message tags, returned in SES delivery events (used to find the e-mail log entry). */
  tags?: Record<string, string>;
}

/** What Amazon SES reports about the sending set-up (shown in Settings). */
export interface EmailProviderStatus {
  provider: 'amazon_ses';
  configured: boolean;
  region: string;
  fromAddress: string | null;
  fromName: string | null;
  configurationSet: string | null;
  eventsTopicConfigured: boolean;
  identity: {
    name: string;
    type: string | null;
    verifiedForSending: boolean;
    verificationStatus: string | null;
    dkimStatus: string | null;
    /** DKIM CNAME records to publish: `{token}._domainkey.{domain}` → `{token}.dkim.amazonses.com`. */
    dkimRecords: { name: string; value: string }[];
    mailFromDomain: string | null;
    mailFromStatus: string | null;
  } | null;
  account: {
    sendingEnabled: boolean;
    productionAccess: boolean;
    max24HourSend: number | null;
    maxSendRate: number | null;
    sentLast24Hours: number | null;
  } | null;
  /** Why SES could not be asked (e.g. missing IAM permission); never a secret. */
  error: string | null;
  checkedAt: string;
}

/** Sends e-mail. Amazon SES in AWS; replaced by a fake in tests. */
export abstract class EmailTransport {
  abstract readonly configured: boolean;
  /** Returns the provider message id. Throws when the provider rejects the message. */
  abstract send(email: OutgoingEmail): Promise<string>;

  /** Read-only check of the sender identity and account; the default reports "not configured". */
  async status(env: Env): Promise<EmailProviderStatus> {
    return baseStatus(env, false);
  }
}

function baseStatus(env: Env, configured: boolean): EmailProviderStatus {
  return {
    provider: 'amazon_ses',
    configured,
    region: env.AWS_REGION,
    fromAddress: env.EMAIL_FROM_ADDRESS ?? null,
    fromName: env.EMAIL_FROM_NAME ?? null,
    configurationSet: env.SES_CONFIGURATION_SET ?? null,
    eventsTopicConfigured: Boolean(env.SES_EVENTS_TOPIC_ARN),
    identity: null,
    account: null,
    error: null,
    checkedAt: new Date().toISOString(),
  };
}

@Injectable()
export class SesEmailTransport extends EmailTransport {
  private readonly client?: SESv2Client;
  private readonly from?: string;

  constructor(@Inject(ENV) private readonly env: Env) {
    super();
    if (env.EMAIL_FROM_ADDRESS && env.NODE_ENV !== 'test') {
      // Credentials come from the ECS task role (or the developer's AWS profile); never from files.
      this.client = new SESv2Client({ region: env.AWS_REGION });
      this.from = env.EMAIL_FROM_NAME
        ? `"${env.EMAIL_FROM_NAME.replace(/"/g, '')}" <${env.EMAIL_FROM_ADDRESS}>`
        : env.EMAIL_FROM_ADDRESS;
    }
  }

  get configured(): boolean {
    return Boolean(this.client);
  }

  async send(email: OutgoingEmail): Promise<string> {
    if (!this.client || !this.from) {
      throw new Error('E-mail is not configured');
    }
    const result = await this.client.send(
      new SendEmailCommand({
        FromEmailAddress: this.from,
        Destination: { ToAddresses: email.to, CcAddresses: email.cc },
        ReplyToAddresses: email.replyTo ? [email.replyTo] : undefined,
        ConfigurationSetName: this.env.SES_CONFIGURATION_SET,
        EmailTags: Object.entries(email.tags ?? {}).map(([Name, Value]) => ({ Name, Value })),
        Content: {
          Simple: {
            Subject: { Data: email.subject, Charset: 'UTF-8' },
            Body: {
              Text: { Data: email.text, Charset: 'UTF-8' },
              ...(email.html ? { Html: { Data: email.html, Charset: 'UTF-8' } } : {}),
            },
            Attachments: email.attachments?.map((file) => ({
              FileName: file.fileName,
              ContentType: file.contentType,
              ContentDisposition: file.contentId ? 'INLINE' : 'ATTACHMENT',
              ContentId: file.contentId,
              RawContent: new Uint8Array(file.content),
            })),
          },
        },
      }),
    );
    if (!result.MessageId) {
      throw new Error('Amazon SES returned no message id');
    }
    return result.MessageId;
  }

  /** Asks SES (read-only: GetAccount, GetEmailIdentity) whether the sender can send. */
  override async status(env: Env): Promise<EmailProviderStatus> {
    const status = baseStatus(env, this.configured);
    if (!this.client || !env.EMAIL_FROM_ADDRESS) {
      return status;
    }
    try {
      const account = await this.client.send(new GetAccountCommand({}));
      status.account = {
        sendingEnabled: account.SendingEnabled ?? false,
        productionAccess: account.ProductionAccessEnabled ?? false,
        max24HourSend: account.SendQuota?.Max24HourSend ?? null,
        maxSendRate: account.SendQuota?.MaxSendRate ?? null,
        sentLast24Hours: account.SendQuota?.SentLast24Hours ?? null,
      };
      const domain = env.EMAIL_FROM_ADDRESS.split('@')[1];
      let name = domain;
      let identity;
      try {
        identity = await this.client.send(new GetEmailIdentityCommand({ EmailIdentity: domain }));
      } catch (error) {
        if (!(error instanceof NotFoundException)) throw error;
        name = env.EMAIL_FROM_ADDRESS;
        identity = await this.client
          .send(new GetEmailIdentityCommand({ EmailIdentity: name }))
          .catch((inner: unknown) => {
            if (inner instanceof NotFoundException) return null;
            throw inner;
          });
      }
      status.identity = identity
        ? {
            name,
            type: identity.IdentityType ?? null,
            verifiedForSending: identity.VerifiedForSendingStatus ?? false,
            verificationStatus: identity.VerificationStatus ?? null,
            dkimStatus: identity.DkimAttributes?.Status ?? null,
            dkimRecords: (identity.DkimAttributes?.Tokens ?? []).map((token) => ({
              name: `${token}._domainkey.${domain}`,
              value: `${token}.dkim.amazonses.com`,
            })),
            mailFromDomain: identity.MailFromAttributes?.MailFromDomain ?? null,
            mailFromStatus: identity.MailFromAttributes?.MailFromDomainStatus ?? null,
          }
        : {
            name: domain,
            type: null,
            verifiedForSending: false,
            verificationStatus: 'NOT_FOUND',
            dkimStatus: null,
            dkimRecords: [],
            mailFromDomain: null,
            mailFromStatus: null,
          };
    } catch (error) {
      status.error =
        error instanceof Error
          ? `${error.name}: ${error.message}`.slice(0, 300)
          : 'Amazon SES could not be reached';
    }
    return status;
  }
}
