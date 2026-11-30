import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageHeader } from '@/components/crm/page-header';
import { AttributeManager } from '@/components/products/catalog-managers';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import type { AttributeDefinition } from '@/lib/billing';
import { can, getSession } from '@/lib/session-data';

export const metadata: Metadata = { title: 'Product attributes' };

export default function AttributesPage() {
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeader
        title="Product attributes"
        description="Your own product fields, in addition to free-form technical specifications."
        back={{ href: '/products', label: 'Products' }}
      />
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <Attributes />
      </Suspense>
    </div>
  );
}

async function Attributes() {
  const [session, attributes] = await Promise.all([
    getSession(),
    api<AttributeDefinition[]>('/product-attributes'),
  ]);
  return (
    <Card>
      <CardContent>
        <AttributeManager attributes={attributes} canManage={can(session, 'product.manage')} />
      </CardContent>
    </Card>
  );
}
