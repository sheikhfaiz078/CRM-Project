import { Injectable, type ExecutionContext } from '@nestjs/common';
import {
  DEFAULT_IPV6_SUBNET_PREFIX,
  normalizeIp,
  ThrottlerGuard,
  type ThrottlerOptions,
  type ThrottlerRequest,
} from '@nestjs/throttler';
import type { Request } from 'express';
import type { Env } from '../config/env';

/** Name of the per-user limit, applied after sign-in has been verified. */
export const USER_THROTTLER = 'user';

function requestOf(context: ExecutionContext): Request {
  return context.switchToHttp().getRequest<Request>();
}

function carriesToken(request: Request): boolean {
  return /^Bearer\s+\S/i.test(request.headers.authorization ?? '');
}

/**
 * Rate limits, counted per endpoint per minute:
 * - "default" runs before authentication and counts per client IP. Anonymous requests (public QR
 *   form, sign-in) get the strict limit; requests that carry a token are counted in a separate,
 *   higher bucket, because a whole office (or the web server, for pages it renders) can share
 *   one address. Forged tokens are still capped by that bucket.
 * - "user" runs after authentication and counts per signed-in user, so one person cannot use up
 *   the allowance of everyone else on their network.
 */
export function throttlers(env: Env): ThrottlerOptions[] {
  return [
    {
      name: 'default',
      ttl: 60_000,
      limit: (context) =>
        carriesToken(requestOf(context))
          ? env.RATE_LIMIT_SIGNED_IN_PER_IP_PER_MINUTE
          : env.RATE_LIMIT_PER_MINUTE,
      // IPv6 addresses are grouped by subnet (as the library does), so rotating them does not help.
      getTracker: (_request, context) => {
        const request = requestOf(context);
        const address = normalizeIp(request.ip ?? 'unknown', DEFAULT_IPV6_SUBNET_PREFIX);
        return `${carriesToken(request) ? 'token:' : ''}${address}`;
      },
    },
    {
      name: USER_THROTTLER,
      ttl: 60_000,
      limit: env.RATE_LIMIT_PER_USER_PER_MINUTE,
      skipIf: (context) => !requestOf(context).identity,
      getTracker: (_request, context) => `user:${requestOf(context).identity?.userId ?? 'unknown'}`,
    },
  ];
}

/**
 * Applies only the per-user limit. Registered after AccessGuard, which sets request.identity;
 * the per-IP limit has already been counted by the ThrottlerGuard that runs first.
 */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  protected override async handleRequest(request: ThrottlerRequest): Promise<boolean> {
    return request.throttler.name === USER_THROTTLER ? super.handleRequest(request) : true;
  }
}
