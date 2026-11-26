import 'server-only';
import { z } from 'zod';

/**
 * Server-side configuration for the web app. Never import this file from a client component:
 * `server-only` turns that mistake into a build error.
 */
const serverEnvSchema = z.object({
  /** Base URL the Next.js server uses to reach the NestJS API (internal network in AWS). */
  API_INTERNAL_URL: z.url().default('http://localhost:4000'),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function serverEnv(): ServerEnv {
  return serverEnvSchema.parse({
    API_INTERNAL_URL: process.env.API_INTERNAL_URL || undefined,
  });
}
