import type { Metadata } from 'next';
import { FolderTree, Package, Plus, SearchX, SlidersHorizontal } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import { FormSelect } from '@/components/crm/form';
import { EmptyState, PageHeader } from '@/components/crm/page-header';
import { Pagination } from '@/components/crm/pagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import type { ProductListItem } from '@/lib/billing';
import { formatMoney, formatQuantity } from '@/lib/format';
import { can, getSession } from '@/lib/session-data';
import type { Page } from '@/lib/types';
import { loadCatalogOptions } from './data';

export const metadata: Metadata = { title: 'Products' };

const FILTER_KEYS = [
  'q',
  'categoryId',
  'gstRate',
  'isActive',
  'minPrice',
  'maxPrice',
  'sort',
  'page',
] as const;
type Filters = Partial<Record<(typeof FILTER_KEYS)[number], string>> & { attributes?: string };

const SORTS = [
  { value: 'name', label: 'Name' },
  { value: 'sku', label: 'SKU' },
  { value: 'sellingPrice', label: 'Price, low to high' },
  { value: '-sellingPrice', label: 'Price, high to low' },
  { value: '-updatedAt', label: 'Recently updated' },
];

function readFilters(params: Record<string, string | string[] | undefined>): Filters {
  const filters: Filters = {};
  for (const key of FILTER_KEYS) {
    const value = params[key];
    if (typeof value === 'string' && value !== '' && value !== 'all') filters[key] = value;
  }
  // Attribute filters arrive as attr.<key>=value and go to the API as attributes=key:value,...
  const attributes = Object.entries(params)
    .filter(
      ([key, value]) =>
        key.startsWith('attr.') && typeof value === 'string' && value !== '' && value !== 'all',
    )
    .map(([key, value]) => `${key.slice(5)}:${value as string}`);
  if (attributes.length) filters.attributes = attributes.join(',');
  return filters;
}

