// Applies pending Prisma migrations (`prisma migrate deploy`), then exits with Prisma's exit code.
//
// Locally DATABASE_URL comes from packages/db/.env. In AWS (the one-off ECS migration task) the
// password comes from the RDS secret as separate values (DB_HOST, DB_PORT, DB_NAME, DB_USER,
// DB_PASSWORD), so it never appears in a task definition; the URL is built here and never printed.
//
// TLS: with DATABASE_SSL_CA_FILE set, the connection is encrypted and the server certificate is
// checked against the RDS root CA of AWS_REGION (Prisma's engine reads one CA certificate from the
// file, so the right one is picked out of AWS's bundle).
import { X509Certificate } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

const env = { ...process.env };

function rdsRootCa(bundlePath, region, kind) {
  const pems =
    readFileSync(bundlePath, 'utf8').match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ??
    [];
  const wanted = `Amazon RDS ${region} Root CA ${kind}`;
  const match = pems.find((pem) => new X509Certificate(pem).subject.includes(wanted));
  if (!match) {
    console.warn(`No "${wanted}" certificate in ${bundlePath}; using the whole bundle.`);
    return bundlePath;
  }
  const file = path.join(tmpdir(), 'rds-root-ca.pem');
  writeFileSync(file, `${match}\n`);
  return file;
}

// Without DATABASE_URL or DB_HOST, Prisma reads packages/db/.env itself (local development).
if (!env.DATABASE_URL && env.DB_HOST) {
  const { DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD } = env;
  if (!DB_NAME || !DB_USER || !DB_PASSWORD) {
    console.error('DB_HOST is set, but DB_NAME, DB_USER or DB_PASSWORD is missing.');
    process.exit(2);
  }
  const url = new URL(`postgresql://${DB_HOST}:${DB_PORT || '5432'}/${encodeURIComponent(DB_NAME)}`);
  url.username = encodeURIComponent(DB_USER);
  url.password = encodeURIComponent(DB_PASSWORD);
  if (env.DATABASE_SSL_CA_FILE) {
    url.searchParams.set('sslmode', 'require');
    url.searchParams.set(
      'sslcert',
      rdsRootCa(
        env.DATABASE_SSL_CA_FILE,
        env.AWS_REGION ?? 'ap-southeast-2',
        env.DATABASE_CA_KIND ?? 'RSA2048 G1',
      ),
    );
    url.searchParams.set('sslaccept', env.MIGRATE_SSL_ACCEPT ?? 'strict');
  }
  env.DATABASE_URL = url.toString();
  console.log(
    `Applying migrations to ${DB_HOST}/${DB_NAME} as ${DB_USER} (TLS ${env.DATABASE_SSL_CA_FILE ? 'verified' : 'off'})`,
  );
}

// Prisma's CLI is started with this Node directly (no package manager needed in the container).
const prismaCli = createRequire(import.meta.url).resolve('prisma/build/index.js');
const result = spawnSync(process.execPath, [prismaCli, 'migrate', 'deploy'], { stdio: 'inherit', env });
process.exit(result.status ?? 1);
