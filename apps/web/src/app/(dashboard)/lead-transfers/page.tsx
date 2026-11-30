import { ArrowRightLeft, History, SearchX } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { bulkTransferLeads } from '@/app/(dashboard)/leads/actions';
import { FormSelect } from '@/components/crm/form';
import { EmptyState, PageHeader } from '@/components/crm/page-header';
import { Pagination } from '@/components/crm/pagination';
import { TransferBoard, type TransferRow } from '@/components/leads/transfer-board';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { formatDate, formatDateTime, SOURCE_LABELS, STATUS_LABELS } from '@/lib/format';
import { can, getSession } from '@/lib/session-data';
import type { Lead, LeadTransfer, Member, Page, Session } from '@/lib/types';

export const metadata: Metadata = { title: 'Lead Transfer' };

const OPEN_STATUSES = 'new,assigned,contacted,interested,follow_up,quotation_sent,negotiation';
const LEAD_FILTERS = ['q', 'assignedToId', 'status', 'source', 'createdFrom', 'createdTo', 'page'] as const;
const HISTORY_FILTERS = ['q', 'userId', 'from', 'to', 'page'] as const;

type Params = Awaited<PageProps<'/lead-transfers'>['searchParams']>;

function pick(params: Params, keys: readonly string[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key of keys) {
    const value = params[key];
    if (typeof value === 'string' && value !== '' && value !== 'all') result[key] = value;
  }
  return result;
}

export default function LeadTransfersPage({ searchParams }: PageProps<'/lead-transfers'>) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker="Sales & CRM"
        title="Lead Transfer"
        description="Move leads between executives with a reason. Each lead keeps its activities, follow-ups, quotations and full ownership history."
      />
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <LeadTransfers searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function LeadTransfers({
  searchParams,
}: {
  searchParams: PageProps<'/lead-transfers'>['searchParams'];
}) {
  const [params, session] = await Promise.all([searchParams, getSession()]);
  const canTransfer = can(session, 'lead.transfer');
  const view = !canTransfer || params.view === 'history' ? 'history' : 'transfer';
  const executives = can(session, 'user.read')
    ? (
        await api<Page<Member>>('/users', {
          query: { permission: 'lead.receive', status: 'active', pageSize: 100 },
        })
      ).data.map((member) => ({ value: member.id, label: member.name }))
    : [];

  return (
    <div className="flex flex-col gap-4">
      {canTransfer ? (
        <nav aria-label="Lead transfer views" className="flex gap-2">
          <Button asChild size="sm" variant={view === 'transfer' ? 'default' : 'outline'}>
            <Link href="/lead-transfers" aria-current={view === 'transfer' ? 'page' : undefined}>
              <ArrowRightLeft data-icon="inline-start" />
              Transfer leads
            </Link>
          </Button>
          <Button asChild size="sm" variant={view === 'history' ? 'default' : 'outline'}>
            <Link href="/lead-transfers?view=history" aria-current={view === 'history' ? 'page' : undefined}>
              <History data-icon="inline-start" />
              Transfer history
            </Link>
          </Button>
        </nav>
      ) : null}
      {view === 'transfer' ? (
        <TransferView params={params} session={session} executives={executives} />
      ) : (
        <HistoryView params={params} session={session} executives={executives} />
      )}
    </div>
  );
}

