'use server';

import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ActionState } from '@/lib/action-state';
import { field, toActionState } from '@/lib/actions';
import { api } from '@/lib/api';
import type { IdentityInvitation, PasswordReset, UserDetail } from '@/lib/types';
import { INVITATION_TEXT, RESET_TEXT } from '@/lib/user-text';

function choice(form: FormData, name: string): string | null {
  const value = field(form, name);
  return !value || value === 'none' ? null : value;
}

/** Profile and access fields from the user form; emptied fields are sent as null to clear them. */
function userFields(form: FormData) {
  return {
    name: field(form, 'name'),
    mobile: field(form, 'mobile') ?? null,
    roleIds: form.getAll('roleIds').map(String),
    managerUserId: choice(form, 'managerUserId'),
    employeeId: field(form, 'employeeId') ?? null,
    designation: field(form, 'designation') ?? null,
    department: field(form, 'department') ?? null,
    territory: field(form, 'territory') ?? null,
    joiningDate: field(form, 'joiningDate') ?? null,
  };
}

export async function inviteUser(_previous: ActionState, form: FormData): Promise<ActionState> {
  let result: UserDetail & { identityInvitation: IdentityInvitation };
  try {
    result = await api('/users', {
      method: 'POST',
      body: { ...userFields(form), email: field(form, 'email') },
    });
  } catch (error) {
    return toActionState(error);
  }
  redirect(`/users/${result.id}?invitation=${result.identityInvitation}`);
}

export async function updateUser(id: string, _previous: ActionState, form: FormData): Promise<ActionState> {
  const { name, mobile, ...rest } = userFields(form);
  try {
    await api(`/users/${id}`, {
      method: 'PATCH',
      // Name and mobile are sent only when the form shows them (people in this organisation alone).
      body: { ...rest, ...(form.has('name') ? { name, mobile } : {}) },
    });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return { ok: true, message: 'Saved' };
}

export async function setUserStatus(id: string, status: 'active' | 'disabled'): Promise<ActionState> {
  try {
    await api(`/users/${id}`, { method: 'PATCH', body: { status } });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return { ok: true, message: status === 'active' ? 'Access restored' : 'Access removed' };
}

export async function resendInvitation(id: string): Promise<ActionState> {
  try {
    const result = await api<{ identityInvitation: IdentityInvitation }>(`/users/${id}/resend-invitation`, {
      method: 'POST',
    });
    return { ok: result.identityInvitation === 'sent', message: INVITATION_TEXT[result.identityInvitation] };
  } catch (error) {
    return toActionState(error);
  }
}

export async function sendPasswordReset(id: string): Promise<ActionState> {
  try {
    const result = await api<{ passwordReset: PasswordReset }>(`/users/${id}/reset-password`, {
      method: 'POST',
    });
    return { ok: result.passwordReset === 'sent', message: RESET_TEXT[result.passwordReset] };
  } catch (error) {
    return toActionState(error);
  }
}
