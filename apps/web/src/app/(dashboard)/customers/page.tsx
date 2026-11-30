import { Download, Plus, SearchX, Upload, UsersRound } from 'lucide-react';
import type { Metadata } from 'next';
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
import { CUSTOMER_TYPE_LABELS, formatMoney, formatPhone, INDIAN_STATES } from '@/lib/format';
import { can, getSession } from '@/lib/session-data';
import type { Customer, Page } from '@/lib/types';

export const metadata: Metadata = { title: 'Customers' };

const FILTERS = ['q', 'status', 'customerType', 'stateCode', 'sort', 'page'] as const;

export default function CustomersPage({ searchParams }: PageProps<'/customers'>) {
  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <Customers searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Customers({ searchParams }: { searchParams: PageProps<'/customers'>['searchParams'] }) {
  const [params, session] = await Promise.all([searchParams, getSession()]);
  const filters: Record<string, string> = {};
  for (const key of FILTERS) {
    const value = params[key];
    if (typeof value === 'string' && value !== '' && value !== 'all') filters[key] = value;
  }
  const customers = await api<Page<Customer & { addresses: { city: string }[] }>>('/customers', {
    query: { ...filters, pageSize: 25 },
  });
  const exportQuery = new URLSearchParams(filters).toString();

  return (
    <>
      <PageHeader
        kicker="Sales & CRM"
        title="Customers"
        description="One record per customer, linked to their enquiries, quotations, invoices and payments."
        actions={
          <>
            {can(session, 'customer.export') ? (
              <Button asChild variant="outline">
                <a href={`/customers/export${exportQuery ? `?${exportQuery}` : ''}`}>
                  <Download data-icon="inline-start" />
                  Export CSV
                </a>
              </Button>
            ) : null}
            {can(session, 'customer.create') ? (
              <>
                <Button asChild variant="outline">
                  <Link href="/customers/import">
                    <Upload data-icon="inline-start" />
                    Import CSV
                  </Link>
                </Button>
                <Button asChild>
                  <Link href="/customers/new">
                    <Plus data-icon="inline-start" />
                    New customer
                  </Link>
                </Button>
              </>
            ) : null}
          </>
        }
      />
      <Card>
        <CardContent>
          <form method="get" action="/customers" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="q">Search</Label>
              <Input
                id="q"
                name="q"
                type="search"
                defaultValue={filters.q}
                placeholder="Name, company, mobile, e-mail, GSTIN or ID"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="status">Status</Label>
              <FormSelect
                id="status"
                name="status"
                defaultValue={filters.status ?? 'all'}
                options={[
                  { value: 'all', label: 'Active and inactive' },
                  { value: 'active', label: 'Active' },
                  { value: 'inactive', label: 'Inactive' },
                ]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="customerType">Type</Label>
              <FormSelect
                id="customerType"
                name="customerType"
                defaultValue={filters.customerType ?? 'all'}
                options={[
                  { value: 'all', label: 'Any type' },
                  ...Object.entries(CUSTOMER_TYPE_LABELS).map(([value, label]) => ({ value, label })),
                ]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="stateCode">State</Label>
              <FormSelect
                id="stateCode"
                name="stateCode"
                defaultValue={filters.stateCode ?? 'all'}
                options={[
                  { value: 'all', label: 'Any state' },
                  ...INDIAN_STATES.map((s) => ({ value: s.code, label: s.name })),
                ]}
              />
            </div>
            <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-5">
              <Button type="submit">Apply filters</Button>
              <Button asChild variant="ghost">
                <Link href="/customers">Reset</Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {customers.data.length === 0 ? (
        Object.keys(filters).length > 0 ? (
          <EmptyState icon={<SearchX />} title="No customers match these filters">
            Try a broader search or reset the filters.
          </EmptyState>
        ) : (
          <EmptyState icon={<UsersRound />} title="No customers yet">
            Customers are created here, from qualified leads, from quotations or by importing a CSV file.
          </EmptyState>
        )
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Customer</TableHead>
                <TableHead>Mobile and e-mail</TableHead>
                <TableHead>GSTIN</TableHead>
                <TableHead>City</TableHead>
                <TableHead className="text-right">Quotations</TableHead>
                <TableHead className="text-right">Invoices</TableHead>
                <TableHead className="text-right">Outstanding</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {customers.data.map((customer) => (
                <TableRow key={customer.id}>
                  <TableCell className="align-top">
                    <Link href={`/customers/${customer.id}`} className="font-medium hover:underline">
                      {customer.name}
                    </Link>
                    <div className="text-sm text-muted-foreground">
                      <span className="font-medium text-brand-text">{customer.customerNumber}</span>
                      {customer.companyName ? ` · ${customer.companyName}` : ''}
                    </div>
                  </TableCell>
                  <TableCell className="align-top text-sm">
                    <div>
                      {formatPhone(customer.mobileE164) || (
                        <span className="text-muted-foreground">No mobile</span>
                      )}
                    </div>
                    <div className="text-muted-foreground">{customer.email}</div>
                  </TableCell>
                  <TableCell className="align-top font-mono text-sm">
                    {customer.gstin ?? <span className="font-sans text-muted-foreground">Unregistered</span>}
                  </TableCell>
                  <TableCell className="align-top text-sm">{customer.addresses[0]?.city}</TableCell>
                  <TableCell className="text-right align-top tabular-nums">
                    {customer.totals?.quotations ?? ''}
                  </TableCell>
                  <TableCell className="text-right align-top tabular-nums">
                    {customer.totals?.invoices ?? ''}
                  </TableCell>
                  <TableCell className="text-right align-top tabular-nums">
                    {customer.totals?.outstanding != null ? formatMoney(customer.totals.outstanding) : ''}
                  </TableCell>
                  <TableCell className="align-top">
                    {customer.isActive ? (
                      <Badge variant="outline">Active</Badge>
                    ) : (
                      <Badge variant="secondary">Inactive</Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <Pagination basePath="/customers" params={filters} meta={customers.meta} />
    </>
  );
}
