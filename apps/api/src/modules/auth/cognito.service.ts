import {
  AdminCreateUserCommand,
  CognitoIdentityProviderClient,
  UsernameExistsException,
} from '@aws-sdk/client-cognito-identity-provider';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { notConfigured, unauthorized, upstreamFailed } from '../../common/errors';
import { ENV, type Env } from '../../config/env';

export interface CognitoTokens {
  accessToken: string;
  idToken?: string;
  refreshToken?: string;
  expiresIn: number;
  tokenType: string;
}

/** Result of asking the identity provider to create a sign-in for an invited user. */
export type IdentityInvitation = 'sent' | 'already_registered' | 'not_configured' | 'failed';

/** Creates Cognito sign-ins for invited users. Replaced by a fake in tests. */
export abstract class IdentityAdmin {
  abstract inviteUser(email: string, name: string): Promise<IdentityInvitation>;
}

@Injectable()
export class CognitoIdentityAdmin extends IdentityAdmin {
  private readonly logger = new Logger(CognitoIdentityAdmin.name);
  private readonly client?: CognitoIdentityProviderClient;

  constructor(@Inject(ENV) private readonly env: Env) {
    super();
    // Never call AWS from automated tests; tests inject a fake instead.
    if (env.COGNITO_USER_POOL_ID && env.NODE_ENV !== 'test') {
      this.client = new CognitoIdentityProviderClient({ region: env.COGNITO_REGION });
    }
  }

  async inviteUser(email: string, name: string): Promise<IdentityInvitation> {
    if (!this.client) {
      return 'not_configured';
    }
    try {
      await this.client.send(
        new AdminCreateUserCommand({
          UserPoolId: this.env.COGNITO_USER_POOL_ID,
          Username: email,
          UserAttributes: [
            { Name: 'email', Value: email },
            { Name: 'email_verified', Value: 'true' },
            { Name: 'name', Value: name },
          ],
          DesiredDeliveryMediums: ['EMAIL'],
        }),
      );
      return 'sent';
    } catch (error) {
      if (error instanceof UsernameExistsException) {
        return 'already_registered';
      }
      this.logger.error({ err: error }, 'Cognito AdminCreateUser failed');
      return 'failed';
    }
  }
}

/**
 * OAuth 2.0 calls to the Cognito domain: authorisation-code exchange (with PKCE), refresh and
 * revocation. The browser never sees the token endpoint; the Next.js server calls these routes
 * and keeps the tokens in HttpOnly cookies.
 */
@Injectable()
export class CognitoOAuthService {
  constructor(@Inject(ENV) private readonly env: Env) {}

  get configured(): boolean {
    return Boolean(this.env.COGNITO_DOMAIN && this.env.COGNITO_CLIENT_ID);
  }

  exchangeCode(code: string, codeVerifier: string, redirectUri: string): Promise<CognitoTokens> {
    return this.tokenRequest({
      grant_type: 'authorization_code',
      code,
      code_verifier: codeVerifier,
      redirect_uri: redirectUri,
    });
  }

  refresh(refreshToken: string): Promise<CognitoTokens> {
    return this.tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken });
  }

  async revoke(refreshToken: string): Promise<void> {
    const response = await this.post('/oauth2/revoke', { token: refreshToken });
    if (!response.ok && response.status !== 400) {
      throw upstreamFailed('Amazon Cognito', `token revocation failed (${response.status})`);
    }
  }

  private async tokenRequest(form: Record<string, string>): Promise<CognitoTokens> {
    const response = await this.post('/oauth2/token', form);
    if (response.status === 400 || response.status === 401) {
      throw unauthorized('The sign-in code or refresh token is invalid or expired', 'INVALID_GRANT');
    }
    if (!response.ok) {
      throw upstreamFailed('Amazon Cognito', `token endpoint returned ${response.status}`);
    }
    const body = (await response.json()) as Record<string, unknown>;
    if (typeof body.access_token !== 'string') {
      throw upstreamFailed('Amazon Cognito', 'token response had no access token');
    }
    return {
      accessToken: body.access_token,
      idToken: typeof body.id_token === 'string' ? body.id_token : undefined,
      refreshToken: typeof body.refresh_token === 'string' ? body.refresh_token : undefined,
      expiresIn: typeof body.expires_in === 'number' ? body.expires_in : 3600,
      tokenType: typeof body.token_type === 'string' ? body.token_type : 'Bearer',
    };
  }

  private post(path: string, form: Record<string, string>): Promise<Response> {
    if (!this.configured) {
      throw notConfigured('Sign-in (Amazon Cognito)');
    }
    return fetch(new URL(path, this.env.COGNITO_DOMAIN), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: this.env.COGNITO_CLIENT_ID as string, ...form }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {
      throw upstreamFailed('Amazon Cognito', 'could not reach the token endpoint');
    });
  }
}
