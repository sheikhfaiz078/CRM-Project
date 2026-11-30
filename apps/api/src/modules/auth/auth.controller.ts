import { Body, Controller, Get, HttpCode, Inject, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { forbidden, conflict } from '../../common/errors';
import type { AuthContext, UserIdentity } from '../../common/request-context';
import { optionalText, phone, text } from '../../common/schemas';
import { ENV, isAuthConfigured, type Env } from '../../config/env';
import { SystemDb } from '../../prisma/tenant-db.service';
import { Ctx, Identity, Member, Public, SignedIn } from '../access/access.decorators';
import { CognitoOAuthService } from './cognito.service';
import { TokenVerifier } from './token-verifier.service';

const tokenExchangeBody = z.object({
  code: z.string().min(1).max(2048).describe('Authorisation code from the Cognito redirect'),
  codeVerifier: z.string().min(43).max(128).describe('PKCE code verifier (RFC 7636)'),
  redirectUri: z.url().describe('The redirect URI used in the authorisation request'),
});
const refreshBody = z.object({ refreshToken: z.string().min(1).max(4096) });
const profileBody = z.object({ name: text(120).optional(), mobile: optionalText(20).pipe(phone.nullish()) });

const PUBLIC_AUTH_LIMIT = { default: { limit: 10, ttl: 60_000 } };

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly oauth: CognitoOAuthService,
    private readonly verifier: TokenVerifier,
    private readonly system: SystemDb,
  ) {}

  @Get('config')
  @Public()
  @ApiOperation({ summary: 'Public sign-in settings for the web app (no secrets)' })
  config() {
    // Names of settings that are not set (never their values), so the sign-in page can say what to fix.
    const missing = (
      ['COGNITO_REGION', 'COGNITO_USER_POOL_ID', 'COGNITO_CLIENT_ID', 'COGNITO_DOMAIN'] as const
    ).filter((key) => !this.env[key]);
    return {
      configured: isAuthConfigured(this.env) && Boolean(this.env.COGNITO_DOMAIN),
      missing,
      region: this.env.COGNITO_REGION,
      userPoolId: this.env.COGNITO_USER_POOL_ID ?? null,
      clientId: this.env.COGNITO_CLIENT_ID ?? null,
      domain: this.env.COGNITO_DOMAIN ?? null,
    };
  }

  @Post('token')
  @Public()
  @Throttle(PUBLIC_AUTH_LIMIT)
  @HttpCode(200)
  @ApiOperation({
    summary: 'Exchange a Cognito authorisation code (PKCE) for tokens',
    description:
      'Called by the Next.js server after the Cognito redirect. Links the Cognito identity to the invited ' +
      'CRM user with the same verified e-mail on first sign-in. Returns 403 when no CRM account exists.',
  })
  async exchange(@Body({ schema: tokenExchangeBody }) body: z.infer<typeof tokenExchangeBody>) {
    const tokens = await this.oauth.exchangeCode(body.code, body.codeVerifier, body.redirectUri);
    if (!tokens.idToken) {
      throw forbidden('The identity provider did not return an ID token', 'ID_TOKEN_MISSING');
    }
    const claims = await this.verifier.verifyIdToken(tokens.idToken);
    await this.linkUser(claims.sub, claims.email, claims.emailVerified);
    return tokens;
  }

  @Post('refresh')
  @Public()
  @Throttle(PUBLIC_AUTH_LIMIT)
  @HttpCode(200)
  @ApiOperation({ summary: 'Get a new access token with a refresh token' })
  refresh(@Body({ schema: refreshBody }) body: z.infer<typeof refreshBody>) {
    return this.oauth.refresh(body.refreshToken);
  }

  @Post('logout')
  @Public()
  @Throttle(PUBLIC_AUTH_LIMIT)
  @HttpCode(204)
  @ApiOperation({ summary: 'Revoke a refresh token (sign out everywhere it was used)' })
  async logout(@Body({ schema: refreshBody }) body: z.infer<typeof refreshBody>): Promise<void> {
    await this.oauth.revoke(body.refreshToken);
  }

  @Get('me')
  @SignedIn()
  @ApiOperation({ summary: 'The signed-in user and the organisations they belong to' })
  async me(@Identity() identity: UserIdentity) {
    const user = await this.system.client.user.findUniqueOrThrow({
      where: { id: identity.userId },
      select: {
        id: true,
        email: true,
        name: true,
        mobile: true,
        status: true,
        lastLoginAt: true,
        memberships: {
          where: { status: 'active', organization: { status: 'active' } },
          select: {
            organization: { select: { id: true, name: true, slug: true } },
            roles: { select: { role: { select: { key: true, name: true } } } },
          },
        },
      },
    });
    const { memberships, ...profile } = user;
    return {
      ...profile,
      organizations: memberships.map((membership) => ({
        ...membership.organization,
        roles: membership.roles.map((link) => link.role),
      })),
    };
  }

  @Get('session')
  @Member()
  @ApiOperation({
    summary: 'The current organisation and your effective permissions in it',
    description:
      'Used by the web app to show only the actions you may take. The API still checks every request.',
  })
  async session(@Ctx() ctx: AuthContext) {
    const organization = await this.system.client.organization.findUniqueOrThrow({
      where: { id: ctx.organizationId },
      select: { id: true, name: true, slug: true, timezone: true },
    });
    return {
      user: { id: ctx.userId, name: ctx.name, email: ctx.email },
      organization,
      permissions: Object.fromEntries(ctx.permissions),
    };
  }

  @Patch('me')
  @SignedIn()
  @ApiOperation({ summary: 'Update your own name or mobile number' })
  async updateProfile(
    @Identity() identity: UserIdentity,
    @Body({ schema: profileBody }) body: z.infer<typeof profileBody>,
  ) {
    return this.system.client.user.update({
      where: { id: identity.userId },
      data: { name: body.name, mobile: body.mobile },
      select: { id: true, email: true, name: true, mobile: true },
    });
  }

  /** First sign-in links the Cognito identity to the invited user with the same verified e-mail. */
  private async linkUser(cognitoSub: string, email: string, emailVerified: boolean): Promise<void> {
    const users = this.system.client.user;
    const existing = await users.findUnique({ where: { cognitoSub } });
    if (existing) {
      if (existing.status === 'disabled') {
        throw forbidden('Your account is disabled', 'ACCOUNT_DISABLED');
      }
      await users.update({ where: { id: existing.id }, data: { lastLoginAt: new Date(), status: 'active' } });
      return;
    }
    if (!emailVerified) {
      throw forbidden('Verify your e-mail address before signing in', 'EMAIL_NOT_VERIFIED');
    }
    const invited = await users.findUnique({ where: { email } });
    if (!invited) {
      throw forbidden(
        'No CRM account exists for this e-mail. Ask an administrator to invite you.',
        'ACCOUNT_NOT_LINKED',
      );
    }
    if (invited.status === 'disabled') {
      throw forbidden('Your account is disabled', 'ACCOUNT_DISABLED');
    }
    if (invited.cognitoSub && invited.cognitoSub !== cognitoSub) {
      throw conflict('ACCOUNT_LINKED_ELSEWHERE', 'This CRM account is already linked to a different sign-in');
    }
    await users.update({
      where: { id: invited.id },
      data: { cognitoSub, status: 'active', lastLoginAt: new Date() },
    });
  }
}
