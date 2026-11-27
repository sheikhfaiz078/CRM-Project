import 'server-only';
import { cookies } from 'next/headers';

/** HttpOnly cookies that hold the Cognito tokens. The browser's JavaScript never sees them. */
export const ACCESS_COOKIE = 'crm_at';
export const REFRESH_COOKIE = 'crm_rt';
export const ORG_COOKIE = 'crm_org';
export const PKCE_COOKIE = 'crm_pkce';

export const REFRESH_MAX_AGE = 30 * 24 * 60 * 60;

export const cookieOptions = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/',
};

export interface SessionCookies {
  accessToken?: string;
  refreshToken?: string;
  organizationId?: string;
}

export async function readSessionCookies(): Promise<SessionCookies> {
  const jar = await cookies();
  return {
    accessToken: jar.get(ACCESS_COOKIE)?.value,
    refreshToken: jar.get(REFRESH_COOKIE)?.value,
    organizationId: jar.get(ORG_COOKIE)?.value,
  };
}

export interface TokenSet {
  accessToken: string;
  refreshToken?: string;
  expiresIn: number;
}

/** Minimal shape shared by `cookies()` and `NextResponse.cookies`. */
interface CookieWriter {
  set(name: string, value: string, options: Record<string, unknown>): unknown;
  delete(name: string): unknown;
}

export function writeTokens(jar: CookieWriter, tokens: TokenSet): void {
  jar.set(ACCESS_COOKIE, tokens.accessToken, { ...cookieOptions, maxAge: tokens.expiresIn });
  if (tokens.refreshToken) {
    jar.set(REFRESH_COOKIE, tokens.refreshToken, { ...cookieOptions, maxAge: REFRESH_MAX_AGE });
  }
}

export function clearSession(jar: CookieWriter): void {
  for (const name of [ACCESS_COOKIE, REFRESH_COOKIE, ORG_COOKIE, PKCE_COOKIE]) {
    jar.delete(name);
  }
}
