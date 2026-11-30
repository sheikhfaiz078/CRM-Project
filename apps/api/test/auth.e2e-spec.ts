import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { SignJWT } from 'jose';
import { createOrg, resetDatabase, type TestOrg } from './support/fixtures';
import { createTestApp, TEST_CLIENT_ID, TEST_ISSUER, type TestContext } from './support/test-app';

/** A stand-in for the Cognito OAuth endpoints. */
async function startFakeCognito(ctx: () => TestContext) {
  const calls: Record<string, string>[] = [];
  let next: { sub: string; email: string } | undefined;
  const server: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      void (async () => {
        const form = Object.fromEntries(new URLSearchParams(body));
        calls.push({ path: req.url ?? '', ...form });
        if (req.url === '/oauth2/revoke') {
          res.writeHead(200).end();
          return;
        }
        if (form.code === 'bad-code' || !next) {
          res.writeHead(400, { 'Content-Type': 'application/json' }).end('{"error":"invalid_grant"}');
          return;
        }
        const access = await ctx().signAccessToken(next.sub);
        const id = await ctx().signIdToken(next.sub, next.email);
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(
          JSON.stringify({
            access_token: access,
            id_token: id,
            refresh_token: 'r1',
            expires_in: 3600,
            token_type: 'Bearer',
          }),
        );
      })();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    calls,
    willReturn: (sub: string, email: string) => (next = { sub, email }),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe('Authentication and access control', () => {
  let ctx: TestContext;
  let org: TestOrg;
  let cognito: Awaited<ReturnType<typeof startFakeCognito>>;

  beforeAll(async () => {
    cognito = await startFakeCognito(() => ctx);
    ctx = await createTestApp(undefined, { COGNITO_DOMAIN: cognito.url });
    await resetDatabase(ctx.db);
    org = await createOrg(ctx, 'Acme Fitness');
  });

  afterAll(async () => {
    await ctx.close();
    await cognito.close();
  });

  it('rejects requests without a token', async () => {
    const response = await ctx.http().get('/api/v1/auth/me').expect(401);
    expect(response.body).toMatchObject({ statusCode: 401, error: 'UNAUTHENTICATED' });
    expect(response.body.requestId).toBeDefined();
  });

  it('rejects a token signed with another key', async () => {
    const { generateKeyPair } = await import('jose');
    const other = await generateKeyPair('RS256');
    const forged = await new SignJWT({ token_use: 'access', client_id: TEST_CLIENT_ID })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setSubject(org.admin.sub)
      .setIssuer(TEST_ISSUER)
      .setExpirationTime('1h')
      .sign(other.privateKey);
    const response = await ctx
      .http()
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${forged}`)
      .expect(401);
    expect(response.body.error).toBe('INVALID_TOKEN');
  });

  it('rejects expired tokens, ID tokens used as access tokens and other app clients', async () => {
    const expired = await ctx.signAccessToken(org.admin.sub, { exp: Math.floor(Date.now() / 1000) - 60 });
    const idToken = await ctx.signIdToken(org.admin.sub, org.admin.email);
    const otherClient = await ctx.signAccessToken(org.admin.sub, { client_id: 'someone-else' });
    for (const token of [expired, idToken, otherClient]) {
      await ctx.http().get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`).expect(401);
    }
  });

  it('rejects a valid sign-in that has no CRM account', async () => {
    const token = await ctx.signAccessToken('00000000-0000-4000-8000-00000000abcd');
    const response = await ctx
      .http()
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    expect(response.body.error).toBe('ACCOUNT_NOT_LINKED');
  });

  it('returns the signed-in user with organisations and roles', async () => {
    const response = await ctx
      .http()
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${org.admin.token}`)
      .expect(200);
    expect(response.body.email).toBe(org.admin.email);
    expect(response.body.organizations).toEqual([
      expect.objectContaining({
        id: org.organizationId,
        name: 'Acme Fitness',
        roles: [{ key: 'admin', name: 'Administrator' }],
      }),
    ]);
  });

  it('exposes public sign-in configuration without secrets', async () => {
    const response = await ctx.http().get('/api/v1/auth/config').expect(200);
    expect(response.body).toEqual({
      configured: true,
      missing: [],
      region: 'ap-southeast-2',
      userPoolId: expect.any(String),
      clientId: TEST_CLIENT_ID,
      domain: cognito.url,
    });
  });

  it('links an invited user on first sign-in through the code exchange', async () => {
    const invited = await ctx.db.user.create({
      data: { email: 'new.person@example.test', name: 'New Person' },
    });
    cognito.willReturn('cognito-sub-new-person', 'new.person@example.test');

    const response = await ctx
      .http()
      .post('/api/v1/auth/token')
      .send({
        code: 'good-code',
        codeVerifier: 'v'.repeat(43),
        redirectUri: 'https://crm.example.test/callback',
      })
      .expect(200);

    expect(response.body).toMatchObject({
      accessToken: expect.any(String),
      refreshToken: 'r1',
      expiresIn: 3600,
    });
    expect(cognito.calls.at(-1)).toMatchObject({
      path: '/oauth2/token',
      grant_type: 'authorization_code',
      client_id: TEST_CLIENT_ID,
      code_verifier: 'v'.repeat(43),
    });
    const linked = await ctx.db.user.findUniqueOrThrow({ where: { id: invited.id } });
    expect(linked.cognitoSub).toBe('cognito-sub-new-person');
    expect(linked.status).toBe('active');
  });

  it('refuses the code exchange for people without an invitation', async () => {
    cognito.willReturn('cognito-sub-stranger', 'stranger@example.test');
    const response = await ctx
      .http()
      .post('/api/v1/auth/token')
      .send({
        code: 'good-code',
        codeVerifier: 'v'.repeat(43),
        redirectUri: 'https://crm.example.test/callback',
      })
      .expect(403);
    expect(response.body.error).toBe('ACCOUNT_NOT_LINKED');
  });

  it('maps an invalid code to 401 and validates the body', async () => {
    await ctx
      .http()
      .post('/api/v1/auth/token')
      .send({
        code: 'bad-code',
        codeVerifier: 'v'.repeat(43),
        redirectUri: 'https://crm.example.test/callback',
      })
      .expect(401);
    const invalid = await ctx.http().post('/api/v1/auth/token').send({ code: 'x' }).expect(400);
    expect(invalid.body.error).toBe('VALIDATION_FAILED');
    expect(invalid.body.details.map((d: { path: string }) => d.path)).toEqual(
      expect.arrayContaining(['codeVerifier', 'redirectUri']),
    );
  });

  it('revokes refresh tokens on logout', async () => {
    await ctx.http().post('/api/v1/auth/logout').send({ refreshToken: 'r1' }).expect(204);
    expect(cognito.calls.at(-1)).toMatchObject({ path: '/oauth2/revoke', token: 'r1' });
  });

  it('blocks disabled users', async () => {
    await ctx.db.user.update({ where: { id: org.admin.userId }, data: { status: 'disabled' } });
    const response = await ctx
      .http()
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${org.admin.token}`)
      .expect(403);
    expect(response.body.error).toBe('ACCOUNT_DISABLED');
    await ctx.db.user.update({ where: { id: org.admin.userId }, data: { status: 'active' } });
  });
});

describe('Sign-in not configured', () => {
  it('answers 503 with details.service "sign_in", so the web app can show its sign-in page', async () => {
    const app = await createTestApp(undefined, { COGNITO_USER_POOL_ID: '', COGNITO_CLIENT_ID: '' });
    try {
      const response = await app
        .http()
        .get('/api/v1/auth/me')
        .set('Authorization', 'Bearer stale.session.token')
        .expect(503);
      expect(response.body).toMatchObject({
        error: 'SERVICE_NOT_CONFIGURED',
        details: { service: 'sign_in' },
      });
    } finally {
      await app.close();
    }
  });
});
