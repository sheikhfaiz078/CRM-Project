import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { PageHeader } from '@/components/crm/page-header';
import { DeleteRole, RoleEditor } from '@/components/roles/role-editor';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { can, getSession } from '@/lib/session-data';
import type { PermissionInfo, RoleDetail } from '@/lib/types';
import { deleteRole, updateRole } from '../actions';

export const metadata: Metadata = { title: 'Role' };

export default function RolePage({ params }: PageProps<'/roles/[id]'>) {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col gap-6">
          <PageHeader kicker="Roles & Permissions" title="Role" back={{ href: '/roles', label: 'Roles' }} />
          <Skeleton className="h-96 w-full" />
        </div>
      }
    >
      <Role params={params} />
    </Suspense>
  );
}

async function Role({ params }: { params: PageProps<'/roles/[id]'>['params'] }) {
  const { id } = await params;
  const [session, role, permissions] = await Promise.all([
    getSession(),
    api<RoleDetail>(`/roles/${id}`),
    api<PermissionInfo[]>('/permissions'),
  ]);
  const manage = can(session, 'role.manage');
  const readOnly = !manage || role.key === 'admin';
  const members = `${role._count.members} ${role._count.members === 1 ? 'member' : 'members'}`;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker="Roles & Permissions"
        title={role.name}
        back={{ href: '/roles', label: 'Roles' }}
        description={`${members}. ${role.isSystem ? 'Default role.' : 'Custom role.'}`}
        actions={
          <>
            <Button asChild variant="outline">
              <Link href={`/users?roleId=${role.id}`}>Members</Link>
            </Button>
            {manage && !role.isSystem ? (
              <DeleteRole role={role} remove={deleteRole.bind(null, role.id)} />
            ) : null}
          </>
        }
      />
      <RoleEditor
        action={updateRole.bind(null, role.id)}
        role={role}
        permissions={permissions}
        readOnly={readOnly}
      />
    </div>
  );
}
