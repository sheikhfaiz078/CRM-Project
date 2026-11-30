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
    /** Human-readable logs (needs the pino-pretty dev dependency). Default: on in development only. */
    LOG_PRETTY: optional(z.enum(['true', 'false']).transform((value) => value === 'true')),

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

    // File storage ---------------------------------------------------------------------------
    /** Private S3 bucket for uploaded files (AWS). When unset, file contents are kept in PostgreSQL. */
    FILES_BUCKET: optional(z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, 'not an S3 bucket name')),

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
    /**
     * Requests per minute, per endpoint, before HTTP 429. Anonymous requests are counted per
     * client IP; signed-in requests per user (RATE_LIMIT_PER_USER_PER_MINUTE), with a higher
     * per-IP ceiling (RATE_LIMIT_SIGNED_IN_PER_IP_PER_MINUTE) because a whole office can share one
     * address.
     */
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(120),
    RATE_LIMIT_PER_USER_PER_MINUTE: z.coerce.number().int().min(1).default(120),
    RATE_LIMIT_SIGNED_IN_PER_IP_PER_MINUTE: z.coerce.number().int().min(1).default(1200),
    /** Public base URL of the web app; used for QR enquiry links (/q/{code}). */
    PUBLIC_WEB_URL: z.url().default('http://localhost:3000'),
    /**
     * Public base URL of this API as Meta and Amazon SNS reach it (e.g. https://crm.example.com).
     * Only used to show the full webhook addresses in Settings; webhooks work without it.
     */
    PUBLIC_API_URL: optional(z.url()),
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
    /**
     * Run the job that retries WhatsApp messages Meta could not take because of a temporary
     * problem (rate limit, outage). Turn off on extra API instances if preferred.
     */
    MESSAGE_RETRY_ENABLED: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),

    // E-mail (Amazon SES) ---------------------------------------------------------------------
    AWS_REGION: z.string().default('ap-southeast-2'),
    /** Verified SES sender. When unset, sending e-mail returns 503 (not configured). */
    EMAIL_FROM_ADDRESS: optional(z.email()),
    EMAIL_FROM_NAME: optional(z.string().max(100)),
    /** SES configuration set that publishes delivery events (send, delivery, bounce, complaint) to SNS. */
    SES_CONFIGURATION_SET: optional(z.string().regex(/^[\w-]{1,64}$/, 'not a configuration set name')),
    /**
     * ARN of the SNS topic that receives the SES events. Only notifications from this topic are
     * accepted by POST /api/v1/webhooks/ses; when unset the endpoint answers 503.
     */
    SES_EVENTS_TOPIC_ARN: optional(
      z.string().regex(/^arn:aws(-[a-z]+)?:sns:[a-z0-9-]+:\d{12}:[\w-]{1,256}$/, 'not an SNS topic ARN'),
    ),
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

/**
 * In AWS the database password comes from the RDS secret as separate values (DB_HOST, DB_PORT,
 * DB_NAME, DB_USER, DB_PASSWORD), so it never appears in a task definition; the URL is built here.
 */
export function databaseUrlFromParts(source: Record<string, string | undefined>): string | undefined {
  const { DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD } = source;
  if (!DB_HOST || !DB_NAME || !DB_USER || !DB_PASSWORD) {
    return undefined;
  }
  const url = new URL(`postgresql://${DB_HOST}:${DB_PORT || '5432'}/${encodeURIComponent(DB_NAME)}`);
  url.username = encodeURIComponent(DB_USER);
  url.password = encodeURIComponent(DB_PASSWORD);
  return url.toString();
}

export function parseEnv(source: Record<string, string | undefined>): Env {
  const prepared = source.DATABASE_URL ? source : { ...source, DATABASE_URL: databaseUrlFromParts(source) };
  const result = envSchema.safeParse(prepared);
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
