import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { Suspense } from 'react';
import { DocumentBuilder } from '@/components/billing/document-builder';
import { PageHeader } from '@/components/crm/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { api, ApiError } from '@/lib/api';
import type { ProformaDetail } from '@/lib/billing';
import { builderLines, dateValue, loadCustomer, loadReference } from '@/lib/billing-data';

export const metadata: Metadata = { title: 'Edit proforma invoice' };

export default function EditProformaPage({ params }: PageProps<'/proforma-invoices/[id]/edit'>) {
  return (
    <Suspense fallback={<Skeleton className="h-[36rem] w-full" />}>
      <EditProforma params={params} />
    </Suspense>
  );
}

async function EditProforma({ params }: { params: PageProps<'/proforma-invoices/[id]/edit'>['params'] }) {
  const { id } = await params;
  let proforma: ProformaDetail;
  try {
    proforma = await api<ProformaDetail>(`/proforma-invoices/${id}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  if (proforma.status !== 'draft') redirect(`/proforma-invoices/${id}`);
  const [reference, customer] = await Promise.all([loadReference(), loadCustomer(proforma.customerId)]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Edit draft proforma invoice"
        back={{ href: `/proforma-invoices/${id}`, label: 'Draft proforma' }}
      />
      <DocumentBuilder
        kind="proforma"
        reference={reference}
        initial={{
          id,
          customer,
          placeOfSupplyState: proforma.placeOfSupplyState,
          items: builderLines(proforma.items),
          overallDiscountType: proforma.overallDiscountType,
          overallDiscountValue: proforma.overallDiscountValue,
          terms: proforma.terms ?? '',
          notes: proforma.notes ?? '',
          validUntil: dateValue(proforma.validUntil),
        }}
      />
    </div>
  );
}
