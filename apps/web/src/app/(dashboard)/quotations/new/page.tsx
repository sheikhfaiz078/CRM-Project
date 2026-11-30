import type { Metadata } from 'next';
import { Suspense } from 'react';
import { DocumentBuilder } from '@/components/billing/document-builder';
import { PageHeader } from '@/components/crm/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { emptyInitial, loadCustomer, loadReference } from '@/lib/billing-data';

export const metadata: Metadata = { title: 'New quotation' };

export default function NewQuotationPage({ searchParams }: PageProps<'/quotations/new'>) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="New quotation" back={{ href: '/quotations', label: 'Quotations' }} />
      <Suspense fallback={<Skeleton className="h-[36rem] w-full" />}>
        <NewQuotation searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewQuotation({
  searchParams,
}: {
  searchParams: PageProps<'/quotations/new'>['searchParams'];
}) {
  const params = await searchParams;
  const leadId = typeof params.leadId === 'string' ? params.leadId : null;
  let customerId = typeof params.customerId === 'string' ? params.customerId : null;
  // From a lead: use the customer it was converted to.
  if (leadId && !customerId) {
    const lead = await api<{ customerId: string | null }>(`/leads/${leadId}`).catch(() => null);
    customerId = lead?.customerId ?? null;
  }
  const [reference, customer] = await Promise.all([loadReference(), loadCustomer(customerId)]);
  return (
    <DocumentBuilder kind="quotation" reference={reference} initial={{ ...emptyInitial(customer), leadId }} />
  );
}
