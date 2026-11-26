import { CalendarClock, Target, Trophy, Wallet, type LucideIcon } from 'lucide-react';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SystemStatus, SystemStatusSkeleton } from '@/components/system-status';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export const metadata: Metadata = { title: 'Dashboard' };

/**
 * KPI tiles are deliberately empty until the modules that own the data exist.
 * They will be fed by GET /api/v1/dashboard/summary (Phase 3) - never by hard-coded numbers.
 */
const KPIS: { title: string; icon: LucideIcon; source: string }[] = [
  { title: 'Total enquiries', icon: Target, source: 'QR & lead capture · Phase 4' },
  { title: 'Follow-ups due today', icon: CalendarClock, source: 'Follow-ups · Phase 6' },
  { title: 'Pending payments', icon: Wallet, source: 'Invoices & payments · Phase 10' },
  { title: 'Won leads', icon: Trophy, source: 'Lead management · Phase 5' },
];

export default function DashboardPage() {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        <p className="text-sm text-muted-foreground">
          Business overview. Figures appear here as soon as each module starts recording real data.
        </p>
      </div>

      <section aria-label="Key figures" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {KPIS.map(({ title, icon: Icon, source }) => (
          <Card key={title} className="gap-3">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardDescription className="font-medium text-foreground">{title}</CardDescription>
              <span className="flex size-8 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                <Icon className="size-4" />
              </span>
            </CardHeader>
            <CardContent>
              <p className="text-lg font-semibold text-muted-foreground">No data yet</p>
              <p className="mt-1 text-xs text-muted-foreground">Source: {source}</p>
            </CardContent>
          </Card>
        ))}
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Getting started</CardTitle>
            <CardDescription>
              The platform is being built in phases; each one is tested before the next.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ol className="space-y-3 text-sm">
              <li className="flex gap-3">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                  1
                </span>
                <span>
                  <span className="font-medium">Foundation</span> - API, database, this interface and
                  automated checks. <span className="text-success">In progress</span>
                </span>
              </li>
              <li className="flex gap-3">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">
                  2
                </span>
                <span>
                  <span className="font-medium">Secure sign-in</span> - accounts, roles, MFA and per-company
                  data isolation.
                </span>
              </li>
              <li className="flex gap-3">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">
                  3
                </span>
                <span>
                  <span className="font-medium">Admin & dashboard</span> - users, permissions and live
                  business figures.
                </span>
              </li>
            </ol>
          </CardContent>
        </Card>

        <Suspense fallback={<SystemStatusSkeleton />}>
          <SystemStatus />
        </Suspense>
      </section>
    </div>
  );
}
