import 'dotenv/config';
import path from 'node:path';
import { defineConfig } from 'prisma/config';

// DATABASE_URL comes from packages/db/.env locally (see .env.example) and from
// AWS Secrets Manager in ECS. It is never committed.
export default defineConfig({
  schema: path.join('prisma', 'schema.prisma'),
  migrations: {
    path: path.join('prisma', 'migrations'),
  },
  datasource: {
    url: process.env.DATABASE_URL ?? '',
  },
});
