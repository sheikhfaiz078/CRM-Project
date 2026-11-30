import 'server-only';
import { z } from 'zod';

/**
 * Server-side configuration for the web app. Never import this file from a client component:
 * `server-only` turns that mistake into a build error.
 */
const serverEnvSchema = z.object({
  /** Base URL the Next.js server uses to reach the NestJS API (internal network in AWS). */
  API_INTERNAL_URL: z.url().default('http://localhost:4000'),
  /**
   * Public address people use (e.g. https://crm.example.com). Behind CloudFront and the load
   * balancer the request's own host and scheme are internal, so sign-in redirects use this instead.
   */
  PUBLIC_WEB_URL: z.url().optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function serverEnv(): ServerEnv {
  return serverEnvSchema.parse({
    API_INTERNAL_URL: process.env.API_INTERNAL_URL || undefined,
    PUBLIC_WEB_URL: process.env.PUBLIC_WEB_URL || undefined,
  });
}

/** The origin for links and redirects people follow: PUBLIC_WEB_URL when set, else the request's. */
export function publicOrigin(requestOrigin: string): string {
  const configured = serverEnv().PUBLIC_WEB_URL;
  return configured ? new URL(configured).origin : requestOrigin;
}
