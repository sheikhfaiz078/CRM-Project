import { SearchX, UserPlus, UsersRound } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { FormSelect } from '@/components/crm/form';
import { EmptyState, PageHeader } from '@/components/crm/page-header';
import { Pagination } from '@/components/crm/pagination';
import { AccessBadge } from '@/components/users/access-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { can, getSession } from '@/lib/session-data';
import type { Page, RoleDetail, UserDetail } from '@/lib/types';

export const metadata: Metadata = { title: 'User Management' };

const FILTERS = ['q', 'roleId', 'status', 'department', 'page'] as const;

export default function UsersPage({ searchParams }: PageProps<'/users'>) {
  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={<PageHeader kicker="Management" title="User Management" />}>
        <UsersHeader />
      </Suspense>
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <UsersResults searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function UsersHeader() {
  const session = await getSession();
  return (
    <PageHeader
      kicker="Management"
      title="User Management"
      description="Everyone who can sign in to your CRM: their roles, manager, staff profile and access. Passwords are handled by Amazon Cognito; the CRM never sees them."
      actions={
        can(session, 'user.manage') ? (
          <Button asChild>
            <Link href="/users/new">
              <UserPlus data-icon="inline-start" />
              Invite user
            </Link>
          </Button>
        ) : null
      }
    />
  );
}

async function UsersResults({ searchParams }: { searchParams: PageProps<'/users'>['searchParams'] }) {
  const [params, session] = await Promise.all([searchParams, getSession()]);
  const filters: Record<string, string> = {};
  for (const key of FILTERS) {
    const value = params[key];
    if (typeof value === 'string' && value !== '' && value !== 'all') filters[key] = value;
  }
  const [users, roles] = await Promise.all([
    api<Page<UserDetail>>('/users', { query: { ...filters, pageSize: 25 } }),
    can(session, 'role.read') ? api<RoleDetail[]>('/roles') : Promise.resolve([]),
  ]);
  const timeZone = session.organization.timezone;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent>
          <form
            method="get"
            action="/users"
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_auto]"
          >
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
              <Label htmlFor="roleId">Role</Label>
              <FormSelect
                id="roleId"
                name="roleId"
                defaultValue={filters.roleId ?? 'all'}
                options={[
                  { value: 'all', label: 'All roles' },
                  ...roles.map((r) => ({ value: r.id, label: r.name })),
                ]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="status">Access</Label>
              <FormSelect
                id="status"
                name="status"
                defaultValue={filters.status ?? 'all'}
                options={[
                  { value: 'all', label: 'Everyone' },
                  { value: 'active', label: 'Active' },
                  { value: 'disabled', label: 'No access' },
                ]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="department">Department</Label>
              <Input id="department" name="department" defaultValue={filters.department} />
            </div>
            <div className="flex items-end gap-2">
              <Button type="submit">Apply</Button>
              <Button asChild variant="ghost">
                <Link href="/users">Reset</Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {users.data.length === 0 ? (
        Object.keys(filters).length ? (
          <EmptyState icon={<SearchX />} title="Nobody matches these filters">
            Try a broader search or reset the filters.
          </EmptyState>
        ) : (
          <EmptyState icon={<UsersRound />} title="No users yet">
            Invite your team so leads can be assigned to them.
          </EmptyState>
        )
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Employee ID</TableHead>
                <TableHead>Roles</TableHead>
                <TableHead>Reports to</TableHead>
                <TableHead>Department</TableHead>
                <TableHead>Access</TableHead>
                <TableHead>Last sign-in</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.data.map((user) => (
                <TableRow key={user.id}>
                  <TableCell>
                    <Link href={`/users/${user.id}`} className="font-medium hover:underline">
                      {user.name}
                    </Link>
                    <div className="text-xs text-muted-foreground">{user.email}</div>
                  </TableCell>
                  <TableCell className="tabular-nums">{user.employeeId ?? ''}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {user.roles.map((role) => (
                        <Badge key={role.id} variant="outline">
                          {role.name}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell>{user.manager?.name ?? ''}</TableCell>
                  <TableCell>{user.department ?? ''}</TableCell>
                  <TableCell>
                    <AccessBadge user={user} />
                  </TableCell>
                  <TableCell className="text-sm whitespace-nowrap text-muted-foreground">
                    {user.lastLoginAt
                      ? formatDateTime(user.lastLoginAt, timeZone)
                      : user.accountStatus === 'invited'
                        ? 'Never'
                        : ''}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <Pagination basePath="/users" params={filters} meta={users.meta} />
    </div>
  );
}
