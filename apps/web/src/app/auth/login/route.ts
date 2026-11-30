import { createHash, randomBytes } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { getAuthConfig, safeNext } from '@/lib/auth-config';
import { cookieOptions, PKCE_COOKIE } from '@/lib/session';
import { publicOrigin } from '@/lib/env';

/** Starts Cognito sign-in: authorisation code flow with PKCE (RFC 7636) and a state check. */
export async function GET(request: NextRequest) {
  const config = await getAuthConfig();
  if (!config?.configured || !config.domain || !config.clientId) {
    return NextResponse.redirect(
      new URL('/sign-in?reason=not_configured', publicOrigin(request.nextUrl.origin)),
    );
  }
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const state = randomBytes(16).toString('base64url');
  const next = safeNext(request.nextUrl.searchParams.get('next'));

  const authorize = new URL('/oauth2/authorize', config.domain);
  authorize.search = new URLSearchParams({
    response_type: 'code',
    client_id: config.clientId,
    redirect_uri: new URL('/auth/callback', publicOrigin(request.nextUrl.origin)).toString(),
    scope: 'openid email profile',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  }).toString();

  const response = NextResponse.redirect(authorize);
  response.cookies.set(PKCE_COOKIE, JSON.stringify({ verifier, state, next }), {
    ...cookieOptions,
    maxAge: 600,
  });
  return response;
}
