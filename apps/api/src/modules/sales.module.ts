import { Module } from '@nestjs/common';
import { CatalogModule } from './catalog.module';
import { FollowUpsController, FollowUpsService } from './follow-ups/follow-ups.controller';
import { LeadHistoryController, LeadsController } from './leads/leads.controller';
import { LeadsService } from './leads/leads.service';
import { PublicQrController, QrController } from './qr/qr.controller';
import { QrService } from './qr/qr.service';

/** Leads, assignments, transfers, follow-ups and QR enquiry capture. */
@Module({
  imports: [CatalogModule],
  controllers: [
    LeadsController,
    LeadHistoryController,
    FollowUpsController,
    QrController,
    PublicQrController,
  ],
  providers: [LeadsService, FollowUpsService, QrService],
  exports: [LeadsService],
})
export class SalesModule {}
