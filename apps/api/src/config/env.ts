import { z } from 'zod';

/** Treats empty strings (e.g. `FOO=` in a .env file) as "not set". */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

/**
 * Every environment variable the API reads is declared and validated here.
 * The process refuses to start with a missing or malformed value (fail fast),
 * and values are never logged. In AWS the secrets come from Secrets Manager through
 * the ECS task definition; locally from apps/api/.env (git-ignored).
 */
const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    APP_VERSION: z.string().default('0.1.0'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

    // Database -------------------------------------------------------------------------------
    DATABASE_URL: z
      .string()
      .min(1, 'DATABASE_URL is required')
      .refine((value) => /^postgres(ql)?:\/\//.test(value), 'DATABASE_URL must be a postgresql:// URL'),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    /** TLS to PostgreSQL: "verify-full" for Amazon RDS (with DATABASE_SSL_CA_FILE), "disable" locally. */
    DATABASE_SSL: z.enum(['disable', 'require', 'verify-full']).default('disable'),
    /** Path to the RDS CA bundle (global-bundle.pem) when DATABASE_SSL=verify-full. */
    DATABASE_SSL_CA_FILE: optional(z.string()),

    // HTTP -----------------------------------------------------------------------------------
    /** Comma-separated list of browser origins allowed to call the API. */
    CORS_ORIGINS: z
      .string()
      .default('http://localhost:3000')
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean),
      ),
    /** Requests per minute per client before HTTP 429. */
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(120),
    /** Public base URL of the web app; used for QR enquiry links (/q/{code}). */
    PUBLIC_WEB_URL: z.url().default('http://localhost:3000'),
    /**
     * Which proxies may set X-Forwarded-For (Express "trust proxy"), so rate limits see the real
     * client IP behind the web server / load balancer. Never trust public addresses.
     */
    TRUST_PROXY: z.string().default('loopback, linklocal, uniquelocal'),

    // Public QR enquiry form ------------------------------------------------------------------
    /** Minimum seconds between loading the form and submitting it (bots submit instantly). */
    QR_FORM_MIN_FILL_SECONDS: z.coerce.number().int().min(0).max(60).default(3),

    // Follow-up reminders ---------------------------------------------------------------------
    /** Send the in-app reminder this many minutes before a follow-up is due. */
    FOLLOW_UP_REMINDER_MINUTES: z.coerce.number().int().min(0).max(1440).default(15),
    /** Run the reminder job in this process (turn off on extra API instances if preferred). */
    REMINDERS_ENABLED: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),

    // Authentication (Amazon Cognito) -----------------------------------------------------------
    COGNITO_REGION: z.string().default('ap-southeast-2'),
    COGNITO_USER_POOL_ID: optional(z.string().regex(/^[\w-]+_[0-9A-Za-z]+$/, 'not a Cognito user pool id')),
    /** App client id (public client, authorisation code + PKCE). */
    COGNITO_CLIENT_ID: optional(z.string().min(1)),
    /** Hosted UI / OAuth domain, e.g. https://crm-dev.auth.ap-southeast-2.amazoncognito.com */
    COGNITO_DOMAIN: optional(z.url()),
    /**
     * TESTS ONLY: a JSON Web Key Set used instead of Cognito's published keys, so automated tests
     * can sign tokens locally. Rejected outside NODE_ENV=test.
     */
    AUTH_TEST_JWKS: optional(z.string()),

    // Secrets at rest ----------------------------------------------------------------------------
    /** Base64-encoded 32-byte key for AES-256-GCM encryption of stored third-party tokens. */
    DATA_ENCRYPTION_KEY: optional(
      z
        .string()
        .refine((value) => Buffer.from(value, 'base64').length === 32, 'must be 32 bytes, base64-encoded'),
    ),

    // WhatsApp Business Cloud API --------------------------------------------------------------
    WHATSAPP_GRAPH_BASE_URL: z.url().default('https://graph.facebook.com'),
    WHATSAPP_GRAPH_VERSION: z
      .string()
      .regex(/^v\d+\.\d+$/)
      .default('v23.0'),

    // E-mail (Amazon SES) ---------------------------------------------------------------------
    AWS_REGION: z.string().default('ap-southeast-2'),
    /** Verified SES sender. When unset, sending e-mail returns 503 (not configured). */
    EMAIL_FROM_ADDRESS: optional(z.email()),
    EMAIL_FROM_NAME: optional(z.string().max(100)),
  })
  .superRefine((env, ctx) => {
    if (env.AUTH_TEST_JWKS && env.NODE_ENV !== 'test') {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_TEST_JWKS'],
        message: 'is only allowed when NODE_ENV=test',
      });
    }
    if (env.NODE_ENV === 'production') {
      for (const key of ['COGNITO_USER_POOL_ID', 'COGNITO_CLIENT_ID', 'COGNITO_DOMAIN'] as const) {
        if (!env[key]) {
          ctx.addIssue({ code: 'custom', path: [key], message: 'is required in production' });
        }
      }
      if (env.DATABASE_SSL === 'disable') {
        ctx.addIssue({
          code: 'custom',
          path: ['DATABASE_SSL'],
          message: 'must not be "disable" in production',
        });
      }
    }
    if (env.DATABASE_SSL === 'verify-full' && !env.DATABASE_SSL_CA_FILE) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_SSL_CA_FILE'],
        message: 'is required when DATABASE_SSL=verify-full',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid API configuration:\n${problems.join('\n')}`);
  }
  return result.data;
}

/** True when Cognito sign-in is configured. */
export function isAuthConfigured(env: Env): boolean {
  return Boolean(env.COGNITO_USER_POOL_ID && env.COGNITO_CLIENT_ID);
}

export const ENV = Symbol('ENV');
