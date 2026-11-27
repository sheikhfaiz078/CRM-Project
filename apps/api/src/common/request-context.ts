import type { PermissionScope } from '@crm/db';
import type { PermissionKey } from '../modules/access/permission-catalog';

/** Who is calling and in which organisation. Built by the AccessGuard for every request. */
export interface AuthContext {
  userId: string;
  email: string;
  name: string;
  organizationId: string;
  membershipId: string;
  timezone: string;
  /** Effective permissions (union of all roles; the widest scope wins). */
  permissions: ReadonlyMap<PermissionKey, PermissionScope>;
  requestId?: string;
  ip?: string;
  userAgent?: string;
  /** Lazily computed user ids of the caller and everyone reporting to them. */
  teamUserIds?: string[];
}

/** A signed-in user who may not have chosen (or belong to) an organisation yet. */
export interface UserIdentity {
  userId: string;
  email: string;
  name: string;
  cognitoSub: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
      identity?: UserIdentity;
    }
  }
}
