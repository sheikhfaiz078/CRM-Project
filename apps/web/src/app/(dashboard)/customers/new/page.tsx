import type { Metadata } from 'next';
import { PageHeader } from '@/components/crm/page-header';
import { CustomerForm } from '@/components/customers/customer-form';
import { createCustomer } from '../actions';

export const metadata: Metadata = { title: 'New customer' };

export default function NewCustomerPage() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <PageHeader
        kicker="Customers"
        title="New customer"
        back={{ href: '/customers', label: 'Customers' }}
        description="Duplicates are checked by mobile, e-mail and GSTIN before the customer is saved."
      />
      <CustomerForm action={createCustomer} submitLabel="Create customer" cancelHref="/customers" />
    </div>
  );
}
