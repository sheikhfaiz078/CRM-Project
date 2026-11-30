import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageHeader } from '@/components/crm/page-header';
import { ProductForm } from '@/components/products/product-form';
import { Skeleton } from '@/components/ui/skeleton';
import { can, getSession } from '@/lib/session-data';
import { createProduct } from '../actions';
import { loadCatalogOptions } from '../data';

export const metadata: Metadata = { title: 'New product' };

export default function NewProductPage() {
  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <PageHeader
        title="New product"
        description="Add images, documents and specifications after saving."
        back={{ href: '/products', label: 'Products' }}
      />
      <Suspense fallback={<Skeleton className="h-[32rem] w-full" />}>
        <NewProduct />
      </Suspense>
    </div>
  );
}

async function NewProduct() {
  const [session, options] = await Promise.all([getSession(), loadCatalogOptions()]);
  return (
    <ProductForm
      action={createProduct.bind(null, options.attributes)}
      categories={options.categories}
      attributes={options.attributes}
      reference={options.reference}
      showCost={can(session, 'product.cost.read')}
      submitLabel="Create product"
    />
  );
}
