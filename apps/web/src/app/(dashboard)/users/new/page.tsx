import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageHeader } from '@/components/crm/page-header';
import { UserForm } from '@/components/users/user-form';
import { Skeleton } from '@/components/ui/skeleton';
import { can, getSession } from '@/lib/session-data';
import { inviteUser } from '../actions';
import { loadUserFormOptions } from '../data';

export const metadata: Metadata = { title: 'Invite user' };

export default function InviteUserPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker="User Management"
        title="Invite user"
        back={{ href: '/users', label: 'Users' }}
        description="Add a person with their roles and staff profile. Amazon Cognito e-mails them a temporary password."
      />
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <InviteForm />
      </Suspense>
    </div>
  );
}

async function InviteForm() {
  const [session, options] = await Promise.all([getSession(), loadUserFormOptions()]);
  return (
    <UserForm
      action={inviteUser}
      roles={options.roles}
      managers={options.managers}
      canGiveAdmin={can(session, 'role.manage')}
      personEditable
      submitLabel="Send invitation"
      cancelHref="/users"
    />
  );
}
