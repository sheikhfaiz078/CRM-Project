import { BadgePercent, History, IndianRupee, SearchCheck, SearchX, Tags } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { FormSelect } from '@/components/crm/form';
import { EmptyState, PageHeader } from '@/components/crm/page-header';
import { Pagination } from '@/components/crm/pagination';
import { LimitsDialog, PriceCheck, RuleDialog, RuleRowActions } from '@/components/pricing/pricing-tools';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import type { Category, PriceHistoryEntry, PriceRule, ProductListItem } from '@/lib/billing';
import { CUSTOMER_TYPE_LABELS, formatDate, formatDateTime, formatMoney, formatQuantity } from '@/lib/format';
import { can, getSession } from '@/lib/session-data';
import type { Page, Session } from '@/lib/types';
import { categoryTree } from '../products/data';
import { createPriceRule, savePriceLimits, updatePriceRule } from './actions';

export const metadata: Metadata = { title: 'Product Pricing' };

type Params = Awaited<PageProps<'/product-pricing'>['searchParams']>;
type View = 'prices' | 'rules' | 'history' | 'check';

const VIEWS: { view: View; label: string; icon: typeof Tags }[] = [
  { view: 'prices', label: 'Price list', icon: IndianRupee },
  { view: 'rules', label: 'Pricing rules', icon: BadgePercent },
  { view: 'history', label: 'Price history', icon: History },
  { view: 'check', label: 'Price check', icon: SearchCheck },
];

const FIELD_LABELS: Record<string, string> = {
  sellingPrice: 'List price',
  purchasePrice: 'Purchase price',
  minSellingPrice: 'Minimum price',
  maxSellingPrice: 'Maximum price',
  gstRate: 'GST rate',
};

function text(params: Params, key: string): string | undefined {
  const value = params[key];
  return typeof value === 'string' && value !== '' && value !== 'all' ? value : undefined;
}

export default function ProductPricingPage({ searchParams }: PageProps<'/product-pricing'>) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker="Product Management"
        title="Product Pricing"
        description="List prices, minimum and maximum prices, special prices for customers and quantities, and promotions. Quotations use the best price that applies."
      />
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <Pricing searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Pricing({ searchParams }: { searchParams: PageProps<'/product-pricing'>['searchParams'] }) {
  const [params, session] = await Promise.all([searchParams, getSession()]);
  const requested = text(params, 'view');
  const view: View = VIEWS.some((v) => v.view === requested) ? (requested as View) : 'prices';
  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Pricing views" className="flex flex-wrap gap-2">
        {VIEWS.map(({ view: target, label, icon: Icon }) => (
          <Button key={target} asChild size="sm" variant={view === target ? 'default' : 'outline'}>
            <Link
              href={target === 'prices' ? '/product-pricing' : `/product-pricing?view=${target}`}
              aria-current={view === target ? 'page' : undefined}
            >
              <Icon data-icon="inline-start" />
              {label}
            </Link>
          </Button>
        ))}
      </nav>
      {view === 'prices' ? <PriceList params={params} session={session} /> : null}
      {view === 'rules' ? <Rules params={params} session={session} /> : null}
      {view === 'history' ? <PriceHistory params={params} session={session} /> : null}
      {view === 'check' ? <PriceCheck /> : null}
    </div>
  );
}

async function loadCategories() {
  return categoryTree(await api<Category[]>('/product-categories')).map((c) => ({
    value: c.id,
    label: c.path,
  }));
}

