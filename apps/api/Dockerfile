# syntax=docker/dockerfile:1.7
# NestJS API image. Build from the repository root:
#   docker build -f apps/api/Dockerfile -t crm-api .                       (runtime image)
#   docker build -f apps/api/Dockerfile --target migrate -t crm-migrate .  (one-off migration task)

ARG NODE_VERSION=22-alpine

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

# 2. Migration task: applies pending Prisma migrations, then exits.
#    Needs DATABASE_URL at run time (from Secrets Manager in AWS).
FROM builder AS migrate
WORKDIR /repo/packages/db
CMD ["pnpm", "exec", "prisma", "migrate", "deploy"]

# 3. Minimal runtime image: production dependencies only, non-root user.
FROM node:${NODE_VERSION} AS runtime
ENV NODE_ENV=production \
    PORT=4000
WORKDIR /app
RUN addgroup -S app && adduser -S app -G app
COPY --from=builder --chown=app:app /prod/api ./
USER app
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/v1/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
