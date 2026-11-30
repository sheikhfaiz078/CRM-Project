import { Inject, Injectable } from '@nestjs/common';
import {
  createLocalJWKSet,
  createRemoteJWKSet,
  jwtVerify,
  type JWTPayload,
  type JWTVerifyGetKey,
} from 'jose';
import { notConfigured, unauthorized } from '../../common/errors';
import { ENV, isAuthConfigured, type Env } from '../../config/env';

export interface VerifiedAccessToken {
  sub: string;
}

export interface VerifiedIdToken {
  sub: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}

/**
 * Verifies Amazon Cognito JWTs: RS256 signature against the user pool's published keys (JWKS,
 * cached), issuer, expiry, token use and app client. Tests use the same code with a local key set.
 */
@Injectable()
export class TokenVerifier {
  private readonly keys?: JWTVerifyGetKey;
  private readonly issuer?: string;

  constructor(@Inject(ENV) private readonly env: Env) {
    if (isAuthConfigured(env)) {
      this.issuer = `https://cognito-idp.${env.COGNITO_REGION}.amazonaws.com/${env.COGNITO_USER_POOL_ID}`;
      this.keys = env.AUTH_TEST_JWKS
        ? createLocalJWKSet(JSON.parse(env.AUTH_TEST_JWKS) as Parameters<typeof createLocalJWKSet>[0])
        : createRemoteJWKSet(new URL(`${this.issuer}/.well-known/jwks.json`), {
            cooldownDuration: 30_000,
            cacheMaxAge: 600_000,
          });
    }
  }

  get issuerUrl(): string | undefined {
    return this.issuer;
  }

  async verifyAccessToken(token: string): Promise<VerifiedAccessToken> {
    const payload = await this.verify(token);
    if (payload.token_use !== 'access' || payload.client_id !== this.env.COGNITO_CLIENT_ID) {
      throw unauthorized('Invalid access token', 'INVALID_TOKEN');
    }
    return { sub: payload.sub as string };
  }

  async verifyIdToken(token: string): Promise<VerifiedIdToken> {
    const payload = await this.verify(token, this.env.COGNITO_CLIENT_ID);
    if (payload.token_use !== 'id' || typeof payload.email !== 'string') {
      throw unauthorized('Invalid ID token', 'INVALID_TOKEN');
    }
    return {
      sub: payload.sub as string,
      email: payload.email.toLowerCase(),
      emailVerified: payload.email_verified === true || payload.email_verified === 'true',
      name: typeof payload.name === 'string' ? payload.name : undefined,
    };
  }

  private async verify(token: string, audience?: string): Promise<JWTPayload> {
    if (!this.keys) {
      throw notConfigured('Sign-in (Amazon Cognito)', { service: 'sign_in' });
    }
    try {
      const { payload } = await jwtVerify(token, this.keys, {
        issuer: this.issuer,
        audience,
        algorithms: ['RS256'],
        clockTolerance: 5,
      });
      if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
        throw new Error('missing subject');
      }
      return payload;
    } catch {
      throw unauthorized('Invalid or expired token', 'INVALID_TOKEN');
    }
  }
}
