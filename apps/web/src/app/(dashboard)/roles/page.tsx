import { History, Plus, ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { EmptyState, PageHeader } from '@/components/crm/page-header';
import { Pagination } from '@/components/crm/pagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { can, getSession } from '@/lib/session-data';
import type { Page, PermissionChange, RoleDetail, Session } from '@/lib/types';
import { USER_TYPES } from '@/lib/user-text';

export const metadata: Metadata = { title: 'Roles & Permissions' };

const ACTIONS: Record<string, string> = {
  'role.created': 'Role created',
  'role.updated': 'Role changed',
  'role.deleted': 'Role deleted',
  'member.invited': 'Person invited',
  'member.roles_changed': 'Roles changed',
};

export default function RolesPage({ searchParams }: PageProps<'/roles'>) {
  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={<PageHeader kicker="Management" title="Roles & Permissions" />}>
        <RolesHeader />
      </Suspense>
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <Roles searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function RolesHeader() {
  const session = await getSession();
  return (
    <PageHeader
      kicker="Management"
      title="Roles & Permissions"
      description="What each role may see and do, and whether it covers own, team or organisation records. The API checks every request against these permissions."
      actions={
        can(session, 'role.manage') ? (
          <Button asChild>
            <Link href="/roles/new">
              <Plus data-icon="inline-start" />
              New role
            </Link>
          </Button>
        ) : null
      }
    />
  );
}

async function Roles({ searchParams }: { searchParams: PageProps<'/roles'>['searchParams'] }) {
  const [params, session] = await Promise.all([searchParams, getSession()]);
  const view = params.view === 'history' ? 'history' : 'roles';
  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Roles views" className="flex gap-2">
        <Button asChild size="sm" variant={view === 'roles' ? 'default' : 'outline'}>
          <Link href="/roles" aria-current={view === 'roles' ? 'page' : undefined}>
            <ShieldCheck data-icon="inline-start" />
            Roles
          </Link>
        </Button>
        <Button asChild size="sm" variant={view === 'history' ? 'default' : 'outline'}>
          <Link href="/roles?view=history" aria-current={view === 'history' ? 'page' : undefined}>
            <History data-icon="inline-start" />
            Permission history
          </Link>
        </Button>
      </nav>
      {view === 'roles' ? (
        <RoleList />
      ) : (
        <PermissionHistory
          page={typeof params.page === 'string' ? params.page : undefined}
          session={session}
        />
      )}
    </div>
  );
}

async function RoleList() {
  const roles = await api<RoleDetail[]>('/roles');
  const order = ['admin', 'company_admin', 'sales_manager', 'sales_executive', 'accounts'];
  const rank = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length);
  const sorted = roles.sort((a, b) => rank(a.key) - rank(b.key) || a.name.localeCompare(b.name));
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {sorted.map((role) => (
        <Card key={role.id}>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2 font-bold">
              <Link href={`/roles/${role.id}`} className="hover:underline">
                {role.name}
              </Link>
              {role.isSystem ? (
                <Badge variant="outline">Default</Badge>
              ) : (
                <Badge variant="secondary">Custom</Badge>
              )}
            </CardTitle>
            <CardDescription>
              {USER_TYPES[role.key] ? `User type: ${USER_TYPES[role.key]}. ` : ''}
              {role.description ?? ''}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex items-center justify-between gap-2 text-sm">
            <span className="text-muted-foreground">
              {role._count.members} {role._count.members === 1 ? 'member' : 'members'} ·{' '}
              {role.permissions.length} permissions
            </span>
            <Button asChild variant="outline" size="sm">
              <Link href={`/roles/${role.id}`}>Open</Link>
            </Button>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

async function PermissionHistory({ page, session }: { page?: string; session: Session }) {
  const history = await api<Page<PermissionChange>>('/roles/history', { query: { page, pageSize: 25 } });
  const timeZone = session.organization.timezone;
  return history.data.length === 0 ? (
    <EmptyState icon={<History />} title="No permission changes yet">
      Every role change and every role given to or taken from a person is listed here with who did it.
    </EmptyState>
  ) : (
    <div className="flex flex-col gap-4">
      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Who</TableHead>
              <TableHead>What</TableHead>
              <TableHead>Added</TableHead>
              <TableHead>Removed</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {history.data.map((entry) => (
              <TableRow key={entry.id} className="align-top">
                <TableCell className="text-sm whitespace-nowrap">
                  {formatDateTime(entry.at, timeZone)}
                </TableCell>
                <TableCell>{entry.by?.name ?? 'System'}</TableCell>
                <TableCell>
                  <div className="font-medium">{ACTIONS[entry.action] ?? entry.action}</div>
                  <div className="text-sm text-muted-foreground">
                    {entry.role ? (
                      entry.role.id && entry.action !== 'role.deleted' ? (
                        <Link href={`/roles/${entry.role.id}`} className="hover:underline">
                          {entry.role.name}
                        </Link>
                      ) : (
                        entry.role.name
                      )
                    ) : entry.member?.id ? (
                      <Link href={`/users/${entry.member.id}`} className="hover:underline">
                        {entry.member.name}
                      </Link>
                    ) : null}
                  </div>
                </TableCell>
                <TableCell className="max-w-xs text-sm whitespace-normal">{entry.added.join(', ')}</TableCell>
                <TableCell className="max-w-xs text-sm whitespace-normal">
                  {entry.removed.join(', ')}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <Pagination basePath="/roles" params={{ view: 'history' }} meta={history.meta} />
    </div>
  );
}
