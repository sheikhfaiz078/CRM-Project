import { SearchX, UsersRound } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { FormSelect } from '@/components/crm/form';
import { EmptyState, PageHeader } from '@/components/crm/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { formatDate, formatMoney } from '@/lib/format';
import { can, getSession } from '@/lib/session-data';
import type { ExecutivesResult, Page, UserDetail } from '@/lib/types';
import { periodPresets } from './periods';

export const metadata: Metadata = { title: 'Sales Executives' };

function pick(params: Record<string, string | string[] | undefined>, key: string): string | undefined {
  const value = params[key];
  return typeof value === 'string' && value !== '' && value !== 'all' ? value : undefined;
}

export default function ExecutivesPage({ searchParams }: PageProps<'/executives'>) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker="Management"
        title="Sales Executives"
        description="Profiles and performance for the period: leads, follow-ups, quotations, wins and sales. You see the executives your role covers."
      />
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <Executives searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Executives({ searchParams }: { searchParams: PageProps<'/executives'>['searchParams'] }) {
  const [params, session] = await Promise.all([searchParams, getSession()]);
  const filters = {
    from: pick(params, 'from'),
    to: pick(params, 'to'),
    q: pick(params, 'q'),
    managerUserId: pick(params, 'managerUserId'),
    status: pick(params, 'status') ?? 'active',
  };
  const timeZone = session.organization.timezone;
  const [result, managers] = await Promise.all([
    api<ExecutivesResult>('/executives', {
      query: { ...filters, status: filters.status === 'any' ? undefined : filters.status },
    }),
    can(session, 'user.read')
      ? api<Page<UserDetail>>('/users', {
          query: { permission: 'lead.assign', status: 'active', pageSize: 100 },
        })
      : Promise.resolve(null),
  ]);
  const presets = periodPresets(timeZone);
  const rows = result.data;
  const sum = (pickValue: (row: (typeof rows)[number]) => number) =>
    rows.reduce((total, row) => total + pickValue(row), 0);
  const assigned = sum((r) => r.leadsAssigned);
  const won = sum((r) => r.won);
  const sales = sum((r) => Number(r.totalSales));
  const query = (extra: Record<string, string>) =>
    `/executives?${new URLSearchParams(
      Object.entries({ ...filters, ...extra }).filter((entry): entry is [string, string] =>
        Boolean(entry[1]),
      ),
    ).toString()}`;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent className="flex flex-col gap-4">
          <nav aria-label="Period" className="flex flex-wrap gap-2">
            {presets.map((preset) => {
              const active = result.from === preset.from && result.to === preset.to;
              return (
                <Button key={preset.label} asChild size="sm" variant={active ? 'default' : 'outline'}>
                  <Link
                    href={query({ from: preset.from, to: preset.to })}
                    aria-current={active ? 'page' : undefined}
                  >
                    {preset.label}
                  </Link>
                </Button>
              );
            })}
          </nav>
          <form
            method="get"
            action="/executives"
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_2fr_1fr_1fr_auto]"
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="from">From</Label>
              <Input id="from" name="from" type="date" defaultValue={result.from} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="to">To</Label>
              <Input id="to" name="to" type="date" defaultValue={result.to} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="q">Search</Label>
              <Input
                id="q"
                name="q"
                type="search"
                defaultValue={filters.q}
                placeholder="Name, e-mail or employee ID"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="managerUserId">Manager</Label>
              <FormSelect
                id="managerUserId"
                name="managerUserId"
                defaultValue={filters.managerUserId ?? 'all'}
                options={[
                  { value: 'all', label: 'Any manager' },
                  ...(managers?.data ?? []).map((m) => ({ value: m.id, label: m.name })),
                ]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="status">Status</Label>
              <FormSelect
                id="status"
                name="status"
                defaultValue={filters.status}
                options={[
                  { value: 'active', label: 'Active' },
                  { value: 'disabled', label: 'Inactive' },
                  { value: 'any', label: 'Everyone' },
                ]}
              />
            </div>
            <div className="flex items-end gap-2">
              <Button type="submit">Apply</Button>
              <Button asChild variant="ghost">
                <Link href="/executives">Reset</Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <section aria-label="Totals for the period" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ['Executives', String(rows.length)],
          ['Leads assigned', String(assigned)],
          ['Won', `${won}${assigned ? ` (${((won / assigned) * 100).toFixed(1)}%)` : ''}`],
          ['Sales (issued invoices)', formatMoney(sales.toFixed(2))],
        ].map(([label, value]) => (
          <Card key={label} className="gap-1 py-4">
            <CardContent>
              <div className="text-sm text-muted-foreground">{label}</div>
              <div className="title-display text-2xl tabular-nums">{value}</div>
            </CardContent>
          </Card>
        ))}
      </section>
      <p className="text-sm text-muted-foreground">
        {formatDate(result.from, 'UTC')} to {formatDate(result.to, 'UTC')}.{' '}
        {result.scope === 'own'
          ? 'You see your own figures.'
          : result.scope === 'team'
            ? 'You see your team.'
            : 'You see every executive.'}
      </p>

      {rows.length === 0 ? (
        filters.q || filters.managerUserId ? (
          <EmptyState icon={<SearchX />} title="No executives match">
            Try a broader search or reset the filters.
          </EmptyState>
        ) : (
          <EmptyState icon={<UsersRound />} title="No sales executives yet">
            People with a role that receives leads (Sales Executive, Sales Manager) are listed here.
          </EmptyState>
        )
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Executive</TableHead>
                <TableHead>Territory</TableHead>
                <TableHead className="text-right">Open leads</TableHead>
                <TableHead className="text-right">Assigned</TableHead>
                <TableHead className="text-right">New</TableHead>
                <TableHead className="text-right">Contacted</TableHead>
                <TableHead className="text-right">Follow-ups done</TableHead>
                <TableHead className="text-right">Overdue</TableHead>
                <TableHead className="text-right">Quotations sent</TableHead>
                <TableHead className="text-right">Won</TableHead>
                <TableHead className="text-right">Lost</TableHead>
                <TableHead className="text-right">Sales</TableHead>
                <TableHead className="text-right">Conversion</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <Link
                      href={`/executives/${row.id}?from=${result.from}&to=${result.to}`}
                      className="font-medium hover:underline"
                    >
                      {row.name}
                    </Link>
                    <div className="text-xs text-muted-foreground">
                      {[
                        row.employeeId,
                        row.designation,
                        row.managerName ? `reports to ${row.managerName}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                    {row.status === 'disabled' ? (
                      <Badge variant="secondary" className="mt-1">
                        Inactive
                      </Badge>
                    ) : null}
                  </TableCell>
                  <TableCell>{row.territory ?? ''}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.openLeads}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.leadsAssigned}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.newLeads}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.contacted}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.followUpsDone}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {row.followUpsOverdue ? (
                      <span className="font-semibold text-destructive">{row.followUpsOverdue}</span>
                    ) : (
                      0
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{row.quotationsSent}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.won}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.lost}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(row.totalSales)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {row.conversionPercent === null ? '' : `${row.conversionPercent}%`}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
