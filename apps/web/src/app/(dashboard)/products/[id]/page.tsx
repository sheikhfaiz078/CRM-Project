import type { Metadata } from 'next';
import { FileText, Image as ImageIcon, ListTree, Pencil } from 'lucide-react';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { PageHeader } from '@/components/crm/page-header';
import { ProductForm } from '@/components/products/product-form';
import {
  ProductFilesPanel,
  ProductStatusActions,
  SpecificationsEditor,
} from '@/components/products/product-parts';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, ApiError } from '@/lib/api';
import type { Product } from '@/lib/billing';
import { formatMoney, formatQuantity } from '@/lib/format';
import { can, getSession } from '@/lib/session-data';
import { updateProduct } from '../actions';
import { loadCatalogOptions } from '../data';

export const metadata: Metadata = { title: 'Product' };

export default function ProductPage({ params }: PageProps<'/products/[id]'>) {
  return (
    <Suspense fallback={<Skeleton className="h-[40rem] w-full" />}>
      <ProductDetail params={params} />
    </Suspense>
  );
}

async function ProductDetail({ params }: { params: PageProps<'/products/[id]'>['params'] }) {
  const { id } = await params;
  let product: Product;
  try {
    product = await api<Product>(`/products/${id}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  const [session, options] = await Promise.all([getSession(), loadCatalogOptions()]);
  const manage = can(session, 'product.manage');
  const images = product.files.filter((file) => file.kind === 'image');
  const documents = product.files.filter((file) => file.kind === 'document');

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <PageHeader
        back={{ href: '/products', label: 'Products' }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {product.name}
            {product.isActive ? null : <Badge variant="secondary">Inactive</Badge>}
          </span>
        }
        description={
          <span>
            {product.sku}
            {product.productCode ? ` · ${product.productCode}` : ''} · {formatMoney(product.sellingPrice)} per{' '}
            {product.unit} · GST {formatQuantity(product.gstRate)}%
            {product.hsnCode ? ` · HSN ${product.hsnCode}` : ''}
          </span>
        }
        actions={manage ? <ProductStatusActions productId={product.id} isActive={product.isActive} /> : null}
      />

      <Tabs defaultValue="details" className="gap-4">
        <TabsList className="w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto *:h-7 *:flex-none">
          <TabsTrigger value="details">
            <Pencil /> Details
          </TabsTrigger>
          <TabsTrigger value="specifications">
            <ListTree /> Specifications
            <Badge variant="secondary">{product.specifications.length}</Badge>
          </TabsTrigger>
          <TabsTrigger value="images">
            <ImageIcon /> Images
            <Badge variant="secondary">{images.length}</Badge>
          </TabsTrigger>
          <TabsTrigger value="documents">
            <FileText /> Documents
            <Badge variant="secondary">{documents.length}</Badge>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="details">
          {manage ? (
            <ProductForm
              action={updateProduct.bind(null, product.id, options.attributes)}
              product={product}
              categories={options.categories}
              attributes={options.attributes}
              reference={options.reference}
              showCost={can(session, 'product.cost.read')}
              submitLabel="Save product"
            />
          ) : (
            <Card>
              <CardContent className="flex flex-col gap-2 text-sm">
                <p>{product.description ?? 'No description.'}</p>
                <p className="text-muted-foreground">Category: {product.category?.name ?? 'None'}</p>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="specifications">
          <Card>
            <CardHeader>
              <CardTitle>Technical specifications</CardTitle>
              <CardDescription>The first six are printed under the product on quotations.</CardDescription>
            </CardHeader>
            <CardContent>
              <SpecificationsEditor
                productId={product.id}
                initial={product.specifications}
                canManage={manage}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="images">
          <Card>
            <CardHeader>
              <CardTitle>Images</CardTitle>
              <CardDescription>
                The main image appears in the product list and, as JPEG or PNG, on quotation PDFs.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ProductFilesPanel productId={product.id} kind="image" files={images} canManage={manage} />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="documents">
          <Card>
            <CardHeader>
              <CardTitle>Documents</CardTitle>
              <CardDescription>Brochures, manuals, certificates and warranty cards as PDF.</CardDescription>
            </CardHeader>
            <CardContent>
              <ProductFilesPanel
                productId={product.id}
                kind="document"
                files={documents}
                canManage={manage}
              />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
