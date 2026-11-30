import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageHeader } from '@/components/crm/page-header';
import { NewLeadForm } from '@/components/leads/new-lead-form';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { can, getSession } from '@/lib/session-data';
import type { Member, Page, ProductOption } from '@/lib/types';
import { createLead } from '../actions';

export const metadata: Metadata = { title: 'New lead' };

export default function NewLeadPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="New lead"
        description="Add an enquiry received by phone, walk-in, referral or another channel."
        back={{ href: '/leads', label: 'Leads' }}
      />
      <Suspense fallback={<Skeleton className="h-[32rem] w-full" />}>
        <NewLeadFormLoader />
      </Suspense>
    </div>
  );
}

async function NewLeadFormLoader() {
  const session = await getSession();
  const [products, executives] = await Promise.all([
    can(session, 'product.read')
      ? api<Page<ProductOption>>('/products', { query: { pageSize: 100, isActive: 'true' } })
      : Promise.resolve(null),
    can(session, 'lead.assign')
      ? api<Page<Member>>('/users', {
          query: { permission: 'lead.receive', status: 'active', pageSize: 100 },
        })
      : Promise.resolve(null),
  ]);
  return (
    <NewLeadForm
      action={createLead}
      products={(products?.data ?? []).map((p) => ({ value: p.id, label: `${p.name} (${p.sku})` }))}
      executives={executives ? executives.data.map((m) => ({ value: m.id, label: m.name })) : null}
    />
  );
}
