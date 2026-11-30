import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { Suspense } from 'react';
import { DocumentBuilder } from '@/components/billing/document-builder';
import { PageHeader } from '@/components/crm/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { api, ApiError } from '@/lib/api';
import type { TaxInvoiceDetail } from '@/lib/billing';
import { builderLines, loadCustomer, loadReference } from '@/lib/billing-data';

export const metadata: Metadata = { title: 'Edit draft invoice' };

export default function EditInvoicePage({ params }: PageProps<'/tax-invoices/[id]/edit'>) {
  return (
    <Suspense fallback={<Skeleton className="h-[36rem] w-full" />}>
      <EditInvoice params={params} />
    </Suspense>
  );
}

async function EditInvoice({ params }: { params: PageProps<'/tax-invoices/[id]/edit'>['params'] }) {
  const { id } = await params;
  let invoice: TaxInvoiceDetail;
  try {
    invoice = await api<TaxInvoiceDetail>(`/tax-invoices/${id}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  // Issued invoices are immutable: corrections go through credit and debit notes.
  if (invoice.status !== 'draft') redirect(`/tax-invoices/${id}`);
  const [reference, customer] = await Promise.all([loadReference(), loadCustomer(invoice.customerId)]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Edit draft tax invoice"
        back={{ href: `/tax-invoices/${id}`, label: 'Draft invoice' }}
      />
      <DocumentBuilder
        kind="invoice"
        reference={reference}
        initial={{
          id,
          customer,
          placeOfSupplyState: invoice.placeOfSupplyState,
          items: builderLines(invoice.items),
          overallDiscountType: invoice.overallDiscountType,
          overallDiscountValue: invoice.overallDiscountValue,
          terms: invoice.terms ?? '',
          notes: invoice.notes ?? '',
        }}
      />
    </div>
  );
}
