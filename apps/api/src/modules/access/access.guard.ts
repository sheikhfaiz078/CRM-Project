import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { forbidden, unauthorized } from '../../common/errors';
import { TokenVerifier } from '../auth/token-verifier.service';
import { ACCESS_POLICY, type AccessPolicy } from './access.decorators';
import { SessionService } from './session.service';

/**
 * Global guard: every route must declare an access policy (deny by default).
 * 1. Verifies the Cognito access token.  2. Resolves the CRM user.
 * 3. Resolves the organisation membership.  4. Checks the required permission.
 */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly verifier: TokenVerifier,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') {
      return true;
    }
    const policy = this.reflector.getAllAndOverride<AccessPolicy | undefined>(ACCESS_POLICY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!policy) {
      throw forbidden('This endpoint has no access policy', 'NO_ACCESS_POLICY');
    }
    if (policy.kind === 'public') {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const header = request.headers.authorization ?? '';
    const match = /^Bearer\s+([\w-]+\.[\w-]+\.[\w-]+)$/.exec(header);
    if (!match) {
      throw unauthorized();
    }
    const token = await this.verifier.verifyAccessToken(match[1]);
    request.identity = await this.sessions.identity(token.sub);
    if (policy.kind === 'user') {
      return true;
    }

    const orgHeader = request.headers['x-organization-id'];
    const member = await this.sessions.memberContext(
      request.identity,
      typeof orgHeader === 'string' ? orgHeader : undefined,
    );
    request.auth = {
      ...member,
      requestId: request.id === undefined ? undefined : String(request.id as string | number),
      ip: request.ip,
      userAgent: request.headers['user-agent']?.slice(0, 300),
    };
    if (policy.kind === 'permission' && !member.permissions.has(policy.permission)) {
      throw forbidden(`Requires the ${policy.permission} permission`);
    }
    return true;
  }
}
