import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageHeader } from '@/components/crm/page-header';
import { CampaignForm } from '@/components/qr/campaign-form';
import { Skeleton } from '@/components/ui/skeleton';
import { loadQrOptions } from '../options';
import { createCampaign } from '../actions';

export const metadata: Metadata = { title: 'New QR campaign' };

export default function NewCampaignPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="New QR campaign"
        description="The campaign gets its own unique QR code and landing page. You can add product-specific codes afterwards."
        back={{ href: '/qr-campaigns', label: 'QR campaigns' }}
      />
      <Suspense fallback={<Skeleton className="h-[32rem] w-full" />}>
        <Form />
      </Suspense>
    </div>
  );
}

async function Form() {
  const { executives, products } = await loadQrOptions();
  return <CampaignForm action={createCampaign} executives={executives} products={products} />;
}
