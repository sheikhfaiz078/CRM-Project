import type { Metadata } from 'next';
import { Download, Plus, SearchX, Target } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import { LeadStatusBadge, PriorityBadge, SourceBadge } from '@/components/crm/badges';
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
import {
  formatDate,
  formatDateTime,
  formatPhone,
  PRIORITY_LABELS,
  SOURCE_LABELS,
  STATUS_LABELS,
} from '@/lib/format';
import { can, getSession } from '@/lib/session-data';
import type { Campaign, Lead, Member, Page } from '@/lib/types';

export const metadata: Metadata = { title: 'Leads' };

const FILTER_KEYS = [
  'q',
  'status',
  'priority',
  'source',
  'assignedToId',
  'qrCampaignId',
  'createdFrom',
  'createdTo',
  'sort',
  'page',
] as const;
type Filters = Partial<Record<(typeof FILTER_KEYS)[number], string>>;

const SORTS = [
  { value: '-createdAt', label: 'Newest first' },
  { value: 'createdAt', label: 'Oldest first' },
  { value: 'nextFollowUpAt', label: 'Next follow-up' },
  { value: 'contactName', label: 'Contact name' },
  { value: '-updatedAt', label: 'Recently updated' },
];

function readFilters(params: Record<string, string | string[] | undefined>): Filters {
  const filters: Filters = {};
  for (const key of FILTER_KEYS) {
    const value = params[key];
    if (typeof value === 'string' && value !== '' && value !== 'all') filters[key] = value;
  }
  return filters;
}

