import 'server-only';
import { redirect } from 'next/navigation';
import { serverEnv } from './env';
import { readSessionCookies } from './session';

/** An error answered by the CRM API: `{ statusCode, error, message, details }`. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export type Query = Record<string, string | number | boolean | null | undefined>;

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: Query;
  /** Visitor IP for public endpoints, so the API rate-limits per visitor. */
  forwardedFor?: string;
  userAgent?: string;
}

const SIGN_IN_REASONS = new Set(['ACCOUNT_NOT_LINKED', 'ACCOUNT_DISABLED', 'NOT_A_MEMBER', 'INVALID_TOKEN']);

function url(path: string, query?: Query): string {
  const target = new URL(`/api/v1${path}`, serverEnv().API_INTERNAL_URL);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') {
      target.searchParams.set(key, String(value));
    }
  }
  return target.toString();
}

async function send(path: string, options: RequestOptions, authenticated: boolean): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (authenticated) {
    const session = await readSessionCookies();
    if (!session.accessToken) {
      redirect('/sign-in');
    }
    headers.Authorization = `Bearer ${session.accessToken}`;
    if (session.organizationId) {
      headers['X-Organization-Id'] = session.organizationId;
    }
  }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.forwardedFor) headers['X-Forwarded-For'] = options.forwardedFor;
  if (options.userAgent) headers['User-Agent'] = options.userAgent.slice(0, 300);
  try {
    return await fetch(url(path, options.query), {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new ApiError(503, 'API_UNREACHABLE', 'The CRM service is not reachable right now. Please try again.');
  }
}

async function parse<T>(response: Response): Promise<T> {
  if (response.status === 204) {
    return undefined as T;
  }
  const body = (await response.json().catch(() => ({}))) as {
    error?: string;
    message?: string;
    details?: unknown;
  };
  if (!response.ok) {
    throw new ApiError(response.status, body.error ?? 'ERROR', body.message ?? 'The request failed', body.details);
  }
  return body as T;
}

/** Sends the signed-in user's request. Expired or unlinked sessions go back to the sign-in page. */
export async function apiResponse(path: string, options: RequestOptions = {}): Promise<Response> {
  const response = await send(path, options, true);
  if (response.status === 401) {
    redirect('/sign-in?reason=expired');
  }
  if (response.status === 403 || response.status === 400) {
    const body = (await response
      .clone()
      .json()
      .catch(() => ({}))) as { error?: string };
    if (body.error === 'ORGANIZATION_REQUIRED') {
      redirect('/select-organization');
    }
    if (body.error && SIGN_IN_REASONS.has(body.error)) {
      redirect(`/sign-in?reason=${body.error}`);
    }
  }
  return response;
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return parse<T>(await apiResponse(path, options));
}

/** Requests that need no sign-in (public QR form, sign-in settings). */
export async function publicApi<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return parse<T>(await send(path, options, false));
}

/** The API's token endpoints, used by the sign-in routes and the proxy. */
export async function authApi<T>(path: string, body: unknown): Promise<T> {
  return publicApi<T>(path, { method: 'POST', body });
}
