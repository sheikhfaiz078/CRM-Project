import type { Metadata } from 'next';
import { List } from 'lucide-react';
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
import { RetryButton } from '@/components/whatsapp/inbox-controls';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import {
  deliveryTone,
  MESSAGE_STATUS_LABELS,
  messagePreview,
  type LogMessage,
  type MessageStatus,
} from '@/lib/messaging';
import { can, getSession } from '@/lib/session-data';
import type { Page } from '@/lib/types';

export const metadata: Metadata = { title: 'WhatsApp message log' };

const FILTER_KEYS = ['status', 'direction', 'page'] as const;

export default function MessageLogPage({ searchParams }: PageProps<'/whatsapp/messages'>) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: '/whatsapp', label: 'WhatsApp' }}
        title="Message log"
        description="Every WhatsApp message you can see, with Meta's delivery status, automatic retries and errors."
      />
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <Log searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Log({ searchParams }: { searchParams: PageProps<'/whatsapp/messages'>['searchParams'] }) {
  const params = await searchParams;
  const filters: Record<string, string> = {};
  for (const key of FILTER_KEYS) {
    const value = params[key];
    if (typeof value === 'string' && value !== '' && value !== 'all') filters[key] = value;
  }
  const session = await getSession();
  if (!can(session, 'whatsapp.read')) {
    return <p className="text-sm text-muted-foreground">You do not have access to WhatsApp messages.</p>;
  }
  const log = await api<Page<LogMessage>>('/whatsapp/messages', { query: { ...filters, pageSize: 50 } });
  const timeZone = session.organization.timezone;
  const canSend = can(session, 'whatsapp.send');
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent>
          <form method="get" action="/whatsapp/messages" className="grid gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="status">Status</Label>
              <FormSelect
                id="status"
                name="status"
                defaultValue={filters.status ?? 'all'}
                options={[
                  { value: 'all', label: 'Any status' },
                  ...Object.entries(MESSAGE_STATUS_LABELS).map(([value, label]) => ({ value, label })),
                ]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="direction">Direction</Label>
              <FormSelect
                id="direction"
                name="direction"
                defaultValue={filters.direction ?? 'all'}
                options={[
                  { value: 'all', label: 'Both' },
                  { value: 'outbound', label: 'Sent by us' },
                  { value: 'inbound', label: 'From customers' },
                ]}
              />
            </div>
            <div className="flex items-end gap-2">
              <Button type="submit" className="flex-1">
                Apply
              </Button>
              <Button asChild variant="ghost">
                <Link href="/whatsapp/messages">Reset</Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
      {log.data.length === 0 ? (
        <EmptyState icon={<List />} title="No messages">
          Messages sent and received on WhatsApp are listed here.
        </EmptyState>
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Time</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead>Message</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>By</TableHead>
                <TableHead className="text-right">Attempts</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {log.data.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="text-sm whitespace-nowrap">
                    {formatDateTime(
                      m.direction === 'inbound' ? (m.statusAt ?? m.createdAt) : m.createdAt,
                      timeZone,
                    )}
                  </TableCell>
                  <TableCell>
                    <Link href={`/whatsapp?c=${m.conversation.id}`} className="text-primary hover:underline">
                      {m.conversation.customer?.companyName ??
                        m.conversation.contactName ??
                        `+${m.conversation.contactWaId}`}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {m.direction === 'outbound' ? 'Sent by us' : 'From customer'}
                      {m.conversation.lead ? ` · ${m.conversation.lead.leadNumber}` : ''}
                    </span>
                  </TableCell>
                  <TableCell className="max-w-80">
                    <span className="line-clamp-2 text-sm">{messagePreview(m)}</span>
                    {m.errorMessage && ['failed', 'queued'].includes(m.status) ? (
                      <span className="block text-xs text-destructive">
                        {m.errorCode ? `${m.errorCode}: ` : ''}
                        {m.errorMessage}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col items-start gap-1">
                      <Badge variant={deliveryTone(m.status)}>
                        {MESSAGE_STATUS_LABELS[m.status as MessageStatus]}
                      </Badge>
                      {m.status === 'queued' && m.nextAttemptAt ? (
                        <span className="text-xs text-muted-foreground">
                          next {formatDateTime(m.nextAttemptAt, timeZone)}
                        </span>
                      ) : null}
                      {m.status === 'failed' && canSend && m.direction === 'outbound' ? (
                        <RetryButton messageId={m.id} />
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="text-sm">
                    {m.sentBy?.name ?? (m.direction === 'outbound' ? 'System' : '')}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {m.direction === 'outbound' ? m.attempts : ''}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <Pagination basePath="/whatsapp/messages" params={filters} meta={log.meta} />
    </div>
  );
}
