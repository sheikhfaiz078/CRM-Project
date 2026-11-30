import { Pencil } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { PageHeader } from '@/components/crm/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { formatDate, formatDateTime, formatMoney, STATUS_LABELS } from '@/lib/format';
import { can, getSession } from '@/lib/session-data';
import type { ExecutivesResult, FollowUp, Lead, LeadTransfer, Page, Session } from '@/lib/types';
import { periodPresets } from '../periods';

export const metadata: Metadata = { title: 'Sales Executive' };

const OPEN_STATUSES = 'new,assigned,contacted,interested,follow_up,quotation_sent,negotiation';

export default function ExecutivePage({ params, searchParams }: PageProps<'/executives/[id]'>) {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col gap-6">
          <PageHeader
            kicker="Sales Executives"
            title="Executive"
            back={{ href: '/executives', label: 'Sales Executives' }}
          />
          <Skeleton className="h-96 w-full" />
        </div>
      }
    >
      <Executive params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Executive({
  params,
  searchParams,
}: {
  params: PageProps<'/executives/[id]'>['params'];
  searchParams: PageProps<'/executives/[id]'>['searchParams'];
}) {
  const [{ id }, query, session] = await Promise.all([params, searchParams, getSession()]);
  const from = typeof query.from === 'string' && query.from ? query.from : undefined;
  const to = typeof query.to === 'string' && query.to ? query.to : undefined;
  // The API returns only executives the viewer may see; anyone else is "not found".
  const result = await api<ExecutivesResult>('/executives', { query: { userId: id, from, to } });
  const row = result.data[0];
  if (!row) notFound();
  const timeZone = session.organization.timezone;

  const tiles: [string, string][] = [
    ['Open leads now', String(row.openLeads)],
    ['Leads assigned', String(row.leadsAssigned)],
    ['New leads', String(row.newLeads)],
    ['Contacted', String(row.contacted)],
    ['Follow-ups done', String(row.followUpsDone)],
    [
      'Follow-ups pending',
      `${row.followUpsPending}${row.followUpsOverdue ? ` (${row.followUpsOverdue} overdue)` : ''}`,
    ],
    ['Quotations sent', `${row.quotationsSent} · ${formatMoney(row.quotationValue)}`],
    ['Won', String(row.won)],
    ['Lost', String(row.lost)],
    ['Sales (issued invoices)', formatMoney(row.totalSales)],
    ['Conversion', row.conversionPercent === null ? 'No leads assigned' : `${row.conversionPercent}%`],
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker="Sales Executives"
        title={row.name}
        back={{ href: '/executives', label: 'Sales Executives' }}
        description={[row.designation, row.employeeId, row.email].filter(Boolean).join(' · ')}
        actions={
          can(session, 'user.manage') ? (
            <Button asChild variant="outline">
              <Link href={`/users/${row.id}`}>
                <Pencil data-icon="inline-start" />
                Edit profile
              </Link>
            </Button>
          ) : null
        }
      />

      <Card>
        <CardHeader>
          <CardTitle className="font-bold">Profile</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            {[
              ['Employee ID', row.employeeId],
              ['Designation', row.designation],
              ['Department', row.department],
              ['Territory', row.territory],
              ['Reports to', row.managerName],
              ['Joining date', row.joiningDate ? formatDate(row.joiningDate, 'UTC') : null],
              ['E-mail', row.email],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="mt-1">{value ?? 'Not set'}</dd>
              </div>
            ))}
            <div>
              <dt className="text-muted-foreground">Status</dt>
              <dd className="mt-1">
                {row.status === 'active' ? (
                  <Badge>Active</Badge>
                ) : (
                  <Badge variant="secondary">Inactive</Badge>
                )}
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="font-bold">Performance</CardTitle>
          <CardDescription>
            {formatDate(result.from, 'UTC')} to {formatDate(result.to, 'UTC')}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-2">
            {periodPresets(timeZone).map((preset) => {
              const active = result.from === preset.from && result.to === preset.to;
              return (
                <Button key={preset.label} asChild size="sm" variant={active ? 'default' : 'outline'}>
                  <Link
                    href={`/executives/${row.id}?from=${preset.from}&to=${preset.to}`}
                    aria-current={active ? 'page' : undefined}
                  >
                    {preset.label}
                  </Link>
                </Button>
              );
            })}
            <form method="get" className="flex flex-wrap items-end gap-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="from">From</Label>
                <Input id="from" name="from" type="date" defaultValue={result.from} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="to">To</Label>
                <Input id="to" name="to" type="date" defaultValue={result.to} />
              </div>
              <Button type="submit" variant="outline" size="sm">
                Apply
              </Button>
            </form>
          </div>
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {tiles.map(([label, value]) => (
              <div key={label} className="rounded-xl border bg-card px-4 py-3">
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="title-display mt-1 text-xl tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Suspense fallback={<Skeleton className="h-64 w-full" />}>
          <OpenLeads userId={row.id} session={session} />
        </Suspense>
        <Suspense fallback={<Skeleton className="h-64 w-full" />}>
          <PendingFollowUps userId={row.id} session={session} />
        </Suspense>
      </div>
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <Transfers userId={row.id} session={session} timeZone={timeZone} />
      </Suspense>
    </div>
  );
}

async function OpenLeads({ userId, session }: { userId: string; session: Session }) {
  if (!can(session, 'lead.read')) return null;
  const leads = await api<Page<Lead>>('/leads', {
    query: { assignedToId: userId, status: OPEN_STATUSES, pageSize: 10, sort: '-createdAt' },
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-bold">Open leads</CardTitle>
        <CardDescription>{leads.meta.total} assigned and not closed</CardDescription>
      </CardHeader>
      <CardContent>
        {leads.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">No open leads.</p>
        ) : (
          <ul className="divide-y">
            {leads.data.map((lead) => (
              <li key={lead.id} className="flex items-center justify-between gap-3 py-2">
                <Link href={`/leads/${lead.id}`} className="min-w-0 hover:underline">
                  <span className="font-medium">{lead.contactName}</span>
                  <span className="block text-xs text-muted-foreground">
                    {lead.leadNumber}
                    {lead.companyName ? ` · ${lead.companyName}` : ''}
                  </span>
                </Link>
                <Badge variant="outline">{STATUS_LABELS[lead.status] ?? lead.status}</Badge>
              </li>
            ))}
          </ul>
        )}
        {leads.meta.total > leads.data.length ? (
          <Button asChild variant="link" className="mt-2 px-0">
            <Link href={`/leads?assignedToId=${userId}`}>All their leads</Link>
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

async function PendingFollowUps({ userId, session }: { userId: string; session: Session }) {
  if (!can(session, 'follow_up.read')) return null;
  const followUps = await api<Page<FollowUp>>('/follow-ups', {
    query: { assignedToId: userId, status: 'pending', pageSize: 10, sort: 'dueAt' },
  });
  const timeZone = session.organization.timezone;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-bold">Pending follow-ups</CardTitle>
        <CardDescription>{followUps.meta.total} to do</CardDescription>
      </CardHeader>
      <CardContent>
        {followUps.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing pending.</p>
        ) : (
          <ul className="divide-y">
            {followUps.data.map((followUp) => (
              <li key={followUp.id} className="flex items-center justify-between gap-3 py-2">
                {followUp.lead ? (
                  <Link href={`/leads/${followUp.lead.id}`} className="min-w-0 hover:underline">
                    <span className="font-medium">{followUp.lead.contactName}</span>
                    <span className="block text-xs text-muted-foreground">{followUp.lead.leadNumber}</span>
                  </Link>
                ) : (
                  <span className="min-w-0 font-medium">{followUp.remarks ?? 'Customer follow-up'}</span>
                )}
                <span className={followUp.isOverdue ? 'text-sm font-semibold text-destructive' : 'text-sm'}>
                  {formatDateTime(followUp.dueAt, timeZone)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

async function Transfers({
  userId,
  session,
  timeZone,
}: {
  userId: string;
  session: Session;
  timeZone: string;
}) {
  if (!can(session, 'lead.read')) return null;
  const transfers = await api<Page<LeadTransfer>>('/lead-transfers', { query: { userId, pageSize: 10 } });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-bold">Lead transfers</CardTitle>
        <CardDescription>Leads moved to or from this executive</CardDescription>
      </CardHeader>
      <CardContent>
        {transfers.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">No transfers.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Lead</TableHead>
                <TableHead>From</TableHead>
                <TableHead>To</TableHead>
                <TableHead>Reason</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {transfers.data.map((transfer) => (
                <TableRow key={transfer.id}>
                  <TableCell className="whitespace-nowrap text-sm">
                    {formatDateTime(transfer.createdAt, timeZone)}
                  </TableCell>
                  <TableCell>
                    {transfer.lead ? (
                      <Link href={`/leads/${transfer.lead.id}`} className="hover:underline">
                        {transfer.lead.leadNumber}
                      </Link>
                    ) : null}
                  </TableCell>
                  <TableCell>{transfer.fromUser?.name ?? 'Unassigned'}</TableCell>
                  <TableCell>{transfer.toUser.name}</TableCell>
                  <TableCell className="text-sm">{transfer.reason}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
