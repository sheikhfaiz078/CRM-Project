import { SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2';
import { Inject, Injectable } from '@nestjs/common';
import { ENV, type Env } from '../../config/env';

export interface OutgoingEmail {
  to: string[];
  cc: string[];
  replyTo?: string;
  subject: string;
  text: string;
  html?: string;
}

/** Sends e-mail. Amazon SES in AWS; replaced by a fake in tests. */
export abstract class EmailTransport {
  abstract readonly configured: boolean;
  /** Returns the provider message id. Throws when the provider rejects the message. */
  abstract send(email: OutgoingEmail): Promise<string>;
}

@Injectable()
export class SesEmailTransport extends EmailTransport {
  private readonly client?: SESv2Client;
  private readonly from?: string;

  constructor(@Inject(ENV) env: Env) {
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
        Content: {
          Simple: {
            Subject: { Data: email.subject, Charset: 'UTF-8' },
            Body: {
              Text: { Data: email.text, Charset: 'UTF-8' },
              ...(email.html ? { Html: { Data: email.html, Charset: 'UTF-8' } } : {}),
            },
          },
        },
      }),
    );
    if (!result.MessageId) {
      throw new Error('Amazon SES returned no message id');
    }
    return result.MessageId;
  }
}
