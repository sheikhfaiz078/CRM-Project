import type { Metadata } from 'next';
import { FileText, Plus, SearchX } from 'lucide-react';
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
import { QUOTATION_STATUS_LABELS, type QuotationDetail } from '@/lib/billing';
import { formatDate, formatMoney } from '@/lib/format';
import { can, getSession } from '@/lib/session-data';
import type { Page } from '@/lib/types';

export const metadata: Metadata = { title: 'Quotations' };

const FILTER_KEYS = ['q', 'status', 'from', 'to', 'sort', 'page'] as const;
type Filters = Partial<Record<(typeof FILTER_KEYS)[number], string>>;

function readFilters(params: Record<string, string | string[] | undefined>): Filters {
  const filters: Filters = {};
  for (const key of FILTER_KEYS) {
    const value = params[key];
    if (typeof value === 'string' && value !== '' && value !== 'all') filters[key] = value;
  }
  return filters;
}

export default function QuotationsPage({ searchParams }: PageProps<'/quotations'>) {
  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={<PageHeader title="Quotations" />}>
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
      title="Quotations"
      description="Priced offers with GST, sent as branded PDFs and converted to invoices."
      actions={
        can(session, 'quotation.manage') ? (
          <Button asChild>
            <Link href="/quotations/new">
              <Plus data-icon="inline-start" />
              New quotation
            </Link>
          </Button>
        ) : null
      }
    />
  );
}

async function Results({ searchParams }: { searchParams: PageProps<'/quotations'>['searchParams'] }) {
  const filters = readFilters(await searchParams);
  const [session, quotations] = await Promise.all([
    getSession(),
    api<Page<QuotationDetail>>('/quotations', { query: { ...filters, pageSize: 25 } }),
  ]);
  const timeZone = session.organization.timezone;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent>
          <form method="get" action="/quotations" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="q">Quotation number</Label>
              <Input id="q" name="q" type="search" defaultValue={filters.q} placeholder="QT/26-27/0001" />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="status">Status</Label>
              <FormSelect
                id="status"
                name="status"
                defaultValue={filters.status ?? 'all'}
                options={[
                  { value: 'all', label: 'All statuses' },
                  { value: 'draft,sent', label: 'Open (draft or sent)' },
                  ...Object.entries(QUOTATION_STATUS_LABELS).map(([value, label]) => ({ value, label })),
                ]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="from">Date from</Label>
              <Input id="from" name="from" type="date" defaultValue={filters.from} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="to">Date to</Label>
              <Input id="to" name="to" type="date" defaultValue={filters.to} />
            </div>
            <div className="flex items-end gap-2 lg:col-start-5">
              <Button type="submit" className="flex-1">
                Apply
              </Button>
              <Button asChild variant="ghost">
                <Link href="/quotations">Reset</Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {quotations.data.length === 0 ? (
        Object.keys(filters).length ? (
          <EmptyState icon={<SearchX />} title="No quotations match these filters" />
        ) : (
          <EmptyState icon={<FileText />} title="No quotations yet">
            Create a quotation from a lead or customer. Taxes are calculated for you.
          </EmptyState>
        )
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Quotation</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Valid until</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Owner</TableHead>
                <TableHead className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {quotations.data.map((q) => (
                <TableRow key={q.id}>
                  <TableCell>
                    <Link href={`/quotations/${q.id}`} className="font-medium text-primary hover:underline">
                      {q.quotationNumber}
                    </Link>
                    {q.revision ? (
                      <span className="ml-1 text-xs text-muted-foreground">R{q.revision}</span>
                    ) : null}
                  </TableCell>
                  <TableCell>{q.customer.name}</TableCell>
                  <TableCell className="text-sm">{formatDate(q.quotationDate, timeZone)}</TableCell>
                  <TableCell className="text-sm">{formatDate(q.validUntil, timeZone)}</TableCell>
                  <TableCell>
                    <StatusBadge status={q.status} label={QUOTATION_STATUS_LABELS[q.status]} />
                  </TableCell>
                  <TableCell className="text-sm">{q.owner?.name ?? ''}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">
                    {formatMoney(q.grandTotal)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <Pagination basePath="/quotations" params={filters} meta={quotations.meta} />
    </div>
  );
}
