import 'server-only';
import { unstable_rethrow } from 'next/navigation';
import type { ActionState } from './action-state';
import { ApiError } from './api';

/** Turns an API error into form feedback; lets Next.js redirects and not-found pass through. */
export function toActionState(error: unknown): ActionState {
  unstable_rethrow(error);
  if (error instanceof ApiError) {
    const fieldErrors: Record<string, string> = {};
    if (Array.isArray(error.details)) {
      for (const detail of error.details as { path?: string; message?: string }[]) {
        if (detail.path && detail.message && !fieldErrors[detail.path]) {
          fieldErrors[detail.path] = detail.message;
        }
      }
    }
    return {
      ok: false,
      code: error.code,
      message: error.code === 'VALIDATION_FAILED' ? 'Please correct the highlighted fields.' : error.message,
      fieldErrors,
      details:
        !Array.isArray(error.details) && error.details
          ? (error.details as Record<string, unknown>)
          : undefined,
    };
  }
  return { ok: false, message: 'Something went wrong. Please try again.' };
}

/** Reads a trimmed text field; empty becomes undefined so the API applies its defaults. */
export function field(form: FormData, name: string): string | undefined {
  const value = form.get(name);
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

export function checkbox(form: FormData, name: string): boolean {
  return form.get(name) === 'on' || form.get(name) === 'true';
}
