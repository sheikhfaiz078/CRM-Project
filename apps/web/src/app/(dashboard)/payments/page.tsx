import type { Metadata } from 'next';
import { Wallet } from 'lucide-react';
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
import { PAYMENT_METHOD_LABELS } from '@/lib/billing';
import { formatDate, formatMoney } from '@/lib/format';
import { getSession } from '@/lib/session-data';
import type { Page } from '@/lib/types';

export const metadata: Metadata = { title: 'Payments' };

interface PaymentRow {
  id: string;
  receiptNumber: string;
  paidOn: string;
  amount: string;
  method: string;
  reference: string | null;
  status: 'received' | 'void';
  customer: { id: string; name: string };
  taxInvoice: { id: string; invoiceNumber: string | null } | null;
  proformaInvoice: { id: string; proformaNumber: string | null } | null;
}

const FILTER_KEYS = ['method', 'status', 'from', 'to', 'page'] as const;

export default function PaymentsPage({ searchParams }: PageProps<'/payments'>) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Payments"
        description="Receipts against tax invoices and advances against proforma invoices. Record payments from the invoice."
      />
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <Payments searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Payments({ searchParams }: { searchParams: PageProps<'/payments'>['searchParams'] }) {
  const params = await searchParams;
  const filters: Record<string, string> = {};
  for (const key of FILTER_KEYS) {
    const value = params[key];
    if (typeof value === 'string' && value !== '' && value !== 'all') filters[key] = value;
  }
  const [session, payments] = await Promise.all([
    getSession(),
    api<Page<PaymentRow>>('/payments', { query: { ...filters, pageSize: 25 } }),
  ]);
  const timeZone = session.organization.timezone;
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent>
          <form method="get" action="/payments" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="method">Method</Label>
              <FormSelect
                id="method"
                name="method"
                defaultValue={filters.method ?? 'all'}
                options={[
                  { value: 'all', label: 'Any method' },
                  ...Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => ({ value, label })),
                ]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="status">Status</Label>
              <FormSelect
                id="status"
                name="status"
                defaultValue={filters.status ?? 'all'}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'received', label: 'Received' },
                  { value: 'void', label: 'Void' },
                ]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="from">From</Label>
              <Input id="from" name="from" type="date" defaultValue={filters.from} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="to">To</Label>
              <Input id="to" name="to" type="date" defaultValue={filters.to} />
            </div>
            <div className="flex items-end gap-2">
              <Button type="submit" className="flex-1">
                Apply
              </Button>
              <Button asChild variant="ghost">
                <Link href="/payments">Reset</Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
      {payments.data.length === 0 ? (
        <EmptyState icon={<Wallet />} title="No payments recorded">
          Record a payment from an issued tax invoice, or an advance from an issued proforma invoice.
        </EmptyState>
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Receipt</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Against</TableHead>
                <TableHead>Method</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payments.data.map((payment) => (
                <TableRow key={payment.id}>
                  <TableCell className="font-medium">{payment.receiptNumber}</TableCell>
                  <TableCell className="text-sm">{formatDate(payment.paidOn, timeZone)}</TableCell>
                  <TableCell>{payment.customer.name}</TableCell>
                  <TableCell className="text-sm">
                    {payment.taxInvoice ? (
                      <Link
                        href={`/tax-invoices/${payment.taxInvoice.id}`}
                        className="text-primary hover:underline"
                      >
                        {payment.taxInvoice.invoiceNumber}
                      </Link>
                    ) : payment.proformaInvoice ? (
                      <Link
                        href={`/proforma-invoices/${payment.proformaInvoice.id}`}
                        className="text-primary hover:underline"
                      >
                        {payment.proformaInvoice.proformaNumber} (advance)
                      </Link>
                    ) : (
                      'On account'
                    )}
                  </TableCell>
                  <TableCell className="text-sm">
                    {PAYMENT_METHOD_LABELS[payment.method] ?? payment.method}
                    {payment.reference ? (
                      <span className="block text-xs text-muted-foreground">{payment.reference}</span>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    <StatusBadge
                      status={payment.status === 'void' ? 'cancelled' : 'paid'}
                      label={payment.status === 'void' ? 'Void' : 'Received'}
                    />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(payment.amount)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <Pagination basePath="/payments" params={filters} meta={payments.meta} />
    </div>
  );
}
