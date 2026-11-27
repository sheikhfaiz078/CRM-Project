# Local development (new CRM platform)

Works on Windows, macOS and Linux. Tested on Windows 11 with Smart App Control on.

## One-time setup

1. Install **Node.js 24.9 or newer**, **Docker Desktop** and **Git**.
2. Install pnpm for your user: `npm install -g pnpm@10.34.9`
3. From the repository root:

   ```powershell
   pnpm install
   copy .env.example .env
   copy packages\db\.env.example packages\db\.env
   copy apps\api\.env.example apps\api\.env
   copy apps\web\.env.example apps\web\.env.local
   ```

4. Pick a local database password. Put the **same** value in `.env` (`LOCAL_PG_PASSWORD`) and in the
   `DATABASE_URL` lines of `packages\db\.env` and `apps\api\.env`. These files are git-ignored.
5. Create `apps\api\.env.test` with one line pointing at the test database:
   `DATABASE_URL=postgresql://crm:<your password>@localhost:5432/crm_test`
6. Apply migrations to both databases (the second command uses the test database):

   ```powershell
   pnpm db:deploy
   $env:DATABASE_URL = "postgresql://crm:<your password>@localhost:5432/crm_test"; pnpm db:deploy; Remove-Item Env:DATABASE_URL
   ```

7. Optional integrations in `apps\api\.env` (all off by default; the API answers 503
   `SERVICE_NOT_CONFIGURED` for features that need them):
   - `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `COGNITO_DOMAIN` – sign-in (dev user pool)
   - `DATA_ENCRYPTION_KEY` – needed to store WhatsApp tokens; generate one with
     `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
   - `EMAIL_FROM_ADDRESS` – a sender verified in Amazon SES

## First organisation

Organisations and their first administrator are created from the command line (no password is created;
the administrator signs in through Cognito with the same e-mail, which links the account):

```powershell
pnpm --filter @crm/api run build
pnpm --filter @crm/api org:create -- --name "Acme Fitness" --slug acme-fitness --admin-email owner@acme.example --admin-name "Asha Rao"
```

## Every day

```powershell
pnpm db:start        # PostgreSQL 16 in Docker (localhost:5432 only), waits until healthy
pnpm db:deploy       # apply any new migrations (crm_dev)
pnpm dev             # API on http://localhost:4000, web app on http://localhost:3000
```

- API documentation (Swagger): http://localhost:4000/api/docs – the guide is [API.md](API.md)
- Health: http://localhost:4000/api/v1/health
- Database design and ER diagrams: [DATABASE.md](DATABASE.md)
- Stop the database: `pnpm db:stop` (data is kept in the `crm-platform_pgdata` Docker volume)

## Checks (same as CI)

```powershell
pnpm check           # format, lint, type-check, build, unit tests
pnpm test:e2e        # API end-to-end tests against the crm_test database
```

## Database changes

1. Edit `packages/db/prisma/schema.prisma`.
2. `pnpm db:migrate --name short_description` creates and applies a migration in `prisma/migrations/`.
3. A new table with `organization_id` needs row-level security: add `ENABLE ROW LEVEL SECURITY` and a
   `tenant_isolation` policy for `crm_app` in the same migration (see the `row_level_security` migration).
   The security test fails if you forget.
4. Update the ER diagrams in [DATABASE.md](DATABASE.md).
5. Commit the schema, the migration folder and the documentation together.

## Docker images

```powershell
docker build -f apps/api/Dockerfile -t crm-api .                       # API runtime
docker build -f apps/api/Dockerfile --target migrate -t crm-migrate .  # migration task
docker build -f apps/web/Dockerfile -t crm-web .                       # web (Next.js standalone)
```

## Notes

- **Turborepo is not used.** Its Windows binary is unsigned, and Windows Smart App Control blocks it.
  pnpm's workspace commands (`pnpm -r`) run packages in dependency order instead. Do not turn
  Smart App Control off for this: it cannot be turned back on without reinstalling Windows.
- Next.js telemetry is disabled in Docker/CI; locally run `pnpm --filter @crm/web exec next telemetry disable`.
