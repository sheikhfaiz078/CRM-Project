import { CircleCheck, CircleX, Database, Server } from 'lucide-react';
import { connection } from 'next/server';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { serverEnv } from '@/lib/env';

type Health = 'up' | 'down' | 'unknown';

interface StatusResult {
  api: Health;
  database: Health;
  version?: string;
  latencyMs?: number;
  checkedAt: string;
}

async function getJson(url: string): Promise<{ ok: boolean; status: number; body: unknown }> {
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(3000) });
  return { ok: response.ok, status: response.status, body: await response.json().catch(() => null) };
}

/** Asks the real API (and through it the real database) for its health on every request. */
async function loadStatus(): Promise<StatusResult> {
  const base = serverEnv().API_INTERNAL_URL;
  const started = performance.now();
  const [ready, live] = await Promise.allSettled([
    getJson(`${base}/api/v1/health`),
    getJson(`${base}/api/v1/health/live`),
  ]);
  const latencyMs = Math.round(performance.now() - started);
  const checkedAt = new Date().toISOString();

  if (live.status === 'rejected') {
    return { api: 'down', database: 'unknown', checkedAt };
  }
  const version = (live.value.body as { version?: string } | null)?.version;
  const databaseStatus =
    ready.status === 'fulfilled'
      ? (ready.value.body as { details?: { database?: { status?: string } } } | null)?.details?.database
          ?.status
      : undefined;
  return {
    api: live.value.ok ? 'up' : 'down',
    database: databaseStatus === 'up' ? 'up' : databaseStatus === 'down' ? 'down' : 'unknown',
    version,
    latencyMs,
    checkedAt,
  };
}

function StatusRow({ icon: Icon, label, health }: { icon: typeof Server; label: string; health: Health }) {
  const up = health === 'up';
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-2.5">
      <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
        <Icon className="size-4 shrink-0 text-muted-foreground" /> {label}
      </span>
      <Badge
        variant="outline"
        className={`shrink-0 ${up ? 'border-success/30 bg-success/10 text-success' : 'border-destructive/30 bg-destructive/10 text-destructive'}`}
      >
        {up ? <CircleCheck className="size-3.5" /> : <CircleX className="size-3.5" />}
        {up ? 'Operational' : health === 'down' ? 'Unavailable' : 'Unknown'}
      </Badge>
    </div>
  );
}

export async function SystemStatus() {
  await connection(); // always live: never prerendered or cached
  const status = await loadStatus();
  const checked = new Date(status.checkedAt).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'Asia/Kolkata',
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>System status</CardTitle>
        <CardDescription>Live check of the API and database, run when this page loads.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <StatusRow icon={Server} label="API service" health={status.api} />
        <StatusRow icon={Database} label="PostgreSQL database" health={status.database} />
        <p className="pt-1 text-xs text-muted-foreground">
          {status.version ? `API v${status.version} · ` : ''}
          {status.latencyMs !== undefined ? `${status.latencyMs} ms · ` : ''}
          checked {checked} IST
        </p>
      </CardContent>
    </Card>
  );
}

export function SystemStatusSkeleton() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>System status</CardTitle>
        <CardDescription>Checking the API and database…</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
      </CardContent>
    </Card>
  );
}