async function PriceList({ params, session }: { params: Params; session: Session }) {
  const filters = {
    q: text(params, 'q'),
    categoryId: text(params, 'categoryId'),
    page: text(params, 'page'),
  };
  const [categories, products] = await Promise.all([
    loadCategories(),
    api<Page<ProductListItem>>('/products', { query: { ...filters, pageSize: 25 } }),
  ]);
  const showCost = can(session, 'product.cost.read');
  const managePricing = can(session, 'pricing.manage');
  const editListPrice = can(session, 'product.manage');

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent>
          <form method="get" action="/product-pricing" className="grid gap-3 sm:grid-cols-[2fr_1fr_auto]">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="q">Search</Label>
              <Input id="q" name="q" type="search" defaultValue={filters.q} placeholder="Name, SKU or HSN" />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="categoryId">Category</Label>
              <FormSelect
                id="categoryId"
                name="categoryId"
                defaultValue={filters.categoryId ?? 'all'}
                options={[{ value: 'all', label: 'All categories' }, ...categories]}
              />
            </div>
            <div className="flex items-end gap-2">
              <Button type="submit">Apply</Button>
              <Button asChild variant="ghost">
                <Link href="/product-pricing">Reset</Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {products.data.length === 0 ? (
        <EmptyState icon={<SearchX />} title="No products found">
          {filters.q || filters.categoryId
            ? 'Try a broader search or reset the filters.'
            : 'Add products to the catalogue first; their prices are managed here.'}
        </EmptyState>
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead>Category</TableHead>
                <TableHead className="text-right">List price</TableHead>
                <TableHead className="text-right">Minimum</TableHead>
                <TableHead className="text-right">Maximum</TableHead>
                <TableHead className="text-right">GST</TableHead>
                {showCost ? <TableHead className="text-right">Purchase price</TableHead> : null}
                {showCost ? <TableHead className="text-right">Margin</TableHead> : null}
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {products.data.map((product) => {
                const cost = product.purchasePrice ? Number(product.purchasePrice) : null;
                const list = Number(product.sellingPrice);
                const margin = cost !== null && list > 0 ? ((list - cost) / list) * 100 : null;
                return (
                  <TableRow key={product.id}>
                    <TableCell>
                      <Link href={`/products/${product.id}`} className="font-medium hover:underline">
                        {product.name}
                      </Link>
                      <div className="text-xs text-muted-foreground">
                        {product.sku}
                        {product.isActive ? '' : ' · inactive'}
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {product.category?.name ?? 'None'}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatMoney(product.sellingPrice)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {product.minSellingPrice ? formatMoney(product.minSellingPrice) : 'None'}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {product.maxSellingPrice ? formatMoney(product.maxSellingPrice) : 'None'}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatQuantity(product.gstRate)}%
                    </TableCell>
                    {showCost ? (
                      <TableCell className="text-right tabular-nums">
                        {product.purchasePrice ? formatMoney(product.purchasePrice) : 'Not set'}
                      </TableCell>
                    ) : null}
                    {showCost ? (
                      <TableCell className="text-right tabular-nums">
                        {margin === null ? '' : `${margin.toFixed(1)}%`}
                      </TableCell>
                    ) : null}
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button asChild variant="ghost" size="sm">
                          <Link href={`/product-pricing?view=rules&productId=${product.id}`}>Rules</Link>
                        </Button>
                        {managePricing ? (
                          <LimitsDialog
                            action={savePriceLimits.bind(null, product.id, editListPrice)}
                            product={product}
                            canEditListPrice={editListPrice}
                          />
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}
      <Pagination basePath="/product-pricing" params={filters} meta={products.meta} />
      {showCost ? null : (
        <p className="text-sm text-muted-foreground">
          Purchase prices and margins are visible only to users allowed to see costs.
        </p>
      )}
    </div>
  );
}

function ruleStatus(
  rule: PriceRule,
  today: string,
): { label: string; tone: 'default' | 'outline' | 'secondary' } {
  if (!rule.isActive) return { label: 'Off', tone: 'secondary' };
  if (rule.startsOn && rule.startsOn.slice(0, 10) > today) return { label: 'Scheduled', tone: 'outline' };
  if (rule.endsOn && rule.endsOn.slice(0, 10) < today) return { label: 'Ended', tone: 'secondary' };
  return { label: 'Active', tone: 'default' };
}

async function Rules({ params, session }: { params: Params; session: Session }) {
  const productId = text(params, 'productId');
  const active = text(params, 'active');
  const page = text(params, 'page');
  const [categories, rules, product] = await Promise.all([
    loadCategories(),
    api<Page<PriceRule>>('/price-rules', { query: { productId, active, page, pageSize: 25 } }),
    productId ? api<ProductListItem>(`/products/${productId}`) : Promise.resolve(null),
  ]);
  const manage = can(session, 'pricing.manage');
  const timeZone = session.organization.timezone;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent className="flex flex-wrap items-end justify-between gap-3">
          <form method="get" action="/product-pricing" className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="view" value="rules" />
            {productId ? <input type="hidden" name="productId" value={productId} /> : null}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="active">Show</Label>
              <FormSelect
                id="active"
                name="active"
                defaultValue={active ?? 'all'}
                options={[
                  { value: 'all', label: 'All rules' },
                  { value: 'true', label: 'Active and current' },
                  { value: 'false', label: 'Off, scheduled or ended' },
                ]}
              />
            </div>
            <Button type="submit" variant="outline">
              Apply
            </Button>
            {product ? (
              <Badge variant="outline" className="h-9 gap-2 px-3 text-sm">
                Rules for {product.name}
                <Link href="/product-pricing?view=rules" className="text-brand-text hover:underline">
                  Show all
                </Link>
              </Badge>
            ) : null}
          </form>
          {manage ? <RuleDialog action={createPriceRule} categories={categories} /> : null}
        </CardContent>
      </Card>

      {rules.data.length === 0 ? (
        <EmptyState icon={<BadgePercent />} title="No pricing rules">
          {manage
            ? 'Add a rule for dealer prices, customer contracts, quantity discounts or a promotion.'
            : 'No special prices are set up. Quotations use the list price.'}
        </EmptyState>
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Rule</TableHead>
                <TableHead>Products</TableHead>
                <TableHead>Customers</TableHead>
                <TableHead>Quantity</TableHead>
                <TableHead className="text-right">Price</TableHead>
                <TableHead>Dates</TableHead>
                <TableHead>Status</TableHead>
                {manage ? (
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rules.data.map((rule) => {
                const status = ruleStatus(rule, today);
                return (
                  <TableRow key={rule.id}>
                    <TableCell>
                      <div className="font-medium">{rule.name}</div>
                      {rule.isPromotion ? (
                        <Badge variant="outline" className="mt-1">
                          Promotion
                        </Badge>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      {rule.product
                        ? rule.product.name
                        : rule.category
                          ? `${rule.category.name} (category)`
                          : 'All products'}
                    </TableCell>
                    <TableCell>
                      {rule.customer
                        ? `${rule.customer.name} (${rule.customer.customerNumber})`
                        : rule.customerType
                          ? (CUSTOMER_TYPE_LABELS[rule.customerType] ?? rule.customerType)
                          : 'Everyone'}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {rule.maxQuantity
                        ? `${formatQuantity(rule.minQuantity)} to ${formatQuantity(rule.maxQuantity)}`
                        : `${formatQuantity(rule.minQuantity)} or more`}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {rule.price ? formatMoney(rule.price) : `${formatQuantity(rule.discountPercent)}% off`}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {rule.startsOn || rule.endsOn
                        ? `${rule.startsOn ? formatDate(rule.startsOn, 'UTC') : 'Now'} to ${rule.endsOn ? formatDate(rule.endsOn, 'UTC') : 'no end'}`
                        : 'Always'}
                    </TableCell>
                    <TableCell>
                      <Badge variant={status.tone}>{status.label}</Badge>
                    </TableCell>
                    {manage ? (
                      <TableCell>
                        <RuleRowActions
                          rule={rule}
                          edit={
                            <RuleDialog
                              action={updatePriceRule.bind(null, rule.id)}
                              rule={rule}
                              categories={categories}
                            />
                          }
                        />
                      </TableCell>
                    ) : null}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}
      <Pagination
        basePath="/product-pricing"
        params={{ view: 'rules', productId, active }}
        meta={rules.meta}
      />
    </div>
  );
}

async function PriceHistory({ params, session }: { params: Params; session: Session }) {
  const productId = text(params, 'productId');
  const page = text(params, 'page');
  const history = await api<Page<PriceHistoryEntry>>('/pricing/history', {
    query: { productId, page, pageSize: 25 },
  });
  const timeZone = session.organization.timezone;
  const actionText: Record<string, string> = {
    'product.created': 'Product added',
    'product.updated': 'Prices changed',
    'price_rule.created': 'Rule added',
    'price_rule.updated': 'Rule changed',
    'price_rule.deleted': 'Rule deleted',
  };

  return history.data.length === 0 ? (
    <EmptyState icon={<History />} title="No price changes yet">
      Every change of a list price, price limit or pricing rule is listed here with who made it.
    </EmptyState>
  ) : (
    <div className="flex flex-col gap-4">
      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Who</TableHead>
              <TableHead>What</TableHead>
              <TableHead>Change</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {history.data.map((entry) => (
              <TableRow key={entry.id}>
                <TableCell className="whitespace-nowrap text-sm">
                  {formatDateTime(entry.at, timeZone)}
                </TableCell>
                <TableCell>{entry.by?.name ?? 'System'}</TableCell>
                <TableCell>
                  <div className="font-medium">{actionText[entry.action] ?? entry.action}</div>
                  <div className="text-sm text-muted-foreground">
                    {entry.rule ? entry.rule.name : (entry.productName ?? '')}
                    {entry.rule && entry.productName ? ` · ${entry.productName}` : ''}
                  </div>
                </TableCell>
                <TableCell className="text-sm">
                  {entry.rule ? (
                    entry.rule.price ? (
                      `Price ${formatMoney(entry.rule.price)}`
                    ) : (
                      `${formatQuantity(entry.rule.discountPercent)}% off`
                    )
                  ) : (
                    <ul className="flex flex-col gap-0.5">
                      {entry.changes.map((change) => (
                        <li key={change.field} className="tabular-nums">
                          {FIELD_LABELS[change.field] ?? change.field}:{' '}
                          {change.from === null || change.from === undefined
                            ? entry.action === 'product.updated'
                              ? 'none to '
                              : ''
                            : `${change.field === 'gstRate' ? `${formatQuantity(change.from)}%` : formatMoney(change.from)} to `}
                          {change.to === null
                            ? 'none'
                            : change.field === 'gstRate'
                              ? `${formatQuantity(change.to)}%`
                              : formatMoney(change.to)}
                        </li>
                      ))}
                    </ul>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <Pagination basePath="/product-pricing" params={{ view: 'history', productId }} meta={history.meta} />
    </div>
  );
}