export default function ProductsPage({ searchParams }: PageProps<'/products'>) {
  return (
    <div className="flex flex-col gap-6">
      <Suspense
        fallback={
          <PageHeader title="Products" description="Your catalogue with prices, GST and documents." />
        }
      >
        <ProductsHeader />
      </Suspense>
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <ProductsResults searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ProductsHeader() {
  const session = await getSession();
  const manage = can(session, 'product.manage');
  return (
    <PageHeader
      title="Products"
      description="Your catalogue with prices, GST and documents."
      actions={
        manage ? (
          <>
            <Button asChild variant="outline">
              <Link href="/products/categories">
                <FolderTree data-icon="inline-start" />
                Categories
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/products/attributes">
                <SlidersHorizontal data-icon="inline-start" />
                Attributes
              </Link>
            </Button>
            <Button asChild>
              <Link href="/products/new">
                <Plus data-icon="inline-start" />
                New product
              </Link>
            </Button>
          </>
        ) : null
      }
    />
  );
}

async function ProductsResults({ searchParams }: { searchParams: PageProps<'/products'>['searchParams'] }) {
  const params = await searchParams;
  const filters = readFilters(params);
  const [session, options, products] = await Promise.all([
    getSession(),
    loadCatalogOptions(),
    api<Page<ProductListItem>>('/products', { query: { ...filters, pageSize: 25 } }),
  ]);
  const filterable = options.attributes.filter((a) => a.type === 'select' || a.type === 'boolean');
  const showCost = can(session, 'product.cost.read');
  const paginationParams: Record<string, string> = {};
  for (const key of FILTER_KEYS) {
    if (filters[key]) paginationParams[key] = filters[key];
  }
  for (const [key, value] of Object.entries(params)) {
    if (key.startsWith('attr.') && typeof value === 'string') paginationParams[key] = value;
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent>
          <form method="get" action="/products" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="q">Search</Label>
              <Input
                id="q"
                name="q"
                type="search"
                defaultValue={filters.q}
                placeholder="Name, SKU, product code or HSN"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="categoryId">Category</Label>
              <FormSelect
                id="categoryId"
                name="categoryId"
                defaultValue={filters.categoryId ?? 'all'}
                options={[
                  { value: 'all', label: 'All categories' },
                  ...options.categories.map((c) => ({ value: c.id, label: c.path })),
                ]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="gstRate">GST rate</Label>
              <FormSelect
                id="gstRate"
                name="gstRate"
                defaultValue={filters.gstRate ?? 'all'}
                options={[
                  { value: 'all', label: 'Any rate' },
                  ...options.reference.gstRates.map((rate) => ({ value: rate, label: `${rate}%` })),
                ]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="isActive">Status</Label>
              <FormSelect
                id="isActive"
                name="isActive"
                defaultValue={filters.isActive ?? 'all'}
                options={[
                  { value: 'all', label: 'Active and inactive' },
                  { value: 'true', label: 'Active' },
                  { value: 'false', label: 'Inactive' },
                ]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="minPrice">Price from</Label>
              <Input id="minPrice" name="minPrice" inputMode="decimal" defaultValue={filters.minPrice} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="maxPrice">Price to</Label>
              <Input id="maxPrice" name="maxPrice" inputMode="decimal" defaultValue={filters.maxPrice} />
            </div>
            {filterable.map((attribute) => (
              <div key={attribute.key} className="flex flex-col gap-1.5">
                <Label htmlFor={`attr-${attribute.key}`}>{attribute.label}</Label>
                <FormSelect
                  id={`attr-${attribute.key}`}
                  name={`attr.${attribute.key}`}
                  defaultValue={(params[`attr.${attribute.key}`] as string | undefined) ?? 'all'}
                  options={[
                    { value: 'all', label: 'Any' },
                    ...(attribute.type === 'boolean'
                      ? [
                          { value: 'true', label: 'Yes' },
                          { value: 'false', label: 'No' },
                        ]
                      : attribute.options.map((option) => ({ value: option, label: option }))),
                  ]}
                />
              </div>
            ))}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="sort">Sort</Label>
              <FormSelect id="sort" name="sort" defaultValue={filters.sort ?? 'name'} options={SORTS} />
            </div>
            <div className="flex items-end gap-2">
              <Button type="submit" className="flex-1">
                Apply filters
              </Button>
              <Button asChild variant="ghost">
                <Link href="/products">Reset</Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {products.data.length === 0 ? (
        Object.keys(filters).length > 0 ? (
          <EmptyState icon={<SearchX />} title="No products match these filters">
            Try a broader search or reset the filters.
          </EmptyState>
        ) : (
          <EmptyState icon={<Package />} title="No products yet">
            Add your products with prices, GST rates and HSN codes so quotations and invoices fill in
            automatically.
          </EmptyState>
        )
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-14">
                  <span className="sr-only">Image</span>
                </TableHead>
                <TableHead>Product</TableHead>
                <TableHead>Category</TableHead>
                <TableHead className="text-right">Price</TableHead>
                {showCost ? <TableHead className="text-right">Cost</TableHead> : null}
                <TableHead>GST</TableHead>
                <TableHead>HSN/SAC</TableHead>
                <TableHead>Stock</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {products.data.map((product) => (
                <TableRow key={product.id}>
                  <TableCell>
                    {product.imageId ? (
                      // eslint-disable-next-line @next/next/no-img-element -- authenticated image proxy, not a static asset
                      <img
                        src={`/products/${product.id}/files/${product.imageId}`}
                        alt=""
                        className="size-10 rounded-md border object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <div className="flex size-10 items-center justify-center rounded-md border bg-muted text-muted-foreground">
                        <Package className="size-4" aria-hidden />
                      </div>
                    )}
                  </TableCell>
                  <TableCell>
                    <Link
                      href={`/products/${product.id}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {product.name}
                    </Link>
                    <div className="text-sm text-muted-foreground">
                      {product.sku}
                      {product.productCode ? ` · ${product.productCode}` : ''}
                    </div>
                    {!product.isActive ? (
                      <Badge variant="secondary" className="mt-1">
                        Inactive
                      </Badge>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-sm">
                    {product.category?.name ?? <span className="text-muted-foreground">None</span>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatMoney(product.sellingPrice)}
                    <div className="text-xs text-muted-foreground">per {product.unit}</div>
                  </TableCell>
                  {showCost ? (
                    <TableCell className="text-right tabular-nums text-muted-foreground">
                      {product.purchasePrice ? formatMoney(product.purchasePrice) : ''}
                    </TableCell>
                  ) : null}
                  <TableCell className="tabular-nums">{formatQuantity(product.gstRate)}%</TableCell>
                  <TableCell className="tabular-nums">
                    {product.hsnCode ?? <span className="text-destructive">Missing</span>}
                  </TableCell>
                  <TableCell className="tabular-nums text-sm">
                    {product.stockQuantity !== null ? formatQuantity(product.stockQuantity) : ''}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <Pagination basePath="/products" params={paginationParams} meta={products.meta} />
    </div>
  );
}
