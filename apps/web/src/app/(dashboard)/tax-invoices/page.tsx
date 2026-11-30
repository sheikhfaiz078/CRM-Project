import type { Metadata } from 'next';
import { FileMinus2, Plus, Receipt, SearchX } from 'lucide-react';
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
import { INVOICE_STATUS_LABELS, PAYMENT_STATUS_LABELS, type TaxInvoiceDetail } from '@/lib/billing';
import { formatDate, formatMoney } from '@/lib/format';
import { can, getSession } from '@/lib/session-data';
import type { Page } from '@/lib/types';

export const metadata: Metadata = { title: 'Tax invoices' };

const FILTER_KEYS = ['q', 'status', 'paymentStatus', 'overdue', 'from', 'to', 'page'] as const;
type Filters = Partial<Record<(typeof FILTER_KEYS)[number], string>>;

function readFilters(params: Record<string, string | string[] | undefined>): Filters {
  const filters: Filters = {};
  for (const key of FILTER_KEYS) {
    const value = params[key];
    if (typeof value === 'string' && value !== '' && value !== 'all') filters[key] = value;
  }
  return filters;
}

export default function TaxInvoicesPage({ searchParams }: PageProps<'/tax-invoices'>) {
  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={<PageHeader title="Tax invoices" />}>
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
      title="Tax invoices"
      description="GST invoices with gapless numbers per financial year. Issued invoices cannot be changed."
      actions={
        <>
          <Button asChild variant="outline">
            <Link href="/tax-invoices/notes">
              <FileMinus2 data-icon="inline-start" />
              Credit and debit notes
            </Link>
          </Button>
          {can(session, 'invoice.manage') ? (
            <Button asChild>
              <Link href="/tax-invoices/new">
                <Plus data-icon="inline-start" />
                New tax invoice
              </Link>
            </Button>
          ) : null}
        </>
      }
    />
  );
}

async function Results({ searchParams }: { searchParams: PageProps<'/tax-invoices'>['searchParams'] }) {
  const filters = readFilters(await searchParams);
  const [session, list] = await Promise.all([
    getSession(),
    api<Page<TaxInvoiceDetail>>('/tax-invoices', { query: { ...filters, pageSize: 25 } }),
  ]);
  const timeZone = session.organization.timezone;
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent>
          <form method="get" action="/tax-invoices" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="q">Invoice number</Label>
              <Input id="q" name="q" type="search" defaultValue={filters.q} placeholder="INV/26-27/0001" />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="status">Status</Label>
              <FormSelect
                id="status"
                name="status"
                defaultValue={filters.status ?? 'all'}
                options={[
                  { value: 'all', label: 'All' },
                  ...Object.entries(INVOICE_STATUS_LABELS).map(([value, label]) => ({ value, label })),
                ]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="paymentStatus">Payment</Label>
              <FormSelect
                id="paymentStatus"
                name="paymentStatus"
                defaultValue={filters.paymentStatus ?? 'all'}
                options={[
                  { value: 'all', label: 'Any' },
                  ...Object.entries(PAYMENT_STATUS_LABELS).map(([value, label]) => ({ value, label })),
                ]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="overdue">Due</Label>
              <FormSelect
                id="overdue"
                name="overdue"
                defaultValue={filters.overdue ?? 'all'}
                options={[
                  { value: 'all', label: 'Any' },
                  { value: 'true', label: 'Overdue only' },
                ]}
              />
            </div>
            <div className="flex items-end gap-2">
              <Button type="submit" className="flex-1">
                Apply
              </Button>
              <Button asChild variant="ghost">
                <Link href="/tax-invoices">Reset</Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
      {list.data.length === 0 ? (
        Object.keys(filters).length ? (
          <EmptyState icon={<SearchX />} title="No invoices match these filters" />
        ) : (
          <EmptyState icon={<Receipt />} title="No tax invoices yet">
            Create one from an accepted quotation or an issued proforma: the customer and items are copied.
          </EmptyState>
        )
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Invoice</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Due</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Balance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data.map((invoice) => (
                <TableRow key={invoice.id}>
                  <TableCell>
                    <Link
                      href={`/tax-invoices/${invoice.id}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {invoice.invoiceNumber ?? 'Draft'}
                    </Link>
                  </TableCell>
                  <TableCell>{invoice.customer.name}</TableCell>
                  <TableCell className="text-sm">
                    {invoice.invoiceDate ? formatDate(invoice.invoiceDate, timeZone) : ''}
                  </TableCell>
                  <TableCell
                    className={invoice.isOverdue ? 'text-sm font-medium text-destructive' : 'text-sm'}
                  >
                    {invoice.dueDate ? formatDate(invoice.dueDate, timeZone) : ''}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      <StatusBadge status={invoice.status} label={INVOICE_STATUS_LABELS[invoice.status]} />
                      {invoice.status === 'issued' ? (
                        <StatusBadge
                          status={invoice.paymentStatus}
                          label={PAYMENT_STATUS_LABELS[invoice.paymentStatus]}
                        />
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(invoice.grandTotal)}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">
                    {invoice.status === 'issued' ? formatMoney(invoice.balanceDue) : ''}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <Pagination basePath="/tax-invoices" params={filters} meta={list.meta} />
    </div>
  );
}
