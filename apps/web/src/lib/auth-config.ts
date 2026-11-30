import 'server-only';
import { publicApi } from './api';

export interface AuthConfig {
  configured: boolean;
  /** Names of the API settings that are not set (never their values). */
  missing?: string[];
  region: string;
  userPoolId: string | null;
  clientId: string | null;
  domain: string | null;
}

/** Public sign-in settings from the API (no secrets). `null` when the API is unreachable. */
export async function getAuthConfig(): Promise<AuthConfig | null> {
  return publicApi<AuthConfig>('/auth/config').catch(() => null);
}

export { safeNext } from './safe-next';
