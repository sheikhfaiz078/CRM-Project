'use server';

import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ActionState } from '@/lib/action-state';
import { field, toActionState } from '@/lib/actions';
import { api } from '@/lib/api';
import type { RoleDetail } from '@/lib/types';

/** Name, description and the chosen scope of every permission ("none" leaves it out). */
function roleFields(form: FormData) {
  const permissions = [...form.entries()]
    .filter(([key, value]) => key.startsWith('perm.') && typeof value === 'string' && value !== 'none')
    .map(([key, value]) => ({ permission: key.slice(5), scope: String(value) }));
  return { name: field(form, 'name'), description: field(form, 'description') ?? null, permissions };
}

export async function createRole(_previous: ActionState, form: FormData): Promise<ActionState> {
  let role: RoleDetail;
  try {
    role = await api<RoleDetail>('/roles', { method: 'POST', body: roleFields(form) });
  } catch (error) {
    return toActionState(error);
  }
  redirect(`/roles/${role.id}`);
}

export async function updateRole(id: string, _previous: ActionState, form: FormData): Promise<ActionState> {
  try {
    await api(`/roles/${id}`, { method: 'PATCH', body: roleFields(form) });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return { ok: true, message: 'Role saved. Members get the new permissions on their next page load.' };
}

export async function deleteRole(id: string): Promise<ActionState> {
  try {
    await api(`/roles/${id}`, { method: 'DELETE' });
  } catch (error) {
    return toActionState(error);
  }
  redirect('/roles');
}
