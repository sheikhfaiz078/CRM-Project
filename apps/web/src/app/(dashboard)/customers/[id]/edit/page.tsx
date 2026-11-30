import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { PageHeader } from '@/components/crm/page-header';
import { CustomerForm } from '@/components/customers/customer-form';
import { Skeleton } from '@/components/ui/skeleton';
import { api, ApiError } from '@/lib/api';
import type { Customer } from '@/lib/types';
import { updateCustomer } from '../../actions';

export const metadata: Metadata = { title: 'Edit customer' };

export default function EditCustomerPage({ params }: PageProps<'/customers/[id]/edit'>) {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <EditCustomer params={params} />
      </Suspense>
    </div>
  );
}

async function EditCustomer({ params }: { params: PageProps<'/customers/[id]/edit'>['params'] }) {
  const { id } = await params;
  const customer = await api<Customer>(`/customers/${id}`).catch((error: unknown) => {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  });
  return (
    <>
      <PageHeader
        kicker={customer.customerNumber}
        title={`Edit ${customer.name}`}
        back={{ href: `/customers/${id}`, label: customer.name }}
        description="Issued invoices keep the details they were issued with; changes apply to new documents."
      />
      <CustomerForm
        action={updateCustomer.bind(null, id)}
        customer={customer}
        submitLabel="Save changes"
        cancelHref={`/customers/${id}`}
      />
    </>
  );
}
