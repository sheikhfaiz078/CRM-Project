import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageHeader } from '@/components/crm/page-header';
import { RoleEditor } from '@/components/roles/role-editor';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import type { PermissionInfo } from '@/lib/types';
import { createRole } from '../actions';

export const metadata: Metadata = { title: 'New role' };

export default function NewRolePage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker="Roles & Permissions"
        title="New role"
        back={{ href: '/roles', label: 'Roles' }}
        description="Choose what the role may do and whether it covers own, team or organisation records."
      />
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <NewRole />
      </Suspense>
    </div>
  );
}

async function NewRole() {
  const permissions = await api<PermissionInfo[]>('/permissions');
  return <RoleEditor action={createRole} permissions={permissions} readOnly={false} />;
}
