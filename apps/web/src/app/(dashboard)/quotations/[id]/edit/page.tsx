import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { Suspense } from 'react';
import { DocumentBuilder } from '@/components/billing/document-builder';
import { PageHeader } from '@/components/crm/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { api, ApiError } from '@/lib/api';
import type { QuotationDetail } from '@/lib/billing';
import { builderLines, dateValue, loadCustomer, loadReference } from '@/lib/billing-data';

export const metadata: Metadata = { title: 'Edit quotation' };

export default function EditQuotationPage({ params }: PageProps<'/quotations/[id]/edit'>) {
  return (
    <Suspense fallback={<Skeleton className="h-[36rem] w-full" />}>
      <EditQuotation params={params} />
    </Suspense>
  );
}

async function EditQuotation({ params }: { params: PageProps<'/quotations/[id]/edit'>['params'] }) {
  const { id } = await params;
  let quotation: QuotationDetail;
  try {
    quotation = await api<QuotationDetail>(`/quotations/${id}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  if (quotation.status !== 'draft') redirect(`/quotations/${id}`);
  const [reference, customer] = await Promise.all([loadReference(), loadCustomer(quotation.customerId)]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`Edit ${quotation.quotationNumber}`}
        back={{ href: `/quotations/${id}`, label: quotation.quotationNumber }}
      />
      <DocumentBuilder
        kind="quotation"
        reference={reference}
        initial={{
          id,
          customer,
          placeOfSupplyState: quotation.placeOfSupplyState,
          items: builderLines(quotation.items),
          overallDiscountType: quotation.overallDiscountType,
          overallDiscountValue: quotation.overallDiscountValue,
          terms: quotation.terms ?? '',
          notes: quotation.notes ?? '',
          paymentTerms: quotation.paymentTerms ?? '',
          quotationDate: dateValue(quotation.quotationDate),
          validUntil: dateValue(quotation.validUntil),
        }}
      />
    </div>
  );
}
