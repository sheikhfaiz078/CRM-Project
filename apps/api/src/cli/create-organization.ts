/**
 * Creates an organisation with its default roles, company settings and first administrator.
 *
 *   pnpm --filter @crm/api org:create -- --name "Acme Fitness" --slug acme-fitness \
 *        --admin-email owner@acme.example --admin-name "Asha Rao"
 *
 * The administrator then signs in with Amazon Cognito using the same e-mail address; the first
 * sign-in links the Cognito identity to this account. No password is created or stored here.
 */
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { createPrismaClient } from '@crm/db';
import { z } from 'zod';
import { parseEnv } from '../config/env';
import { setupOrganization } from '../modules/core/organization-setup';

const argsSchema = z.object({
  name: z.string().trim().min(2).max(200),
  slug: z
    .string()
    .regex(/^[a-z0-9](?:[a-z0-9-]{1,78}[a-z0-9])$/, 'use 3-80 lower-case letters, digits and hyphens'),
  'admin-email': z.email(),
  'admin-name': z.string().trim().min(2).max(120),
  timezone: z.string().default('Asia/Kolkata'),
});

async function main(): Promise<void> {
  if (existsSync('.env')) {
    process.loadEnvFile('.env');
  }
  const env = parseEnv(process.env);
  const { values } = parseArgs({
    options: {
      name: { type: 'string' },
      slug: { type: 'string' },
      'admin-email': { type: 'string' },
      'admin-name': { type: 'string' },
      timezone: { type: 'string' },
    },
  });
  const parsed = argsSchema.safeParse(values);
  if (!parsed.success) {
    process.stderr.write(
      `Invalid arguments:\n${parsed.error.issues.map((i) => `  --${i.path.join('.')}: ${i.message}`).join('\n')}\n`,
    );
    process.exitCode = 1;
    return;
  }
  const args = parsed.data;
  const client = createPrismaClient({
    connectionString: env.DATABASE_URL,
    maxConnections: 2,
    ssl: env.DATABASE_SSL,
    sslCaFile: env.DATABASE_SSL_CA_FILE,
  });
  try {
    const result = await setupOrganization(client, {
      name: args.name,
      slug: args.slug,
      timezone: args.timezone,
      admin: { email: args['admin-email'], name: args['admin-name'] },
    });
    process.stdout.write(
      `Organisation created: ${args.name} (${result.organizationId})\n` +
        `Administrator: ${args['admin-email'].toLowerCase()} - sign in with Cognito using this e-mail address.\n`,
    );
  } finally {
    await client.$disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`Failed: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}\n`);
  process.exitCode = 1;
});
