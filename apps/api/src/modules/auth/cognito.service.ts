import { randomUUID } from 'node:crypto';
import {
  AdminCreateUserCommand,
  AdminResetUserPasswordCommand,
  CognitoIdentityProviderClient,
  InvalidParameterException,
  UsernameExistsException,
  UserNotFoundException,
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

/**
 * Result of asking the identity provider to create a sign-in for an invited user.
 * `phone_required`: the user pool requires a mobile number and none was given.
 */
export type IdentityInvitation =
  'sent' | 'already_registered' | 'not_configured' | 'phone_required' | 'failed';

/** Result of asking the identity provider to send a password-reset code. */
export type PasswordReset = 'sent' | 'not_registered' | 'not_configured' | 'failed';

/** Creates Cognito sign-ins and starts password resets. Replaced by a fake in tests. */
export abstract class IdentityAdmin {
  /** `phone` in E.164 (+919812345678) when known; some user pools require it. */
  abstract inviteUser(email: string, name: string, phone?: string | null): Promise<IdentityInvitation>;
  /** Sends the invitation e-mail again with a new temporary password (user has not signed in yet). */
  abstract resendInvitation(email: string): Promise<IdentityInvitation>;
  /** Cognito e-mails a reset code; the CRM never sees or sets passwords. `username` may be the sub. */
  abstract resetPassword(username: string): Promise<PasswordReset>;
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

  async inviteUser(email: string, name: string, phone?: string | null): Promise<IdentityInvitation> {
    if (!this.client) {
      return 'not_configured';
    }
    try {
      await this.client.send(
        new AdminCreateUserCommand({
          UserPoolId: this.env.COGNITO_USER_POOL_ID,
          // Pools that sign in with an e-mail alias refuse an e-mail address as the user name, so the
          // user name is generated; people sign in with their e-mail address.
          Username: `crm-${randomUUID()}`,
          UserAttributes: [
            { Name: 'email', Value: email },
            { Name: 'email_verified', Value: 'true' },
            { Name: 'name', Value: name },
            ...(phone ? [{ Name: 'phone_number', Value: phone }] : []),
          ],
          DesiredDeliveryMediums: ['EMAIL'],
        }),
      );
      return 'sent';
    } catch (error) {
      if (error instanceof UsernameExistsException || isAliasTaken(error)) {
        return 'already_registered';
      }
      if (error instanceof InvalidParameterException && /phone/i.test(error.message)) {
        return 'phone_required';
      }
      this.logger.error({ err: error }, 'Cognito AdminCreateUser failed');
      return 'failed';
    }
  }

  async resendInvitation(email: string): Promise<IdentityInvitation> {
    if (!this.client) {
      return 'not_configured';
    }
    try {
      await this.client.send(
        new AdminCreateUserCommand({
          UserPoolId: this.env.COGNITO_USER_POOL_ID,
          Username: email,
          MessageAction: 'RESEND',
          DesiredDeliveryMediums: ['EMAIL'],
        }),
      );
      return 'sent';
    } catch (error) {
      this.logger.error({ err: error }, 'Cognito invitation resend failed');
      return 'failed';
    }
  }

  async resetPassword(username: string): Promise<PasswordReset> {
    if (!this.client) {
      return 'not_configured';
    }
    try {
      await this.client.send(
        new AdminResetUserPasswordCommand({ UserPoolId: this.env.COGNITO_USER_POOL_ID, Username: username }),
      );
      return 'sent';
    } catch (error) {
      if (error instanceof UserNotFoundException) {
        return 'not_registered';
      }
      this.logger.error({ err: error }, 'Cognito AdminResetUserPassword failed');
      return 'failed';
    }
  }
}

/** Cognito reports an e-mail already used as another user's alias this way. */
function isAliasTaken(error: unknown): boolean {
  return error instanceof Error && error.name === 'AliasExistsException';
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
      throw notConfigured('Sign-in (Amazon Cognito)', { service: 'sign_in' });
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
