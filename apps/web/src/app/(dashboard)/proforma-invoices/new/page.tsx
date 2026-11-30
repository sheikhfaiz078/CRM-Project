import type { Metadata } from 'next';
import { Suspense } from 'react';
import { DocumentBuilder } from '@/components/billing/document-builder';
import { PageHeader } from '@/components/crm/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { emptyInitial, loadCustomer, loadReference } from '@/lib/billing-data';

export const metadata: Metadata = { title: 'New proforma invoice' };

export default function NewProformaPage({ searchParams }: PageProps<'/proforma-invoices/new'>) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="New proforma invoice"
        description="Tip: create it from a quotation to copy the customer and items."
        back={{ href: '/proforma-invoices', label: 'Proforma invoices' }}
      />
      <Suspense fallback={<Skeleton className="h-[36rem] w-full" />}>
        <NewProforma searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewProforma({
  searchParams,
}: {
  searchParams: PageProps<'/proforma-invoices/new'>['searchParams'];
}) {
  const params = await searchParams;
  const customerId = typeof params.customerId === 'string' ? params.customerId : null;
  const [reference, customer] = await Promise.all([loadReference(), loadCustomer(customerId)]);
  return <DocumentBuilder kind="proforma" reference={reference} initial={emptyInitial(customer)} />;
}
