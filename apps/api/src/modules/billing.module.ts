import { Module } from '@nestjs/common';
import { DocumentBuilder } from './billing/document-builder';
import { PaymentsController, PaymentsService } from './billing/payments';
import { ProformaController, ProformaService } from './billing/proforma';
import { QuotationsController, QuotationsService } from './billing/quotations';
import { TaxInvoicesController, TaxInvoicesService } from './billing/tax-invoices';
import { SalesModule } from './sales.module';

/** Quotations, proforma invoices, GST tax invoices and payments. */
@Module({
  imports: [SalesModule],
  controllers: [QuotationsController, ProformaController, TaxInvoicesController, PaymentsController],
  providers: [DocumentBuilder, QuotationsService, ProformaService, TaxInvoicesService, PaymentsService],
})
export class BillingModule {}