async function TransferView({
  params,
  session,
  executives,
}: {
  params: Params;
  session: Session;
  executives: { value: string; label: string }[];
}) {
  const filters = pick(params, LEAD_FILTERS);
  const status = filters.status ?? OPEN_STATUSES;
  const leads = await api<Page<Lead>>('/leads', {
    query: { ...filters, status, pageSize: 50, sort: '-createdAt' },
  });
  const timeZone = session.organization.timezone;
  const rows: TransferRow[] = leads.data.map((lead) => ({
    id: lead.id,
    leadNumber: lead.leadNumber,
    contactName: lead.contactName,
    companyName: lead.companyName,
    status: lead.status,
    source: lead.source,
    campaign: lead.qrCode?.campaign.name ?? null,
    assignedTo: lead.assignedTo,
    enquiryDate: formatDate(lead.createdAt, timeZone),
  }));

  return (
    <>
      <Card>
        <CardContent>
          <form method="get" action="/lead-transfers" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="q">Search</Label>
              <Input
                id="q"
                name="q"
                type="search"
                defaultValue={filters.q}
                placeholder="Lead number, name, company or phone"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="assignedToId">Executive</Label>
              <FormSelect
                id="assignedToId"
                name="assignedToId"
                defaultValue={filters.assignedToId ?? 'all'}
                options={[{ value: 'all', label: 'Any executive' }, ...executives]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="status">Status</Label>
              <FormSelect
                id="status"
                name="status"
                defaultValue={filters.status ?? OPEN_STATUSES}
                options={[
                  { value: OPEN_STATUSES, label: 'All open' },
                  ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label })),
                ]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="source">Source</Label>
              <FormSelect
                id="source"
                name="source"
                defaultValue={filters.source ?? 'all'}
                options={[
                  { value: 'all', label: 'Any source' },
                  ...Object.entries(SOURCE_LABELS).map(([value, label]) => ({ value, label })),
                ]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="createdFrom">Enquiry from</Label>
              <Input id="createdFrom" name="createdFrom" type="date" defaultValue={filters.createdFrom} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="createdTo">Enquiry to</Label>
              <Input id="createdTo" name="createdTo" type="date" defaultValue={filters.createdTo} />
            </div>
            <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-5">
              <Button type="submit">Apply filters</Button>
              <Button asChild variant="ghost">
                <Link href="/lead-transfers">Reset</Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
      {rows.length === 0 ? (
        <EmptyState icon={<SearchX />} title="No leads match these filters">
          Try another executive, status or date range.
        </EmptyState>
      ) : (
        <TransferBoard rows={rows} executives={executives} action={bulkTransferLeads} />
      )}
      <Pagination basePath="/lead-transfers" params={filters} meta={leads.meta} />
    </>
  );
}

async function HistoryView({
  params,
  session,
  executives,
}: {
  params: Params;
  session: Session;
  executives: { value: string; label: string }[];
}) {
  const filters = pick(params, HISTORY_FILTERS);
  const history = await api<Page<LeadTransfer>>('/lead-transfers', { query: { ...filters, pageSize: 25 } });
  const timeZone = session.organization.timezone;

  return (
    <>
      <Card>
        <CardContent>
          <form method="get" action="/lead-transfers" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <input type="hidden" name="view" value="history" />
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="hq">Search</Label>
              <Input
                id="hq"
                name="q"
                type="search"
                defaultValue={filters.q}
                placeholder="Lead number, contact or company"
              />
            </div>
            {executives.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="userId">Executive</Label>
                <FormSelect
                  id="userId"
                  name="userId"
                  defaultValue={filters.userId ?? 'all'}
                  options={[{ value: 'all', label: 'Any executive' }, ...executives]}
                />
              </div>
            ) : null}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="from">From</Label>
              <Input id="from" name="from" type="date" defaultValue={filters.from} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="to">To</Label>
              <Input id="to" name="to" type="date" defaultValue={filters.to} />
            </div>
            <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-5">
              <Button type="submit">Apply filters</Button>
              <Button asChild variant="ghost">
                <Link href="/lead-transfers?view=history">Reset</Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
      {history.data.length === 0 ? (
        <EmptyState icon={<History />} title="No transfers recorded">
          Transfers appear here with their reason, remarks and who made them.
        </EmptyState>
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date and time</TableHead>
                <TableHead>Lead</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>From</TableHead>
                <TableHead>To</TableHead>
                <TableHead>Reason and remarks</TableHead>
                <TableHead>Transferred by</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {history.data.map((transfer) => (
                <TableRow key={transfer.id}>
                  <TableCell className="align-top text-sm whitespace-nowrap">
                    {formatDateTime(transfer.createdAt, timeZone)}
                  </TableCell>
                  <TableCell className="align-top">
                    {transfer.lead ? (
                      <Link
                        href={`/leads/${transfer.lead.id}`}
                        className="font-medium text-brand-text hover:underline"
                      >
                        {transfer.lead.leadNumber}
                      </Link>
                    ) : null}
                  </TableCell>
                  <TableCell className="align-top">
                    <div className="font-medium">{transfer.lead?.contactName}</div>
                    {transfer.lead?.companyName ? (
                      <div className="text-sm text-muted-foreground">{transfer.lead.companyName}</div>
                    ) : null}
                  </TableCell>
                  <TableCell className="align-top">{transfer.fromUser?.name ?? 'Unassigned'}</TableCell>
                  <TableCell className="align-top font-medium">{transfer.toUser.name}</TableCell>
                  <TableCell className="max-w-xs align-top text-sm">
                    <p>{transfer.reason}</p>
                    {transfer.remarks ? (
                      <p className="mt-1 text-muted-foreground">{transfer.remarks}</p>
                    ) : null}
                  </TableCell>
                  <TableCell className="align-top text-sm">{transfer.transferredBy.name}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <Pagination basePath="/lead-transfers" params={{ ...filters, view: 'history' }} meta={history.meta} />
    </>
  );
}
