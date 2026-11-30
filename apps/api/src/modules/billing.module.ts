import { Module } from '@nestjs/common';
import { DocumentBuilder } from './billing/document-builder';
import { CreditNotesController, DebitNotesController, GstNotesService } from './billing/gst-notes';
import { DocumentPdfController, DocumentPdfService } from './billing/pdf/document-pdf.service';
import { PaymentsController, PaymentsService } from './billing/payments';
import { ProformaController, ProformaService } from './billing/proforma';
import { QuotationsController, QuotationsService } from './billing/quotations';
import { TaxInvoicesController, TaxInvoicesService } from './billing/tax-invoices';
import { CatalogModule } from './catalog.module';
import { SalesModule } from './sales.module';

/** Quotations, proforma invoices, GST tax invoices and payments. */
@Module({
  imports: [SalesModule, CatalogModule],
  controllers: [
    QuotationsController,
    ProformaController,
    TaxInvoicesController,
    PaymentsController,
    CreditNotesController,
    DebitNotesController,
    DocumentPdfController,
  ],
  providers: [
    DocumentBuilder,
    QuotationsService,
    ProformaService,
    TaxInvoicesService,
    PaymentsService,
    GstNotesService,
    DocumentPdfService,
  ],
  exports: [DocumentPdfService, QuotationsService],
})
export class BillingModule {}
