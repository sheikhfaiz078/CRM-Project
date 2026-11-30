import { ChartColumn, Info } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { PageHeader } from '@/components/crm/page-header';
import { AccessBadge } from '@/components/users/access-badge';
import { AccountActions, UserForm } from '@/components/users/user-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { formatDate, formatDateTime } from '@/lib/format';
import { can, getSession } from '@/lib/session-data';
import type { UserDetail } from '@/lib/types';
import { INVITATION_TEXT, USER_TYPES } from '@/lib/user-text';
import { resendInvitation, sendPasswordReset, setUserStatus, updateUser } from '../actions';
import { loadUserFormOptions } from '../data';

export const metadata: Metadata = { title: 'User' };

export default function UserPage({ params, searchParams }: PageProps<'/users/[id]'>) {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col gap-6">
          <PageHeader kicker="User Management" title="User" back={{ href: '/users', label: 'Users' }} />
          <Skeleton className="h-96 w-full" />
        </div>
      }
    >
      <UserDetailView params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function UserDetailView({
  params,
  searchParams,
}: {
  params: PageProps<'/users/[id]'>['params'];
  searchParams: PageProps<'/users/[id]'>['searchParams'];
}) {
  const [{ id }, query, session] = await Promise.all([params, searchParams, getSession()]);
  const user = await api<UserDetail & { personShared: boolean }>(`/users/${id}`);
  const manage = can(session, 'user.manage');
  const timeZone = session.organization.timezone;
  const invitation =
    typeof query.invitation === 'string'
      ? INVITATION_TEXT[query.invitation as keyof typeof INVITATION_TEXT]
      : null;
  const types = user.roles.map((role) => USER_TYPES[role.key]).filter(Boolean);
  const receivesLeads = user.roles.some(
    (role) => role.key === 'sales_executive' || role.key === 'sales_manager',
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker="User Management"
        title={user.name}
        back={{ href: '/users', label: 'Users' }}
        description={user.email}
        actions={
          manage && user.id !== session.user.id ? (
            <AccountActions
              user={user}
              setStatus={setUserStatus.bind(null, user.id, user.status === 'active' ? 'disabled' : 'active')}
              resend={resendInvitation.bind(null, user.id)}
              reset={sendPasswordReset.bind(null, user.id)}
            />
          ) : null
        }
      />

      {invitation ? (
        <p role="status" className="flex items-start gap-2 rounded-xl border bg-card px-4 py-3 text-sm">
          <Info className="mt-0.5 size-4 shrink-0 text-brand-text" aria-hidden />
          {invitation}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="font-bold">Summary</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="text-muted-foreground">Access</dt>
              <dd className="mt-1">
                <AccessBadge user={user} />
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">User type</dt>
              <dd className="mt-1">{types.length ? types.join(', ') : 'Custom role'}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Roles</dt>
              <dd className="mt-1 flex flex-wrap gap-1">
                {user.roles.map((role) => (
                  <Badge key={role.id} variant="outline">
                    {role.name}
                  </Badge>
                ))}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Reports to</dt>
              <dd className="mt-1">{user.manager?.name ?? 'Nobody'}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Last sign-in</dt>
              <dd className="mt-1">
                {user.lastLoginAt
                  ? formatDateTime(user.lastLoginAt, timeZone)
                  : user.accountStatus === 'invited'
                    ? 'Has not signed in yet'
                    : 'Not shown'}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Member since</dt>
              <dd className="mt-1">{formatDate(user.joinedAt, timeZone)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Designation</dt>
              <dd className="mt-1">{user.designation ?? 'Not set'}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Territory</dt>
              <dd className="mt-1">{user.territory ?? 'Not set'}</dd>
            </div>
          </dl>
          {receivesLeads && can(session, 'report.read') ? (
            <Button asChild variant="outline" size="sm" className="mt-4">
              <Link href={`/executives/${user.id}`}>
                <ChartColumn data-icon="inline-start" />
                Performance
              </Link>
            </Button>
          ) : null}
        </CardContent>
      </Card>

      {manage ? (
        <Suspense fallback={<Skeleton className="h-96 w-full" />}>
          <EditUser user={user} canGiveAdmin={can(session, 'role.manage')} />
        </Suspense>
      ) : null}
    </div>
  );
}

async function EditUser({
  user,
  canGiveAdmin,
}: {
  user: UserDetail & { personShared: boolean };
  canGiveAdmin: boolean;
}) {
  const options = await loadUserFormOptions();
  return (
    <UserForm
      action={updateUser.bind(null, user.id)}
      user={user}
      roles={options.roles}
      managers={options.managers}
      canGiveAdmin={canGiveAdmin}
      personEditable={!user.personShared}
      submitLabel="Save changes"
      cancelHref="/users"
    />
  );
}
