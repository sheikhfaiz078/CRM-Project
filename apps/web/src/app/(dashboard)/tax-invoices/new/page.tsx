import type { Metadata } from 'next';
import { Suspense } from 'react';
import { DocumentBuilder } from '@/components/billing/document-builder';
import { PageHeader } from '@/components/crm/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { emptyInitial, loadCustomer, loadReference } from '@/lib/billing-data';

export const metadata: Metadata = { title: 'New tax invoice' };

export default function NewTaxInvoicePage({ searchParams }: PageProps<'/tax-invoices/new'>) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="New tax invoice"
        description="Saved as a draft first. Tip: create it from an accepted quotation or issued proforma to copy everything."
        back={{ href: '/tax-invoices', label: 'Tax invoices' }}
      />
      <Suspense fallback={<Skeleton className="h-[36rem] w-full" />}>
        <NewInvoice searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewInvoice({
  searchParams,
}: {
  searchParams: PageProps<'/tax-invoices/new'>['searchParams'];
}) {
  const params = await searchParams;
  const customerId = typeof params.customerId === 'string' ? params.customerId : null;
  const [reference, customer] = await Promise.all([loadReference(), loadCustomer(customerId)]);
  return <DocumentBuilder kind="invoice" reference={reference} initial={emptyInitial(customer)} />;
}
