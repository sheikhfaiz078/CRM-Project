/** Result of a Server Action, shown by the form that submitted it. */
export interface ActionState {
  ok: boolean | null;
  message?: string;
  /** Machine-readable error code from the API, e.g. DUPLICATE_LEAD. */
  code?: string;
  fieldErrors?: Record<string, string>;
  details?: Record<string, unknown>;
}

export const idle: ActionState = { ok: null };
