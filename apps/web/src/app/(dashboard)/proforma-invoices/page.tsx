import type { Metadata } from 'next';
import { FileClock, Plus, SearchX } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import { StatusBadge } from '@/components/billing/document-view';
import { FormSelect } from '@/components/crm/form';
import { EmptyState, PageHeader } from '@/components/crm/page-header';
import { Pagination } from '@/components/crm/pagination';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { PROFORMA_STATUS_LABELS, type ProformaDetail } from '@/lib/billing';
import { formatDate, formatMoney } from '@/lib/format';
import { can, getSession } from '@/lib/session-data';
import type { Page } from '@/lib/types';

export const metadata: Metadata = { title: 'Proforma invoices' };

const FILTER_KEYS = ['q', 'status', 'from', 'to', 'page'] as const;
type Filters = Partial<Record<(typeof FILTER_KEYS)[number], string>>;

function readFilters(params: Record<string, string | string[] | undefined>): Filters {
  const filters: Filters = {};
  for (const key of FILTER_KEYS) {
    const value = params[key];
    if (typeof value === 'string' && value !== '' && value !== 'all') filters[key] = value;
  }
  return filters;
}

export default function ProformaListPage({ searchParams }: PageProps<'/proforma-invoices'>) {
  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={<PageHeader title="Proforma invoices" />}>
        <Header />
      </Suspense>
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <Results searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Header() {
  const session = await getSession();
  return (
    <PageHeader
      title="Proforma invoices"
      description="Requests for advance payment. Not tax invoices: they carry no GST liability and have their own numbering."
      actions={
        can(session, 'proforma.manage') ? (
          <Button asChild>
            <Link href="/proforma-invoices/new">
              <Plus data-icon="inline-start" />
              New proforma
            </Link>
          </Button>
        ) : null
      }
    />
  );
}

async function Results({ searchParams }: { searchParams: PageProps<'/proforma-invoices'>['searchParams'] }) {
  const filters = readFilters(await searchParams);
  const [session, list] = await Promise.all([
    getSession(),
    api<Page<ProformaDetail>>('/proforma-invoices', { query: { ...filters, pageSize: 25 } }),
  ]);
  const timeZone = session.organization.timezone;
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent>
          <form method="get" action="/proforma-invoices" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="q">Proforma number</Label>
              <Input id="q" name="q" type="search" defaultValue={filters.q} placeholder="PI/26-27/0001" />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="status">Status</Label>
              <FormSelect
                id="status"
                name="status"
                defaultValue={filters.status ?? 'all'}
                options={[
                  { value: 'all', label: 'All statuses' },
                  ...Object.entries(PROFORMA_STATUS_LABELS).map(([value, label]) => ({ value, label })),
                ]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="from">Date from</Label>
              <Input id="from" name="from" type="date" defaultValue={filters.from} />
            </div>
            <div className="flex items-end gap-2">
              <Button type="submit" className="flex-1">
                Apply
              </Button>
              <Button asChild variant="ghost">
                <Link href="/proforma-invoices">Reset</Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
      {list.data.length === 0 ? (
        Object.keys(filters).length ? (
          <EmptyState icon={<SearchX />} title="No proforma invoices match these filters" />
        ) : (
          <EmptyState icon={<FileClock />} title="No proforma invoices yet">
            Create one from a sent or accepted quotation to ask for an advance.
          </EmptyState>
        )
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Proforma</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Quotation</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>
                    <Link
                      href={`/proforma-invoices/${p.id}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {p.proformaNumber ?? 'Draft'}
                    </Link>
                  </TableCell>
                  <TableCell>{p.customer.name}</TableCell>
                  <TableCell className="text-sm">{formatDate(p.proformaDate, timeZone)}</TableCell>
                  <TableCell className="text-sm">{p.quotation?.quotationNumber ?? ''}</TableCell>
                  <TableCell>
                    <StatusBadge status={p.status} label={PROFORMA_STATUS_LABELS[p.status]} />
                  </TableCell>
                  <TableCell className="text-right font-medium tabular-nums">
                    {formatMoney(p.grandTotal)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <Pagination basePath="/proforma-invoices" params={filters} meta={list.meta} />
    </div>
  );
}
