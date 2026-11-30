import type { Metadata } from 'next';
import { FileMinus2 } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import { StatusBadge } from '@/components/billing/document-view';
import { EmptyState, PageHeader } from '@/components/crm/page-header';
import { Pagination } from '@/components/crm/pagination';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { NOTE_REASON_LABELS, type GstNote } from '@/lib/billing';
import { formatDate, formatMoney } from '@/lib/format';
import { getSession } from '@/lib/session-data';
import type { Page } from '@/lib/types';

export const metadata: Metadata = { title: 'Credit and debit notes' };

export default function NotesPage({ searchParams }: PageProps<'/tax-invoices/notes'>) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Credit and debit notes"
        description="Corrections to issued tax invoices (GST section 34). Each type has its own number series per financial year."
        back={{ href: '/tax-invoices', label: 'Tax invoices' }}
      />
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <Notes searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Notes({ searchParams }: { searchParams: PageProps<'/tax-invoices/notes'>['searchParams'] }) {
  const params = await searchParams;
  const type = params.type === 'debit' ? 'debit' : 'credit';
  const page = typeof params.page === 'string' ? params.page : undefined;
  const [session, notes] = await Promise.all([
    getSession(),
    api<Page<GstNote>>(`/${type}-notes`, { query: { page, pageSize: 25 } }),
  ]);
  const timeZone = session.organization.timezone;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2">
        <Button asChild variant={type === 'credit' ? 'default' : 'outline'}>
          <Link href="/tax-invoices/notes?type=credit">Credit notes</Link>
        </Button>
        <Button asChild variant={type === 'debit' ? 'default' : 'outline'}>
          <Link href="/tax-invoices/notes?type=debit">Debit notes</Link>
        </Button>
      </div>
      {notes.data.length === 0 ? (
        <EmptyState icon={<FileMinus2 />} title={`No ${type} notes yet`}>
          Raise one from an issued tax invoice.
        </EmptyState>
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Note</TableHead>
                <TableHead>Invoice</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {notes.data.map((note) => (
                <TableRow key={note.id}>
                  <TableCell>
                    <a
                      href={`/pdf/${type}-note/${note.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium text-primary hover:underline"
                    >
                      {note.noteNumber}
                    </a>
                  </TableCell>
                  <TableCell>
                    <Link href={`/tax-invoices/${note.taxInvoice.id}`} className="hover:underline">
                      {note.taxInvoice.invoiceNumber}
                    </Link>
                  </TableCell>
                  <TableCell>{note.customer.name}</TableCell>
                  <TableCell className="text-sm">{formatDate(note.noteDate, timeZone)}</TableCell>
                  <TableCell className="text-sm">{NOTE_REASON_LABELS[note.reason] ?? note.reason}</TableCell>
                  <TableCell>
                    <StatusBadge
                      status={note.status}
                      label={note.status === 'issued' ? 'Issued' : 'Cancelled'}
                    />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(note.grandTotal)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <Pagination basePath="/tax-invoices/notes" params={{ type }} meta={notes.meta} />
    </div>
  );
}
