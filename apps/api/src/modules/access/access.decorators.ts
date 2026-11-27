import { applyDecorators, createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiResponse } from '@nestjs/swagger';
import type { Request } from 'express';
import type { AuthContext, UserIdentity } from '../../common/request-context';
import type { PermissionKey } from './permission-catalog';

export const ACCESS_POLICY = 'crm:access-policy';

export type AccessPolicy =
  | { kind: 'public' }
  /** Signed in with a linked CRM user; no organisation needed (e.g. /auth/me). */
  | { kind: 'user' }
  /** Signed in and an active member of the selected organisation. */
  | { kind: 'member' }
  /** Member with the given permission. */
  | { kind: 'permission'; permission: PermissionKey };

const ORG_HEADER = ApiHeader({
  name: 'X-Organization-Id',
  required: false,
  description: 'Organisation to act in. Optional when the user belongs to exactly one organisation.',
});

const COMMON_ERRORS = [
  ApiResponse({ status: '2XX', description: 'Success' }),
  ApiResponse({ status: 400, description: 'Validation failed (`VALIDATION_FAILED`)' }),
  ApiResponse({ status: 401, description: 'Missing, invalid or expired access token' }),
  ApiResponse({ status: 429, description: 'Too many requests' }),
];

/** Errors any organisation endpoint can return. */
const MEMBER_ERRORS = [
  ApiResponse({ status: 404, description: 'Not found, or belongs to another organisation (`NOT_FOUND`)' }),
  ApiResponse({
    status: 409,
    description: 'Conflict with the current state, e.g. `DUPLICATE`, `INVALID_STATUS`',
  }),
  ApiResponse({ status: 422, description: 'Business rule not met; `error` names the rule' }),
];

/** No sign-in required (public QR form, webhooks, health). */
export const Public = () => SetMetadata(ACCESS_POLICY, { kind: 'public' } satisfies AccessPolicy);

/** Any signed-in user with a CRM account. */
export const SignedIn = () =>
  applyDecorators(
    SetMetadata(ACCESS_POLICY, { kind: 'user' } satisfies AccessPolicy),
    ApiBearerAuth(),
    ...COMMON_ERRORS,
  );

/** Any active member of the organisation. */
export const Member = () =>
  applyDecorators(
    SetMetadata(ACCESS_POLICY, { kind: 'member' } satisfies AccessPolicy),
    ApiBearerAuth(),
    ORG_HEADER,
    ...COMMON_ERRORS,
    ...MEMBER_ERRORS,
    ApiResponse({ status: 403, description: 'Not a member of the organisation' }),
  );

/** Member holding the permission (any scope). Services apply the scope to the data. */
export const RequirePermission = (permission: PermissionKey) =>
  applyDecorators(
    SetMetadata(ACCESS_POLICY, { kind: 'permission', permission } satisfies AccessPolicy),
    ApiBearerAuth(),
    ORG_HEADER,
    ...COMMON_ERRORS,
    ...MEMBER_ERRORS,
    ApiResponse({ status: 403, description: `Requires the \`${permission}\` permission` }),
  );

/** The caller's organisation context (set by the AccessGuard). */
export const Ctx = createParamDecorator((_data: unknown, context: ExecutionContext): AuthContext => {
  const request = context.switchToHttp().getRequest<Request>();
  if (!request.auth) {
    throw new Error('Ctx used on an endpoint without a member policy');
  }
  return request.auth;
});

/** The signed-in user (set by the AccessGuard for `SignedIn` and stricter policies). */
export const Identity = createParamDecorator((_data: unknown, context: ExecutionContext): UserIdentity => {
  const request = context.switchToHttp().getRequest<Request>();
  if (!request.identity) {
    throw new Error('Identity used on a public endpoint');
  }
  return request.identity;
});
