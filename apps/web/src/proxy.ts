import { NextResponse, type NextRequest } from 'next/server';

// Kept free of server-only imports: the proxy runs before routing for every page request.
const ACCESS_COOKIE = 'crm_at';
const REFRESH_COOKIE = 'crm_rt';
const PUBLIC_PATHS = [/^\/sign-in/, /^\/auth\//, /^\/q\//, /^\/select-organization/];
const REFRESH_WINDOW_SECONDS = 60;

function expiresSoon(token: string): boolean {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) as {
      exp?: number;
    };
    return !payload.exp || payload.exp - REFRESH_WINDOW_SECONDS < Date.now() / 1000;
  } catch {
    return true;
  }
}

/**
 * Keeps the session fresh: when the access token is missing or about to expire and a refresh token
 * exists, gets new tokens from the API before the page renders. Signed-out visitors of app pages are
 * sent to the sign-in page. This is only a convenience: the API verifies every request itself.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (PUBLIC_PATHS.some((pattern) => pattern.test(pathname))) {
    return NextResponse.next();
  }
  const access = request.cookies.get(ACCESS_COOKIE)?.value;
  const refresh = request.cookies.get(REFRESH_COOKIE)?.value;
  if (access && !expiresSoon(access)) {
    return NextResponse.next();
  }

  if (refresh) {
    try {
      const api = process.env.API_INTERNAL_URL || 'http://localhost:4000';
      const result = await fetch(new URL('/api/v1/auth/refresh', api), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: refresh }),
        cache: 'no-store',
        signal: AbortSignal.timeout(10_000),
      });
      if (result.ok) {
        const tokens = (await result.json()) as { accessToken: string; expiresIn: number };
        // Make the new token visible to this request and store it for the next ones.
        request.cookies.set(ACCESS_COOKIE, tokens.accessToken);
        const response = NextResponse.next({ request: { headers: request.headers } });
        response.cookies.set(ACCESS_COOKIE, tokens.accessToken, {
          httpOnly: true,
          sameSite: 'lax',
          secure: process.env.NODE_ENV === 'production',
          path: '/',
          maxAge: tokens.expiresIn,
        });
        return response;
      }
    } catch {
      // Fall through: the page will send the user to sign in if the token is really invalid.
    }
  }
  if (access) {
    return NextResponse.next();
  }
  // Behind CloudFront and the load balancer the request's host is internal; use the public address.
  const signIn = new URL('/sign-in', process.env.PUBLIC_WEB_URL || request.url);
  signIn.searchParams.set('next', `${pathname}${search}`);
  return NextResponse.redirect(signIn);
}

export const config = {
  // Static brand files (logos) are public: the sign-in page and the image optimiser load them
  // without a session.
  matcher: ['/((?!_next/static|_next/image|brand/|favicon.ico|robots.txt).*)'],
};
