import { NextResponse, type NextRequest } from 'next/server';
import { authApi } from '@/lib/api';
import { getAuthConfig } from '@/lib/auth-config';
import { clearSession, REFRESH_COOKIE } from '@/lib/session';
import { publicOrigin } from '@/lib/env';

/** Signs out: revokes the refresh token, clears the cookies and ends the Cognito session. */
export async function POST(request: NextRequest) {
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;
  if (refreshToken) {
    await authApi('/auth/logout', { refreshToken }).catch(() => undefined);
  }
  const config = await getAuthConfig();
  const signIn = new URL('/sign-in?reason=signed_out', publicOrigin(request.nextUrl.origin));
  let target = signIn;
  if (config?.configured && config.domain && config.clientId) {
    target = new URL('/logout', config.domain);
    target.search = new URLSearchParams({
      client_id: config.clientId,
      logout_uri: new URL('/sign-in', publicOrigin(request.nextUrl.origin)).toString(),
    }).toString();
  }
  const response = NextResponse.redirect(target, 303);
  clearSession(response.cookies);
  return response;
}
