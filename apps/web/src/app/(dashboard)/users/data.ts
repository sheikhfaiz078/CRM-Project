import 'server-only';
import type { RoleOption } from '@/components/users/user-form';
import { api } from '@/lib/api';
import type { Page, RoleDetail, UserDetail } from '@/lib/types';

/** Roles to choose from and the people someone can report to. */
export async function loadUserFormOptions() {
  const [roles, members] = await Promise.all([
    api<RoleDetail[]>('/roles'),
    api<Page<UserDetail>>('/users', { query: { status: 'active', pageSize: 100 } }),
  ]);
  const order = ['admin', 'company_admin', 'sales_manager', 'sales_executive', 'accounts'];
  const rank = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length);
  return {
    roles: roles
      .sort((a, b) => rank(a.key) - rank(b.key) || a.name.localeCompare(b.name))
      .map((role): RoleOption => ({
        id: role.id,
        key: role.key,
        name: role.name,
        description: role.description,
      })),
    managers: members.data.map((member) => ({ value: member.id, label: member.name })),
  };
}
