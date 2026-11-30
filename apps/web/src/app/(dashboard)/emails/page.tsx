import type { Metadata } from 'next';
import { Mail } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import { FormSelect } from '@/components/crm/form';
import { EmptyState, PageHeader } from '@/components/crm/page-header';
import { Pagination } from '@/components/crm/pagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import {
  deliveryTone,
  EMAIL_STATUS_LABELS,
  EMAIL_TEMPLATE_LABELS,
  type EmailLogEntry,
} from '@/lib/messaging';
import { can, getSession } from '@/lib/session-data';
import type { Page } from '@/lib/types';

export const metadata: Metadata = { title: 'E-mail log' };

const FILTER_KEYS = ['status', 'page'] as const;

export default function EmailLogPage({ searchParams }: PageProps<'/emails'>) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="E-mail log"
        description="E-mails sent through Amazon SES and what happened to them: delivered, delayed, bounced or marked as spam."
      />
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <Log searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Log({ searchParams }: { searchParams: PageProps<'/emails'>['searchParams'] }) {
  const params = await searchParams;
  const filters: Record<string, string> = {};
  for (const key of FILTER_KEYS) {
    const value = params[key];
    if (typeof value === 'string' && value !== '' && value !== 'all') filters[key] = value;
  }
  const session = await getSession();
  if (!can(session, 'email.read')) {
    return <p className="text-sm text-muted-foreground">You do not have access to the e-mail log.</p>;
  }
  const log = await api<Page<EmailLogEntry>>('/emails', { query: { ...filters, pageSize: 50 } });
  const timeZone = session.organization.timezone;
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent>
          <form method="get" action="/emails" className="grid gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="status">Status</Label>
              <FormSelect
                id="status"
                name="status"
                defaultValue={filters.status ?? 'all'}
                options={[
                  { value: 'all', label: 'Any status' },
                  ...Object.entries(EMAIL_STATUS_LABELS).map(([value, label]) => ({ value, label })),
                ]}
              />
            </div>
            <div className="flex items-end gap-2">
              <Button type="submit" className="flex-1">
                Apply
              </Button>
              <Button asChild variant="ghost">
                <Link href="/emails">Reset</Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
      {log.data.length === 0 ? (
        <EmptyState icon={<Mail />} title="No e-mails">
          Quotations, invoices and reminders sent by e-mail are listed here with their delivery status.
        </EmptyState>
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Time</TableHead>
                <TableHead>To</TableHead>
                <TableHead>Subject</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>By</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {log.data.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="text-sm whitespace-nowrap">
                    {formatDateTime(e.createdAt, timeZone)}
                  </TableCell>
                  <TableCell className="max-w-56 truncate text-sm">{e.toAddresses.join(', ')}</TableCell>
                  <TableCell className="max-w-96">
                    <Link href={`/emails/${e.id}`} className="line-clamp-1 text-primary hover:underline">
                      {e.subject}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {EMAIL_TEMPLATE_LABELS[e.template] ?? e.template}
                    </span>
                  </TableCell>
                  <TableCell>
                    <Badge variant={deliveryTone(e.status)}>{EMAIL_STATUS_LABELS[e.status]}</Badge>
                    {e.statusDetail || e.error ? (
                      <span className="block max-w-64 truncate text-xs text-muted-foreground">
                        {e.error ?? e.statusDetail}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-sm">{e.sentBy?.name}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <Pagination basePath="/emails" params={filters} meta={log.meta} />
    </div>
  );
}
