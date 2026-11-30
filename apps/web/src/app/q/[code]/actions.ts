'use server';

import { headers } from 'next/headers';
import type { ActionState } from '@/lib/action-state';
import { checkbox, field, toActionState } from '@/lib/actions';
import { ApiError, publicApi } from '@/lib/api';

/** The visitor's X-Forwarded-For chain (see visitorChain), so the API rate-limits per visitor. */
async function visitor() {
  const h = await headers();
  return {
    forwardedFor: h.get('x-forwarded-for') ?? undefined,
    userAgent: h.get('user-agent') ?? undefined,
  };
}

export async function submitEnquiry(
  code: string,
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  try {
    const result = await publicApi<{ enquiryNumber: string; message: string }>(
      `/public/qr/${encodeURIComponent(code)}/submissions`,
      {
        method: 'POST',
        ...(await visitor()),
        body: {
          name: field(form, 'name'),
          mobile: field(form, 'mobile'),
          email: field(form, 'email') ?? null,
          companyName: field(form, 'companyName'),
          city: field(form, 'city'),
          quantity: field(form, 'quantity'),
          message: field(form, 'message'),
          whatsappConsent: checkbox(form, 'whatsappConsent'),
          formToken: field(form, 'formToken') ?? '',
          website: field(form, 'website'),
        },
      },
    );
    return { ok: true, message: result.message, details: { enquiryNumber: result.enquiryNumber } };
  } catch (error) {
    if (error instanceof ApiError && error.code === 'FORM_EXPIRED') {
      return {
        ok: false,
        code: error.code,
        message: 'This page has been open too long. Please reload it and submit again.',
      };
    }
    if (error instanceof ApiError && error.status === 404) {
      return { ok: false, code: 'NOT_FOUND', message: 'This QR code is no longer accepting enquiries.' };
    }
    return toActionState(error);
  }
}
