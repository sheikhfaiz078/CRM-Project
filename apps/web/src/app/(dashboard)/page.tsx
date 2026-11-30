import {
  CalendarClock,
  CircleAlert,
  FileText,
  Inbox,
  Percent,
  ReceiptIndianRupee,
  Target,
  UserRoundCheck,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { cn } from 'cn';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { BarList } from '@/components/dashboard/bar-list';
import { ColumnChart, type ChartColumn, type ChartSeries } from '@/components/dashboard/column-chart';
import { EmptyState, PageHeader } from '@/components/crm/page-header';
import { SystemStatus, SystemStatusSkeleton } from '@/components/system-status';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { api, ApiError } from '@/lib/api';
import { BRAND } from '@/lib/brand';
import { monthLabels } from '@/lib/chart-scale';
import { formatDate, formatMoney, SOURCE_LABELS, STATUS_LABELS, todayIn } from '@/lib/format';
import { can, getSession } from '@/lib/session-data';
import type { LeadSource, LeadStatus, Scope } from '@/lib/types';

export const metadata: Metadata = { title: 'Dashboard' };

const CHART_MONTHS = 6;

interface Summary {
  range: { from: string; to: string };
  scope: Scope | null;
  leads: {
    total: number;
    createdInRange: number;
    awaitingAssignment: number | null;
    open: number;
    assignedOpen: number;
    wonInRange: number;
    lostInRange: number;
    qrEnquiriesInRange: number;
  };
  followUps: { pending: number; dueToday: number; overdue: number; completedInRange: number };
  quotations: { sentInRange: number; sentValue: string; acceptedInRange: number; acceptedValue: string };
  financial: {
    invoicesIssuedInRange: number;
    invoicedValue: string;
    collectedInRange: string | null;
    outstanding: string;
    overdueAmount: string;
    overdueInvoices: number;
  } | null;
}

interface Charts {
  leadsByMonth: { month: string; created: number; won: number }[];
  leadsBySource: { source: LeadSource; count: number }[];
  leadsByStatus: { status: LeadStatus; count: number }[];
  revenueByMonth: { month: string; invoiced: string; collected: string | null }[] | null;
}

const SCOPE_TEXT: Record<string, string> = {
  own: 'Sales figures for the leads and quotations assigned to you.',
  team: 'Sales figures for you and the people who report to you.',
  org: 'Sales figures for the whole organisation.',
};

export default function DashboardPage({ searchParams }: PageProps<'/'>) {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
      <Suspense fallback={<DashboardSkeleton />}>
        <Dashboard searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function presets(timeZone: string) {
  const today = todayIn(timeZone);
  const [year, month] = today.split('-').map(Number);
  const pad = (value: number) => String(value).padStart(2, '0');
  const lastMonthYear = month === 1 ? year - 1 : year;
  const lastMonth = month === 1 ? 12 : month - 1;
  const lastMonthEnd = new Date(Date.UTC(lastMonthYear, lastMonth, 0)).getUTCDate();
  const financialYear = month >= 4 ? year : year - 1;
  return [
    { key: 'this-month', label: 'This month', from: `${year}-${pad(month)}-01`, to: today },
    {
      key: 'last-month',
      label: 'Last month',
      from: `${lastMonthYear}-${pad(lastMonth)}-01`,
      to: `${lastMonthYear}-${pad(lastMonth)}-${pad(lastMonthEnd)}`,
    },
    { key: 'financial-year', label: 'This financial year', from: `${financialYear}-04-01`, to: today },
  ];
}

async function Dashboard({ searchParams }: { searchParams: PageProps<'/'>['searchParams'] }) {
  const params = await searchParams;
  const query: Record<string, string> = {};
  for (const key of ['from', 'to'] as const) {
    const value = params[key];
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) query[key] = value;
  }
  const session = await getSession();
  const timeZone = session.organization.timezone;

  if (!can(session, 'dashboard.read')) {
    return (
      <>
        <PageHeader kicker={BRAND.name} title="Dashboard" />
        <EmptyState icon={<Target />} title="No dashboard for your role">
          Your role does not include dashboard figures. Ask an administrator if you need them.
        </EmptyState>
      </>
    );
  }

  let summary: Summary;
  let charts: Charts;
  try {
    [summary, charts] = await Promise.all([
      api<Summary>('/dashboard/summary', { query }),
      api<Charts>('/dashboard/charts', { query: { months: CHART_MONTHS } }),
    ]);
  } catch (error) {
    if (error instanceof ApiError && error.status === 400) {
      return (
        <>
          <PageHeader kicker={BRAND.name} title="Dashboard" />
          <PeriodFilter timeZone={timeZone} from={query.from} to={query.to} />
          <Alert variant="destructive">
            <CircleAlert />
            <AlertTitle>These dates cannot be shown</AlertTitle>
            <AlertDescription>
              The start date must be on or before the end date, and the period can be at most three years.
            </AlertDescription>
          </Alert>
        </>
      );
    }
    throw error;
  }

  const { leads, followUps, quotations, financial } = summary;
  const period = `${formatDate(summary.range.from, 'UTC')} to ${formatDate(summary.range.to, 'UTC')}`;
  const closed = leads.wonInRange + leads.lostInRange;

  const leadColumns: ChartColumn[] = charts.leadsByMonth.map((row) => ({
    ...labelsFor(row.month),
    values: [
      { value: row.created, display: count(row.created) },
      { value: row.won, display: count(row.won) },
    ],
  }));
  const leadSeries: ChartSeries[] = [
    { label: 'Created', total: count(sum(charts.leadsByMonth.map((row) => row.created))) },
    { label: 'Won so far', total: count(sum(charts.leadsByMonth.map((row) => row.won))) },
  ];

  const revenue = charts.revenueByMonth;
  const showCollected = revenue?.every((row) => row.collected !== null) ?? false;
  const revenueSeries: ChartSeries[] = revenue
    ? [
        { label: 'Invoiced', total: formatMoney(sumMoney(revenue.map((row) => row.invoiced))) },
        ...(showCollected
          ? [{ label: 'Collected', total: formatMoney(sumMoney(revenue.map((row) => row.collected ?? '0'))) }]
          : []),
      ]
    : [];
  const revenueColumns: ChartColumn[] = (revenue ?? []).map((row) => ({
    ...labelsFor(row.month),
    values: [
      { value: Number(row.invoiced), display: formatMoney(row.invoiced) },
      ...(showCollected ? [{ value: Number(row.collected), display: formatMoney(row.collected) }] : []),
    ],
  }));

  return (
    <>
      <PageHeader
        kicker={BRAND.name}
        title="Dashboard"
        description={
          <>
            {SCOPE_TEXT[summary.scope ?? 'own']}
            {financial ? ' Sales and payment totals cover the whole organisation.' : ''} Period: {period}.
          </>
        }
      />
      <PeriodFilter timeZone={timeZone} from={summary.range.from} to={summary.range.to} />

      <section aria-label="Key figures" className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatTile icon={Target} title="Total leads" value={count(leads.total)} href="/leads">
          {count(leads.open)} open now
        </StatTile>
        <StatTile
          icon={Inbox}
          title="New enquiries"
          value={count(leads.createdInRange)}
          href={`/leads?createdFrom=${summary.range.from}&createdTo=${summary.range.to}`}
        >
          {count(leads.qrEnquiriesInRange)} from QR codes in this period
        </StatTile>
        <StatTile
          icon={UserRoundCheck}
          title="Assigned leads"
          value={count(leads.assignedOpen)}
          href="/leads"
        >
          {leads.awaitingAssignment !== null && leads.awaitingAssignment > 0 ? (
            <Attention>{count(leads.awaitingAssignment)} awaiting assignment</Attention>
          ) : (
            'Open leads with an owner'
          )}
        </StatTile>
        <StatTile
          icon={CalendarClock}
          title="Pending follow-ups"
          value={count(followUps.pending)}
          href="/follow-ups"
        >
          {followUps.overdue > 0 ? <Attention>{count(followUps.overdue)} overdue</Attention> : 'None overdue'}
          {`, ${count(followUps.dueToday)} due today`}
        </StatTile>
        <StatTile
          icon={FileText}
          title="Quotations sent"
          value={count(quotations.sentInRange)}
          href="/quotations"
        >
          Worth {formatMoney(quotations.sentValue)}, {count(quotations.acceptedInRange)} accepted
        </StatTile>
        {financial ? (
          <StatTile
            icon={ReceiptIndianRupee}
            title="Total sales"
            value={formatMoney(financial.invoicedValue)}
            href="/tax-invoices"
            highlight
          >
            {count(financial.invoicesIssuedInRange)}{' '}
            {financial.invoicesIssuedInRange === 1 ? 'tax invoice' : 'tax invoices'} issued in this period
          </StatTile>
        ) : (
          <StatTile
            icon={ReceiptIndianRupee}
            title="Total sales"
            value={formatMoney(quotations.acceptedValue)}
            href="/quotations"
            highlight
          >
            Quotations accepted in this period
          </StatTile>
        )}
        {financial ? (
          <StatTile
            icon={Wallet}
            title="Pending payments"
            value={formatMoney(financial.outstanding)}
            href="/tax-invoices"
          >
            {financial.overdueInvoices > 0 ? (
              <Attention>
                {formatMoney(financial.overdueAmount)} overdue on {count(financial.overdueInvoices)}{' '}
                {financial.overdueInvoices === 1 ? 'invoice' : 'invoices'}
              </Attention>
            ) : (
              'Nothing overdue'
            )}
            {financial.collectedInRange !== null
              ? `, ${formatMoney(financial.collectedInRange)} collected in this period`
              : ''}
          </StatTile>
        ) : null}
        <StatTile
          icon={Percent}
          title="Conversion rate"
          value={closed > 0 ? `${Math.round((leads.wonInRange / closed) * 100)}%` : 'N/A'}
        >
          {closed > 0
            ? `${count(leads.wonInRange)} won of ${count(closed)} leads closed in this period`
            : 'No leads closed in this period'}
        </StatTile>
      </section>

      <section aria-label="Charts" className="grid gap-4 lg:grid-cols-2">
        {revenue ? (
          <Card>
            <CardHeader>
              <CardTitle className="font-bold">
                {showCollected ? 'Invoiced and collected' : 'Invoiced'}
              </CardTitle>
              <CardDescription>
                {showCollected
                  ? 'Tax invoices issued and payments received each month, last 6 months.'
                  : 'Tax invoices issued each month, last 6 months.'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ColumnChart
                label="Invoiced and collected by month"
                unit="money"
                series={revenueSeries}
                columns={revenueColumns}
                emptyMessage="No tax invoices issued or payments received in the last 6 months."
              />
            </CardContent>
          </Card>
        ) : null}
        <Card className={revenue ? undefined : 'lg:col-span-2'}>
          <CardHeader>
            <CardTitle className="font-bold">Leads created and won</CardTitle>
            <CardDescription>
              Leads created each month and how many of them have been won so far, last 6 months.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ColumnChart
              label="Leads created and won by month"
              unit="count"
              series={leadSeries}
              columns={leadColumns}
              emptyMessage="No leads created in the last 6 months."
            />
          </CardContent>
        </Card>
      </section>

      <section aria-label="Lead breakdown and system status" className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="font-bold">Leads by source</CardTitle>
            <CardDescription>Where leads came from, last 6 months.</CardDescription>
          </CardHeader>
          <CardContent>
            <BarList
              rows={charts.leadsBySource.map((row) => ({
                label: SOURCE_LABELS[row.source] ?? row.source,
                value: row.count,
              }))}
              emptyMessage="No leads in the last 6 months."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="font-bold">Leads by status</CardTitle>
            <CardDescription>Every current lead, by where it stands now.</CardDescription>
          </CardHeader>
          <CardContent>
            <BarList
              rows={[...charts.leadsByStatus]
                .sort((a, b) => b.count - a.count)
                .map((row) => ({ label: STATUS_LABELS[row.status] ?? row.status, value: row.count }))}
              emptyMessage="No leads yet."
            />
          </CardContent>
        </Card>
        <Suspense fallback={<SystemStatusSkeleton />}>
          <SystemStatus />
        </Suspense>
      </section>
    </>
  );
}

function PeriodFilter({ timeZone, from, to }: { timeZone: string; from?: string; to?: string }) {
  const options = presets(timeZone);
  return (
    <Card size="sm">
      <CardContent className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <nav aria-label="Period" className="flex flex-wrap gap-2">
          {options.map((option) => {
            const current = option.from === from && option.to === to;
            return (
              <Button
                key={option.key}
                asChild
                size="sm"
                variant={current ? 'default' : 'outline'}
                aria-current={current ? 'true' : undefined}
              >
                <Link href={`/?from=${option.from}&to=${option.to}`}>{option.label}</Link>
              </Button>
            );
          })}
        </nav>
        <form method="get" action="/" className="flex flex-wrap items-end gap-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="from">From</Label>
            <Input id="from" name="from" type="date" defaultValue={from} className="w-40" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="to">To</Label>
            <Input id="to" name="to" type="date" defaultValue={to} className="w-40" />
          </div>
          <Button type="submit" size="sm" variant="outline" className="mb-0.5">
            Apply
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function StatTile({
  icon: Icon,
  title,
  value,
  href,
  highlight,
  children,
}: {
  icon: LucideIcon;
  title: string;
  value: string;
  /** Opens the list behind the figure. */
  href?: string;
  /** The headline figure: shown in Avon red. */
  highlight?: boolean;
  children: ReactNode;
}) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-bold tracking-wider text-muted-foreground uppercase sm:tracking-widest">
          {title}
        </p>
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand sm:size-9">
          <Icon className="size-4.5" aria-hidden />
        </span>
      </div>
      <p
        className={cn(
          'text-xl font-black tracking-tight tabular-nums break-words sm:text-2xl xl:text-3xl',
          highlight && 'text-brand',
        )}
      >
        {value}
      </p>
      <p className="text-xs text-muted-foreground">{children}</p>
    </>
  );
  return (
    <Card
      className={cn(
        'relative gap-2 px-3 transition-shadow sm:px-4',
        highlight && 'ring-brand/40',
        href && 'hover:shadow-md hover:ring-brand/50 has-focus-visible:ring-2 has-focus-visible:ring-ring',
      )}
    >
      {href ? (
        <Link href={href} className="flex flex-col gap-2 outline-none after:absolute after:inset-0">
          {body}
        </Link>
      ) : (
        body
      )}
    </Card>
  );
}

/** Needs attention: a warning icon and words, never colour alone. */
function Attention({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 font-medium text-foreground">
      <CircleAlert aria-hidden className="size-3.5 text-warning" />
      {children}
    </span>
  );
}

function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading the dashboard">
      <Skeleton className="h-16 w-72" />
      <Skeleton className="h-16 w-full" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 8 }, (_, index) => (
          <Skeleton key={index} className="h-32" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-96" />
        <Skeleton className="h-96" />
      </div>
    </div>
  );
}

function labelsFor(month: string) {
  const labels = monthLabels(month);
  return { shortLabel: labels.short, label: labels.long };
}

function count(value: number): string {
  return value.toLocaleString('en-IN');
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/** Adds decimal rupee strings in paise (integers), so totals are exact. */
function sumMoney(values: string[]): string {
  const paise = values.reduce((total, value) => {
    const [whole = '0', fraction = ''] = value.split('.');
    const sign = whole.startsWith('-') ? -1n : 1n;
    const rupees = BigInt(whole.replace('-', '') || '0');
    return total + sign * (rupees * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2)));
  }, 0n);
  const negative = paise < 0n;
  const absolute = negative ? -paise : paise;
  return `${negative ? '-' : ''}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`;
}
