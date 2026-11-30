import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import { createPrismaClient, type PrismaClient } from '@crm/db';
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../../src/app.module';
import { ENV, type Env } from '../../src/config/env';
import {
  IdentityAdmin,
  type IdentityInvitation,
  type PasswordReset,
} from '../../src/modules/auth/cognito.service';
import { APP_CREATE_OPTIONS, setupApp } from '../../src/setup-app';

export const TEST_POOL_ID = 'ap-southeast-2_TestPool';
export const TEST_CLIENT_ID = 'test-client-id';
export const TEST_ISSUER = `https://cognito-idp.ap-southeast-2.amazonaws.com/${TEST_POOL_ID}`;

/** Records invitations and password resets instead of calling Amazon Cognito. */
export class FakeIdentityAdmin extends IdentityAdmin {
  readonly invited: { email: string; name: string }[] = [];
  /** Mobile numbers passed with invitations, by e-mail. */
  readonly phones = new Map<string, string | null | undefined>();
  readonly resent: string[] = [];
  readonly resets: string[] = [];
  result: IdentityInvitation = 'sent';
  resetResult: PasswordReset = 'sent';

  async inviteUser(email: string, name: string, phone?: string | null): Promise<IdentityInvitation> {
    this.invited.push({ email, name });
    this.phones.set(email, phone);
    return this.result;
  }

  async resendInvitation(email: string): Promise<IdentityInvitation> {
    this.resent.push(email);
    return this.result;
  }

  async resetPassword(username: string): Promise<PasswordReset> {
    this.resets.push(username);
    return this.resetResult;
  }
}

export interface TestContext {
  app: INestApplication<App>;
  /** Database owner connection for arranging and inspecting data (bypasses RLS). */
  db: PrismaClient;
  identityAdmin: FakeIdentityAdmin;
  env: Env;
  http: () => ReturnType<typeof request>;
  signAccessToken: (sub: string, overrides?: Record<string, unknown>) => Promise<string>;
  signIdToken: (sub: string, email: string, overrides?: Record<string, unknown>) => Promise<string>;
  privateKey: CryptoKey;
  close: () => Promise<void>;
}

let keys: { privateKey: CryptoKey; jwks: string } | undefined;

async function testKeys() {
  if (!keys) {
    const pair = await generateKeyPair('RS256', { extractable: true });
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test-key', alg: 'RS256', use: 'sig' };
    keys = { privateKey: pair.privateKey, jwks: JSON.stringify({ keys: [jwk] }) };
  }
  return keys;
}

/**
 * Starts the real application (all modules, guards, pipes and filters) against the crm_test
 * database, with Cognito replaced by locally signed tokens.
 */
export async function createTestApp(
  configure: (builder: TestingModuleBuilder) => TestingModuleBuilder = (builder) => builder,
  envOverrides: Record<string, string> = {},
): Promise<TestContext> {
  const { privateKey, jwks } = await testKeys();
  Object.assign(process.env, {
    COGNITO_REGION: 'ap-southeast-2',
    COGNITO_USER_POOL_ID: TEST_POOL_ID,
    COGNITO_CLIENT_ID: TEST_CLIENT_ID,
    AUTH_TEST_JWKS: jwks,
    DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    PUBLIC_WEB_URL: 'https://crm.example.test',
    // Tests submit forms instantly; the journey test sets a real minimum fill time.
    QR_FORM_MIN_FILL_SECONDS: '0',
    ...envOverrides,
  });

  const identityAdmin = new FakeIdentityAdmin();
  const moduleRef = await configure(
    Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(IdentityAdmin)
      .useValue(identityAdmin),
  ).compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>({
    ...APP_CREATE_OPTIONS,
    logger: false,
  });
  const env = app.get<Env>(ENV);
  setupApp(app, env);
  await app.init();

  const db = createPrismaClient({ connectionString: env.DATABASE_URL, maxConnections: 4 });

  const sign = (claims: Record<string, unknown>, sub: string) => {
    const jwt = new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setSubject(sub)
      .setIssuer(TEST_ISSUER)
      .setIssuedAt();
    if (claims.exp === undefined) {
      jwt.setExpirationTime('1h');
    }
    return jwt.sign(privateKey);
  };

  return {
    app,
    db,
    identityAdmin,
    env,
    privateKey,
    http: () => request(app.getHttpServer()),
    signAccessToken: (sub, overrides = {}) =>
      sign({ token_use: 'access', client_id: TEST_CLIENT_ID, scope: 'openid email', ...overrides }, sub),
    signIdToken: (sub, email, overrides = {}) =>
      sign({ token_use: 'id', aud: TEST_CLIENT_ID, email, email_verified: true, ...overrides }, sub),
    close: async () => {
      await db.$disconnect();
      await app.close();
    },
  };
}
