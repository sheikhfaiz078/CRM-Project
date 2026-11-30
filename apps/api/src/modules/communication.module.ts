import { Module } from '@nestjs/common';
import { ConsentsController } from './consent/consents.controller';
import { EmailController } from './email/email.controller';
import { EmailService } from './email/email.service';
import { EmailTransport, SesEmailTransport } from './email/email-transport';
import { SesEventsController, SesEventsService, SnsHttpClient } from './email/ses-events';
import { BillingModule } from './billing.module';
import { PaymentRemindersController, PaymentRemindersService } from './reminders/payment-reminders';
import { SalesModule } from './sales.module';
import { WhatsappGraphClient } from './whatsapp/graph-client';
import { WhatsappRetryService } from './whatsapp/whatsapp-retry.service';
import { WhatsappWebhookService } from './whatsapp/whatsapp-webhook.service';
import { WhatsappController, WhatsappWebhookController } from './whatsapp/whatsapp.controller';
import { WhatsappService } from './whatsapp/whatsapp.service';

/** WhatsApp Business Cloud API, e-mail (Amazon SES), payment reminders and contact consent. */
@Module({
  imports: [SalesModule, BillingModule],
  controllers: [
    WhatsappController,
    WhatsappWebhookController,
    EmailController,
    SesEventsController,
    PaymentRemindersController,
    ConsentsController,
  ],
  providers: [
    WhatsappService,
    WhatsappWebhookService,
    WhatsappRetryService,
    WhatsappGraphClient,
    EmailService,
    SesEventsService,
    SnsHttpClient,
    PaymentRemindersService,
    { provide: EmailTransport, useClass: SesEmailTransport },
  ],
})
export class CommunicationModule {}
