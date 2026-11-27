import { Module } from '@nestjs/common';
import { ConsentsController } from './consent/consents.controller';
import { EmailController, EmailService } from './email/email.controller';
import { EmailTransport, SesEmailTransport } from './email/email-transport';
import { SalesModule } from './sales.module';
import { WhatsappGraphClient } from './whatsapp/graph-client';
import { WhatsappController, WhatsappWebhookController } from './whatsapp/whatsapp.controller';
import { WhatsappService } from './whatsapp/whatsapp.service';

/** WhatsApp Business Cloud API, e-mail (Amazon SES) and contact consent. */
@Module({
  imports: [SalesModule],
  controllers: [WhatsappController, WhatsappWebhookController, EmailController, ConsentsController],
  providers: [
    WhatsappService,
    WhatsappGraphClient,
    EmailService,
    { provide: EmailTransport, useClass: SesEmailTransport },
  ],
})
export class CommunicationModule {}
