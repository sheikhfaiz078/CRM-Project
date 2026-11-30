import type { Metadata } from 'next';
import { CalendarCheck2 } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import { EmptyState, PageHeader } from '@/components/crm/page-header';
import { Pagination } from '@/components/crm/pagination';
import { CompleteFollowUpDialog, RescheduleFollowUpDialog } from '@/components/leads/lead-actions';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { CHANNEL_LABELS, formatDateTime, formatPhone, PRIORITY_LABELS } from '@/lib/format';
import { can, getSession } from '@/lib/session-data';
import type { FollowUp, Page } from '@/lib/types';
import { cn } from '@/lib/utils';
import { completeFollowUp, rescheduleFollowUp } from '../leads/actions';

export const metadata: Metadata = { title: 'Follow-ups' };

const VIEWS = [
  { value: 'today', label: 'Today' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'all', label: 'All' },
] as const;
type View = (typeof VIEWS)[number]['value'];

export default function FollowUpsPage({ searchParams }: PageProps<'/follow-ups'>) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Follow-ups"
        description="Calls, visits and meetings due for your leads. Reminders arrive in the bell shortly before each one is due."
      />
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <FollowUpList searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function FollowUpList({ searchParams }: { searchParams: PageProps<'/follow-ups'>['searchParams'] }) {
  const params = await searchParams;
  const view: View = VIEWS.some((v) => v.value === params.view) ? (params.view as View) : 'today';
  const page = typeof params.page === 'string' ? params.page : undefined;
  const session = await getSession();
  const tz = session.organization.timezone;
  const [list, ...counts] = await Promise.all([
    api<Page<FollowUp>>('/follow-ups', {
      query: {
        view,
        page,
        pageSize: 25,
        status: view === 'all' ? undefined : 'pending',
        sort: view === 'all' ? '-dueAt' : 'dueAt',
      },
    }),
    ...(['today', 'overdue', 'upcoming'] as const).map((v) =>
      api<Page<FollowUp>>('/follow-ups', { query: { view: v, pageSize: 1 } }).then((p) => p.meta.total),
    ),
  ]);
  const totals: Partial<Record<View, number>> = { today: counts[0], overdue: counts[1], upcoming: counts[2] };
  const canManage = can(session, 'follow_up.manage');

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Follow-up views" className="flex flex-wrap gap-2">
        {VIEWS.map((v) => (
          <Link
            key={v.value}
            href={v.value === 'today' ? '/follow-ups' : `/follow-ups?view=${v.value}`}
            aria-current={v.value === view ? 'page' : undefined}
            className={cn(
              'inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm',
              v.value === view ? 'border-primary bg-primary/10 font-medium text-primary' : 'hover:bg-muted',
            )}
          >
            {v.label}
            {totals[v.value] !== undefined ? (
              <Badge variant={v.value === 'overdue' && totals.overdue ? 'destructive' : 'secondary'}>
                {totals[v.value]}
              </Badge>
            ) : null}
          </Link>
        ))}
      </nav>

      {list.data.length === 0 ? (
        <EmptyState
          icon={<CalendarCheck2 />}
          title={view === 'overdue' ? 'Nothing overdue' : 'No follow-ups here'}
        >
          Follow-ups are scheduled from a lead&apos;s page.
        </EmptyState>
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Due</TableHead>
                <TableHead>Lead</TableHead>
                <TableHead>Channel</TableHead>
                <TableHead>Assigned to</TableHead>
                <TableHead>Notes</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data.map((f) => (
                <TableRow key={f.id}>
                  <TableCell className="align-top">
                    <span className={cn('text-sm', f.isOverdue && 'font-medium text-destructive')}>
                      {formatDateTime(f.dueAt, tz)}
                    </span>
                    <div className="mt-1 flex gap-1">
                      {f.isOverdue ? <Badge variant="destructive">Overdue</Badge> : null}
                      {f.status !== 'pending' ? (
                        <Badge variant="outline">{f.status === 'done' ? 'Done' : 'Cancelled'}</Badge>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="align-top">
                    {f.lead ? (
                      <>
                        <Link
                          href={`/leads/${f.lead.id}`}
                          className="font-medium text-primary hover:underline"
                        >
                          {f.lead.contactName}
                        </Link>
                        <div className="text-sm text-muted-foreground">
                          {f.lead.leadNumber}
                          {f.lead.mobileE164 ? ` · ${formatPhone(f.lead.mobileE164)}` : ''}
                        </div>
                      </>
                    ) : (
                      f.customer?.name
                    )}
                  </TableCell>
                  <TableCell className="align-top text-sm">
                    {CHANNEL_LABELS[f.channel] ?? f.channel}
                    <div className="text-xs text-muted-foreground">
                      {PRIORITY_LABELS[f.priority]} priority
                    </div>
                  </TableCell>
                  <TableCell className="align-top text-sm">{f.assignedTo.name}</TableCell>
                  <TableCell className="max-w-xs align-top text-sm text-muted-foreground">
                    {f.outcome ?? f.remarks}
                  </TableCell>
                  <TableCell className="align-top text-right">
                    {f.status === 'pending' && canManage ? (
                      <div className="flex justify-end gap-1">
                        <RescheduleFollowUpDialog action={rescheduleFollowUp.bind(null, f.id)} />
                        <CompleteFollowUpDialog action={completeFollowUp.bind(null, f.id)} />
                      </div>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <Pagination
        basePath="/follow-ups"
        params={{ view: view === 'today' ? undefined : view, page }}
        meta={list.meta}
      />
    </div>
  );
}
