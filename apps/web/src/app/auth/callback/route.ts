import { NextResponse, type NextRequest } from 'next/server';
import { ApiError, authApi } from '@/lib/api';
import { safeNext } from '@/lib/auth-config';
import { PKCE_COOKIE, writeTokens, type TokenSet } from '@/lib/session';
import { publicOrigin } from '@/lib/env';

/** Cognito redirects here with ?code&state. The code is exchanged by the API (which links the account). */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const fail = (reason: string) => {
    const response = NextResponse.redirect(
      new URL(`/sign-in?reason=${reason}`, publicOrigin(request.nextUrl.origin)),
    );
    response.cookies.delete(PKCE_COOKIE);
    return response;
  };

  let pkce: { verifier?: string; state?: string; next?: string } = {};
  try {
    pkce = JSON.parse(request.cookies.get(PKCE_COOKIE)?.value ?? '{}');
  } catch {
    return fail('failed');
  }
  const code = params.get('code');
  if (params.get('error') || !code || !pkce.verifier || !pkce.state || params.get('state') !== pkce.state) {
    return fail('failed');
  }

  try {
    const tokens = await authApi<TokenSet>('/auth/token', {
      code,
      codeVerifier: pkce.verifier,
      redirectUri: new URL('/auth/callback', publicOrigin(request.nextUrl.origin)).toString(),
    });
    const response = NextResponse.redirect(
      new URL(safeNext(pkce.next), publicOrigin(request.nextUrl.origin)),
    );
    writeTokens(response.cookies, tokens);
    response.cookies.delete(PKCE_COOKIE);
    return response;
  } catch (error) {
    return fail(error instanceof ApiError && error.status === 403 ? error.code : 'failed');
  }
}
