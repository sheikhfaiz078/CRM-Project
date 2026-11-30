import type { Metadata } from 'next';
import { PageHeader } from '@/components/crm/page-header';
import { ImportPanel } from '@/components/customers/import-panel';
import { importCustomers } from '../actions';

export const metadata: Metadata = { title: 'Import customers' };

export default function ImportCustomersPage() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <PageHeader
        kicker="Customers"
        title="Import customers"
        back={{ href: '/customers', label: 'Customers' }}
        description="Every row is checked first: format, GSTIN with state and PAN, and duplicates (mobile, e-mail or GSTIN) in the file and among existing customers. Existing customers are never changed."
      />
      <ImportPanel action={importCustomers} />
    </div>
  );
}
