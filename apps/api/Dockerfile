# syntax=docker/dockerfile:1.7
# NestJS API image. Build from the repository root:
#   docker build -f apps/api/Dockerfile -t crm-api .                       (runtime image)
#   docker build -f apps/api/Dockerfile --target migrate -t crm-migrate .  (one-off migration task)

ARG NODE_VERSION=24-alpine

FROM node:${NODE_VERSION} AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true
RUN corepack enable && corepack prepare pnpm@10.34.9 --activate
WORKDIR /repo

# 1. Download every package in the lockfile (cached until pnpm-lock.yaml changes),
#    then install offline only what the API needs, and build it.
FROM base AS builder
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm fetch
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@crm/api..."
RUN pnpm --filter "@crm/api..." run build
RUN pnpm --filter @crm/api deploy --prod --legacy /prod/api
# The migration image needs only the database package with the Prisma CLI (a dev dependency).
RUN pnpm --filter @crm/db deploy --legacy /prod/db

# Amazon RDS certificate authorities, so connections to the database verify the server (TLS).
FROM base AS certs
ADD https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /certs/rds-global-bundle.pem

# 2. Migration task: applies pending Prisma migrations, then exits. Needs DATABASE_URL, or the RDS
#    secret's parts (DB_HOST, DB_NAME, DB_USER, DB_PASSWORD) at run time - from Secrets Manager in AWS.
FROM node:${NODE_VERSION} AS migrate
WORKDIR /app
RUN addgroup -S app && adduser -S app -G app
COPY --from=builder /prod/db ./
COPY --from=certs /certs/rds-global-bundle.pem /certs/rds-global-bundle.pem
USER app
CMD ["node", "scripts/migrate-deploy.mjs"]

# 3. Minimal runtime image: production dependencies only, non-root user.
FROM node:${NODE_VERSION} AS runtime
ENV NODE_ENV=production \
    PORT=4000
WORKDIR /app
RUN addgroup -S app && adduser -S app -G app
COPY --from=builder --chown=app:app /prod/api ./
COPY --from=certs /certs/rds-global-bundle.pem /certs/rds-global-bundle.pem
USER app
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/v1/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