export default function LeadsPage({ searchParams }: PageProps<'/leads'>) {
  return (
    <div className="flex flex-col gap-6">
      <Suspense
        fallback={<PageHeader title="Leads" description="Every enquiry and opportunity in one place." />}
      >
        <LeadsHeader searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<LeadsSkeleton />}>
        <LeadsResults searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function LeadsHeader({ searchParams }: { searchParams: PageProps<'/leads'>['searchParams'] }) {
  const [session, filters] = await Promise.all([getSession(), searchParams.then(readFilters)]);
  const exportQuery = new URLSearchParams(
    Object.entries(filters).filter(([key]) => key !== 'page') as [string, string][],
  );
  return (
    <PageHeader
      title="Leads"
      description="Every enquiry and opportunity in one place."
      actions={
        <>
          {can(session, 'lead.export') ? (
            <Button asChild variant="outline">
              <a href={`/leads/export?${exportQuery.toString()}`} download>
                <Download data-icon="inline-start" />
                Export CSV
              </a>
            </Button>
          ) : null}
          {can(session, 'lead.create') ? (
            <Button asChild>
              <Link href="/leads/new">
                <Plus data-icon="inline-start" />
                New lead
              </Link>
            </Button>
          ) : null}
        </>
      }
    />
  );
}

async function LeadsResults({ searchParams }: { searchParams: PageProps<'/leads'>['searchParams'] }) {
  const filters = readFilters(await searchParams);
  const session = await getSession();
  const unassigned = filters.assignedToId === 'unassigned';
  const [leads, executives, campaigns] = await Promise.all([
    api<Page<Lead>>('/leads', {
      query: {
        ...filters,
        assignedToId: unassigned ? undefined : filters.assignedToId,
        unassigned: unassigned ? 'true' : undefined,
        pageSize: 25,
      },
    }),
    can(session, 'user.read')
      ? api<Page<Member>>('/users', {
          query: { permission: 'lead.receive', pageSize: 100, status: 'active' },
        })
      : Promise.resolve(null),
    can(session, 'qr.read')
      ? api<Page<Campaign>>('/qr-campaigns', { query: { pageSize: 100 } })
      : Promise.resolve(null),
  ]);
  const timeZone = session.organization.timezone;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent>
          <form method="get" action="/leads" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="q">Search</Label>
              <Input
                id="q"
                name="q"
                type="search"
                defaultValue={filters.q}
                placeholder="Lead number, name, company, phone or e-mail"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="status">Status</Label>
              <FormSelect
                id="status"
                name="status"
                defaultValue={filters.status ?? 'all'}
                options={[
                  { value: 'all', label: 'All statuses' },
                  {
                    value: 'new,assigned,contacted,interested,follow_up,quotation_sent,negotiation',
                    label: 'All open',
                  },
                  ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label })),
                ]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="priority">Priority</Label>
              <FormSelect
                id="priority"
                name="priority"
                defaultValue={filters.priority ?? 'all'}
                options={[
                  { value: 'all', label: 'Any priority' },
                  ...Object.entries(PRIORITY_LABELS).map(([value, label]) => ({ value, label })),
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
            {executives ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="assignedToId">Assigned to</Label>
                <FormSelect
                  id="assignedToId"
                  name="assignedToId"
                  defaultValue={filters.assignedToId ?? 'all'}
                  options={[
                    { value: 'all', label: 'Anyone' },
                    { value: 'unassigned', label: 'Unassigned' },
                    ...executives.data.map((m) => ({ value: m.id, label: m.name })),
                  ]}
                />
              </div>
            ) : null}
            {campaigns ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="qrCampaignId">QR campaign</Label>
                <FormSelect
                  id="qrCampaignId"
                  name="qrCampaignId"
                  defaultValue={filters.qrCampaignId ?? 'all'}
                  options={[
                    { value: 'all', label: 'Any campaign' },
                    ...campaigns.data.map((c) => ({ value: c.id, label: c.name })),
                  ]}
                />
              </div>
            ) : null}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="createdFrom">Created from</Label>
              <Input id="createdFrom" name="createdFrom" type="date" defaultValue={filters.createdFrom} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="createdTo">Created to</Label>
              <Input id="createdTo" name="createdTo" type="date" defaultValue={filters.createdTo} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="sort">Sort</Label>
              <FormSelect id="sort" name="sort" defaultValue={filters.sort ?? '-createdAt'} options={SORTS} />
            </div>
            <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-1">
              <Button type="submit" className="flex-1">
                Apply filters
              </Button>
              <Button asChild variant="ghost">
                <Link href="/leads">Reset</Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {leads.data.length === 0 ? (
        Object.keys(filters).length > 0 ? (
          <EmptyState icon={<SearchX />} title="No leads match these filters">
            Try a broader search or reset the filters.
          </EmptyState>
        ) : (
          <EmptyState icon={<Target />} title="No leads yet">
            Leads appear here when someone submits a QR enquiry form or when your team adds one.
          </EmptyState>
        )
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Lead</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Assigned to</TableHead>
                <TableHead>Next follow-up</TableHead>
                <TableHead>Created</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leads.data.map((lead) => (
                <TableRow key={lead.id}>
                  <TableCell className="align-top">
                    <Link href={`/leads/${lead.id}`} className="font-medium text-primary hover:underline">
                      {lead.leadNumber}
                    </Link>
                    <div className="mt-1">
                      <PriorityBadge priority={lead.priority} />
                    </div>
                  </TableCell>
                  <TableCell className="align-top">
                    <Link href={`/leads/${lead.id}`} className="font-medium hover:underline">
                      {lead.contactName}
                    </Link>
                    {lead.companyName ? (
                      <div className="text-sm text-muted-foreground">{lead.companyName}</div>
                    ) : null}
                    <div className="text-sm text-muted-foreground">
                      {formatPhone(lead.mobileE164) || lead.email}
                    </div>
                  </TableCell>
                  <TableCell className="align-top">
                    <SourceBadge source={lead.source} campaign={lead.qrCode?.campaign.name} />
                  </TableCell>
                  <TableCell className="align-top">
                    <LeadStatusBadge status={lead.status} />
                  </TableCell>
                  <TableCell className="align-top">
                    {lead.assignedTo?.name ?? <span className="text-muted-foreground">Unassigned</span>}
                  </TableCell>
                  <TableCell className="align-top text-sm">
                    {lead.nextFollowUpAt ? (
                      <span
                        className={
                          new Date(lead.nextFollowUpAt) < new Date()
                            ? 'font-medium text-destructive'
                            : undefined
                        }
                      >
                        {formatDateTime(lead.nextFollowUpAt, timeZone)}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">None</span>
                    )}
                  </TableCell>
                  <TableCell className="align-top text-sm text-muted-foreground">
                    {formatDate(lead.createdAt, timeZone)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <Pagination basePath="/leads" params={filters} meta={leads.meta} />
    </div>
  );
}

function LeadsSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-96 w-full" />
    </div>
  );
}
