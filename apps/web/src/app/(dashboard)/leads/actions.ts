'use server';

import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ActionState } from '@/lib/action-state';
import { checkbox, field, toActionState } from '@/lib/actions';
import { api } from '@/lib/api';

/** Select sentinels ("none", "all") mean "not chosen". */
function choice(form: FormData, name: string): string | undefined {
  const value = field(form, name);
  return value === 'none' || value === 'all' ? undefined : value;
}

async function run(work: () => Promise<unknown>, message: string): Promise<ActionState> {
  try {
    await work();
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return { ok: true, message };
}

export async function createLead(_previous: ActionState, form: FormData): Promise<ActionState> {
  let id: string;
  try {
    const lead = await api<{ id: string }>('/leads', {
      method: 'POST',
      body: {
        contactName: field(form, 'contactName'),
        companyName: field(form, 'companyName'),
        mobile: field(form, 'mobile'),
        whatsapp: field(form, 'whatsapp'),
        email: field(form, 'email'),
        city: field(form, 'city'),
        stateCode: choice(form, 'stateCode'),
        productId: choice(form, 'productId'),
        quantity: field(form, 'quantity'),
        estimatedValue: field(form, 'estimatedValue'),
        requirement: field(form, 'requirement'),
        priority: choice(form, 'priority'),
        source: choice(form, 'source'),
        assignedToId: choice(form, 'assignedToId'),
        allowDuplicate: checkbox(form, 'allowDuplicate'),
      },
    });
    id = lead.id;
  } catch (error) {
    return toActionState(error);
  }
  redirect(`/leads/${id}`);
}

export async function changeLeadStatus(leadId: string, _previous: ActionState, form: FormData) {
  return run(
    () =>
      api(`/leads/${leadId}/status`, {
        method: 'POST',
        body: {
          status: field(form, 'status'),
          lostReason: field(form, 'lostReason'),
          note: field(form, 'note'),
        },
      }),
    'Status updated',
  );
}

export async function addLeadActivity(leadId: string, _previous: ActionState, form: FormData) {
  return run(
    () =>
      api(`/leads/${leadId}/activities`, {
        method: 'POST',
        body: { type: field(form, 'type'), summary: field(form, 'summary') },
      }),
    'Added to the timeline',
  );
}

export async function assignLead(leadId: string, _previous: ActionState, form: FormData) {
  return run(
    () =>
      api(`/leads/${leadId}/assign`, {
        method: 'POST',
        body: { userId: choice(form, 'userId'), note: field(form, 'note') },
      }),
    'Lead assigned',
  );
}

export async function transferLead(leadId: string, _previous: ActionState, form: FormData) {
  return run(
    () =>
      api(`/leads/${leadId}/transfer`, {
        method: 'POST',
        body: {
          toUserId: choice(form, 'toUserId'),
          reason: field(form, 'reason'),
          remarks: field(form, 'remarks'),
          transferFollowUps: checkbox(form, 'transferFollowUps'),
        },
      }),
    'Lead transferred; the new executive has been notified',
  );
}

/** Transfers the selected leads together (all or nothing); the API lists any lead that blocks it. */
export async function bulkTransferLeads(_previous: ActionState, form: FormData): Promise<ActionState> {
  const leadIds = form.getAll('leadIds').filter((value): value is string => typeof value === 'string');
  let transferred = 0;
  try {
    const result = await api<{ transferred: number }>('/leads/bulk-transfer', {
      method: 'POST',
      body: {
        leadIds,
        fromUserId: choice(form, 'fromUserId'),
        toUserId: choice(form, 'toUserId'),
        reason: field(form, 'reason'),
        remarks: field(form, 'remarks'),
        transferFollowUps: checkbox(form, 'transferFollowUps'),
      },
    });
    transferred = result.transferred;
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return {
    ok: true,
    message: `${transferred} ${transferred === 1 ? 'lead' : 'leads'} transferred; the executives have been notified`,
  };
}

export async function convertLead(leadId: string, _previous: ActionState, form: FormData) {
  return run(
    () =>
      api(`/leads/${leadId}/convert-to-customer`, {
        method: 'POST',
        body: { allowDuplicate: checkbox(form, 'allowDuplicate') },
      }),
    'Customer created and linked to this lead',
  );
}

export async function scheduleFollowUp(leadId: string, _previous: ActionState, form: FormData) {
  return run(
    () =>
      api('/follow-ups', {
        method: 'POST',
        body: {
          leadId,
          dueAt: field(form, 'dueAt'),
          channel: choice(form, 'channel'),
          priority: choice(form, 'priority'),
          remarks: field(form, 'remarks'),
        },
      }),
    'Follow-up scheduled; a reminder will be sent before it is due',
  );
}

export async function completeFollowUp(followUpId: string, _previous: ActionState, form: FormData) {
  return run(
    () =>
      api(`/follow-ups/${followUpId}/complete`, {
        method: 'POST',
        body: { outcome: field(form, 'outcome'), leadStatus: choice(form, 'leadStatus') },
      }),
    'Follow-up completed',
  );
}

export async function rescheduleFollowUp(followUpId: string, _previous: ActionState, form: FormData) {
  return run(
    () =>
      api(`/follow-ups/${followUpId}/reschedule`, {
        method: 'POST',
        body: { dueAt: field(form, 'dueAt'), reason: field(form, 'reason') },
      }),
    'Follow-up rescheduled',
  );
}
