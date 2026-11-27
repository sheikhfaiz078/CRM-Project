import 'server-only';
import { cache } from 'react';
import { api } from './api';
import type { Scope, Session } from './types';

/** The signed-in user, organisation and permissions; fetched once per request. */
export const getSession = cache(() => api<Session>('/auth/session'));

export function can(session: Session, permission: string): boolean {
  return permission in session.permissions;
}

export function scopeOf(session: Session, permission: string): Scope | undefined {
  return session.permissions[permission];
}
