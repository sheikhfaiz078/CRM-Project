import 'server-only';
import { publicApi } from './api';

export interface AuthConfig {
  configured: boolean;
  region: string;
  userPoolId: string | null;
  clientId: string | null;
  domain: string | null;
}

/** Public sign-in settings from the API (no secrets). `null` when the API is unreachable. */
export async function getAuthConfig(): Promise<AuthConfig | null> {
  return publicApi<AuthConfig>('/auth/config').catch(() => null);
}

/** Only same-site relative paths are allowed as a post-sign-in destination (no open redirects). */
export function safeNext(value: string | null | undefined): string {
  return value && value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\') ? value : '/';
}
