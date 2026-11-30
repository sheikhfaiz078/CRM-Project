'use server';

import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ActionState } from '@/lib/action-state';
import { checkbox, field, toActionState } from '@/lib/actions';
import { api } from '@/lib/api';

function choice(form: FormData, name: string): string | undefined {
  const value = field(form, name);
  return value === 'none' || value === 'all' ? undefined : value;
}

/** Campaign fields shared by create and edit; empty text clears the value. */
function campaignFields(form: FormData) {
  return {
    name: field(form, 'name'),
    description: field(form, 'description') ?? '',
    channel: choice(form, 'channel'),
    startsOn: field(form, 'startsOn') ?? null,
    endsOn: field(form, 'endsOn') ?? null,
    landingTitle: field(form, 'landingTitle') ?? '',
    landingDescription: field(form, 'landingDescription') ?? '',
    thankYouMessage: field(form, 'thankYouMessage') ?? '',
    brandColor: field(form, 'brandColor') ?? null,
    askCompany: checkbox(form, 'askCompany'),
    askEmail: checkbox(form, 'askEmail'),
    requireEmail: checkbox(form, 'requireEmail'),
    askCity: checkbox(form, 'askCity'),
    askQuantity: checkbox(form, 'askQuantity'),
  };
}

function codeFields(form: FormData) {
  const assignmentMode = choice(form, 'assignmentMode') ?? 'round_robin';
  return {
    label: field(form, 'label'),
    productId: choice(form, 'productId') ?? null,
    assignmentMode,
    fixedAssigneeId: assignmentMode === 'fixed' ? choice(form, 'fixedAssigneeId') : null,
  };
}

export async function createCampaign(_previous: ActionState, form: FormData): Promise<ActionState> {
  let id: string;
  try {
    const campaign = await api<{ id: string }>('/qr-campaigns', {
      method: 'POST',
      body: { ...campaignFields(form), isActive: true, mainCode: codeFields(form) },
    });
    id = campaign.id;
  } catch (error) {
    return toActionState(error);
  }
  redirect(`/qr-campaigns/${id}`);
}

export async function updateCampaign(
  campaignId: string,
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  try {
    await api(`/qr-campaigns/${campaignId}`, { method: 'PATCH', body: campaignFields(form) });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return { ok: true, message: 'Campaign and landing page saved' };
}

export async function setCampaignActive(campaignId: string, isActive: boolean): Promise<void> {
  await api(`/qr-campaigns/${campaignId}`, { method: 'PATCH', body: { isActive } });
  refresh();
}

export async function addQrCode(
  campaignId: string,
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  try {
    await api(`/qr-campaigns/${campaignId}/codes`, {
      method: 'POST',
      body: { ...codeFields(form), isActive: true },
    });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return { ok: true, message: 'QR code created' };
}

export async function setQrCodeActive(codeId: string, isActive: boolean): Promise<void> {
  await api(`/qr-codes/${codeId}`, { method: 'PATCH', body: { isActive } });
  refresh();
}
