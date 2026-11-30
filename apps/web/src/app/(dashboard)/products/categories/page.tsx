import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageHeader } from '@/components/crm/page-header';
import { CategoryManager } from '@/components/products/catalog-managers';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import type { Category } from '@/lib/billing';
import { can, getSession } from '@/lib/session-data';
import { categoryTree } from '../data';

export const metadata: Metadata = { title: 'Product categories' };

export default function CategoriesPage() {
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeader
        title="Product categories"
        description="Categories and subcategories to organise and filter the catalogue."
        back={{ href: '/products', label: 'Products' }}
      />
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <Categories />
      </Suspense>
    </div>
  );
}

async function Categories() {
  const [session, categories] = await Promise.all([getSession(), api<Category[]>('/product-categories')]);
  return (
    <Card>
      <CardContent>
        <CategoryManager categories={categoryTree(categories)} canManage={can(session, 'product.manage')} />
      </CardContent>
    </Card>
  );
}
