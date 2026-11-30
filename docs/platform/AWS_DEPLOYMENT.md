# AWS deployment (development, staging, production)

Status: infrastructure code, container images, pipeline and runbooks written and tested locally on
2026-11-28. **Nothing has been created in AWS yet**: creating these resources costs money and needs your
approval (see section 5).

| Piece | Where |
|---|---|
| Infrastructure (AWS CDK, TypeScript) | `infra/` (`bin/crm.ts`, `lib/environment-stack.ts`, `lib/shared-stack.ts`, `lib/config.ts`) |
| Infrastructure tests (35) | `infra/test/stacks.test.ts` (`pnpm --filter @crm/infra test`) |
| Images | `apps/api/Dockerfile` (targets `runtime` and `migrate`), `apps/web/Dockerfile` |
| Local full stack | `docker compose --profile app up --build` |
| Deploy, migrate, smoke test, status | `infra/scripts/deploy.mjs` |
| Pipeline | `.github/workflows/deploy.yml` (after `ci.yml` passes) |

## 1. Architecture

```mermaid
flowchart LR
  user([Browser / Meta / Amazon SNS]) -- HTTPS --> cf[CloudFront]
  subgraph vpc[VPC, 2 availability zones]
    subgraph app[Private subnets]
      alb[Internal load balancer]
      web[Web: Next.js on Fargate]
      api[API: NestJS on Fargate]
      mig[Migration task]
    end
    subgraph data[Isolated subnets, no internet route]
      db[(RDS PostgreSQL 16, encrypted)]
    end
    nat[NAT] --- app
  end
  cf -- VPC origin (private) --> alb
  alb -- "/api/*" --> api
  alb -- everything else --> web
  web -- api.ENV.crm.internal --> api
  api -- TLS verify-full --> db
  mig -- TLS --> db
  api --> s3[(S3 files bucket, private)]
  api -. secrets .-> sm[Secrets Manager]
  api --> cognito[Cognito user pool]
  api -- via NAT --> meta[Meta Graph API / SES]
  api --> cw[CloudWatch logs, alarms]
```

- **Only CloudFront is public.** The load balancer is internal; CloudFront reaches it through a *VPC origin*
  (private ENIs in the VPC), and the load balancer's security group admits only CloudFront's VPC-origin
  security group. Containers have no public IP. The database is in subnets without any internet route.
- **One URL per environment**: `https://<distribution>.cloudfront.net` (or your domain). The API is the same
  host under `/api/v1` (webhooks: `/api/v1/webhooks/whatsapp/...` and `/api/v1/webhooks/ses`).
- **Containers** run on AWS Graviton (ARM64). Dev and staging use Fargate Spot (cheaper, may be interrupted).
- **One image, promoted**: the pipeline builds `crm-api`, `crm-migrate` and `crm-web` once per commit
  (immutable tags), runs them in staging, then the same images in production.

## 2. What gets created

| Stack | Resources |
|---|---|
| `CrmShared` (once) | ECR repositories `crm-api`, `crm-migrate`, `crm-web` (immutable tags, scan on push, keep 30 images); GitHub OIDC provider; role `crm-github-deploy` |
| `Crm-dev`, `Crm-staging`, `Crm-prod` (each) | VPC 10.10/10.20/10.30.0.0/16 with public, private and isolated subnets in 2 zones; NAT (instance in dev/staging, NAT Gateway in prod); S3 gateway endpoint; 4 security groups; RDS PostgreSQL 16 + parameter group (`rds.force_ssl=1`) + generated credentials secret; app secret (`DATA_ENCRYPTION_KEY`); S3 files bucket; Cognito user pool, app client and sign-in domain; ECS cluster (+ Cloud Map namespace), API and web services, migration task definition; internal ALB with 2 target groups; CloudFront distribution + VPC origin; log groups `/crm/<env>/{api,web,migrate}`; 13 CloudWatch alarms + SNS alarm topic; auto scaling (staging, prod); VPC flow logs (prod) |
| With a domain (optional) | `Crm-<env>-cert` in us-east-1 (CloudFront certificate), load balancer certificate, Route 53 A/AAAA records, HTTPS between CloudFront and the load balancer |
| With an e-mail sender (optional) | SES identity (DKIM through Route 53 when the domain is yours there), configuration set, SNS topic for delivery events subscribed to the API |
| CDK bootstrap (once per region) | `CDKToolkit` stack: S3 bucket and ECR repository for deployment assets, deployment roles |

Sizes (`infra/lib/config.ts`):

| | Development | Staging | Production |
|---|---|---|---|
| API containers | 1 x 0.5 vCPU / 1 GB (Spot) | 1-2 x 0.5 vCPU / 1 GB (Spot) | 2-4 x 0.5 vCPU / 1 GB |
| Web containers | 1 x 0.25 vCPU / 0.5 GB (Spot) | 1-2 x 0.25 vCPU / 0.5 GB (Spot) | 2-4 x 0.5 vCPU / 1 GB |
| Database | db.t4g.micro, 20 GB, single zone | db.t4g.micro, 20 GB, single zone | db.t4g.small, 50 GB, **Multi-AZ** |
| Automated backups | 3 days | 7 days | 30 days + snapshot before every release |
| Logs kept | 14 days | 30 days | 90 days |
| Deletion protection, retained data | no | no | yes |

## 3. Security controls

| Requirement | How |
|---|---|
| RDS not publicly accessible | `publiclyAccessible: false`, isolated subnets, security group admits only the API/migration security group on 5432 (tested) |
| Least-privilege IAM | API role: its bucket, `cognito-idp:AdminCreateUser` on its pool, `ses:SendEmail` from the configured address only; web and migration roles: no permissions; execution role: only this environment's images, logs and secrets; deploy role: push images, register task definitions, run the migration task, update the CRM services, pass only `crm-*-ecs-*` roles to ECS, snapshot `crm-*` databases. No wildcard actions (tested). Infrastructure changes are made by an administrator, not by the pipeline |
| No hard-coded AWS credentials | Containers use task roles; GitHub uses OIDC (short-lived tokens, limited to this repository's environments); administrators use `aws login` (temporary console credentials). The account id is not in the repository |
| Secrets never in logs or task definitions | Database password and encryption key are injected from Secrets Manager at container start (tested: never plain environment variables); the migration script builds the URL in memory and prints only host, database and user; the API's log redaction stays in place |
| Encryption at rest | RDS storage encryption, S3 SSE (AES-256), ECR AES-256, Secrets Manager (KMS), CloudWatch Logs (AWS-managed) |
| Encryption in transit | HTTPS to CloudFront (HTTP redirects to HTTPS, HSTS); API to PostgreSQL with TLS and certificate verification (`verify-full`, RDS CA pinned to `rds-ca-rsa2048-g1`; the database refuses non-TLS connections); S3 bucket refuses non-TLS requests. Without a custom domain the CloudFront to load balancer hop is HTTP over AWS's private network (VPC origin); with a domain it is HTTPS |
| Restricted S3 | Block Public Access on all four settings, bucket-owner-enforced ownership, TLS-only bucket policy, only the API role can read/write |
| Security groups | Load balancer: from CloudFront's VPC origin only; web: from the load balancer; API: from the load balancer and web; database: from the API only; nothing open to 0.0.0.0/0 inbound (tested) |
| Protect production data | Deletion protection (database, load balancer, user pool), final snapshot on deletion in every environment, retained bucket/logs/secrets, versioned files, Multi-AZ, 30-day point-in-time recovery, snapshot before each production migration, stack termination protection, production releases need a reviewer |

## 4. Prerequisites and decisions (blocking)

Found on 2026-11-28 (read-only): account `7703-5903-5578` ("CRM Project") is on the **AWS Free plan with
US$100 credits** (US$0 used); **account verification is still in progress** (CloudShell refuses to start);
some services already ask for the paid plan; no ECS clusters or RDS databases exist in Sydney.

1. **Account verification** must finish (AWS says up to two days for new accounts; contact AWS Support if it
   takes longer). Until then resource creation may fail.
2. **Paid plan.** The credits cover roughly six weeks of staging alone and less than a month of all three
   environments; Free-plan accounts are closed when credits run out unless upgraded (Billing, Upgrade plan).
   Only you can make this change.
3. **Region.** Sydney (`ap-southeast-2`) is what this account allows today. Mumbai (`ap-south-1`) is closer to
   customers in India (lower latency) and keeps data in India; set `CRM_AWS_REGION=ap-south-1` to use it.
4. **Which environments now.** All three, or start with staging (and production at go-live); development can
   stay on your PC with Docker Compose.
5. **Domain** (optional now): without one, each environment gets a `*.cloudfront.net` address and e-mail
   sending stays off. With a domain in Route 53 you get your own address, HTTPS end to end and SES with DKIM.
6. **Alarm e-mail address** for CloudWatch alarms.
7. **GitHub**: the code must be committed and pushed for the pipeline; create the environments
   `development`, `staging`, `production` (production with you as required reviewer) and the variable
   `AWS_DEPLOY_ROLE_ARN`.

## 5. Estimated monthly cost (USD, Sydney, on-demand, before tax)

Approximate, from published prices; check with the [AWS Pricing Calculator](https://calculator.aws/) before
approving. AWS India (AISPL) adds 18% GST for Indian billing addresses. Mumbai is roughly 10-15% cheaper.

| Item | Development | Staging | Production |
|---|---|---|---|
| NAT (t4g.nano instance + public IP / NAT Gateway + public IP) | 8 | 8 | 48 |
| Internal load balancer | 21 | 21 | 23 |
| Fargate, ARM (Spot in dev/staging) | 9 | 9-15 | 69-140 |
| RDS PostgreSQL instance | 19 | 19 | 76 |
| Database storage and backups | 3 | 3 | 17 |
| CloudWatch logs, alarms, Container Insights | 4 | 4 | 15 |
| Secrets Manager, Cloud Map, S3, helper Lambdas | 2 | 2 | 3 |
| CloudFront, Cognito (under 10,000 monthly users), SES | ~0 | ~0 | ~1 |
| **Total** | **~66** | **~66-72** | **~252-320** |

Shared: ECR images about 3/month. All three environments about **390/month**; staging + production about
**320/month**; staging alone about **70/month**. Optional: Route 53 zone 0.50/month plus the domain
(about 15/year for .com), AWS WAF on CloudFront about 10/month. Data transfer out through CloudFront is
free up to 1 TB/month.

Cost controls: stop development when idle (`desiredCount` 0 and stop the database; RDS restarts a stopped
instance after 7 days), set an AWS Budget with an alert, review Cost Explorer weekly in the first month.

## 6. First deployment (after approval)

Run from the repository root on a PC with Docker Desktop and the AWS CLI. No access keys: sign in with
`aws login --region ap-southeast-2` (it uses your console session) and confirm the account first.

```bash
aws sts get-caller-identity --query Account --output text      # must be the CRM account; stop if not
pnpm install && pnpm --filter @crm/infra build
cd infra
npx cdk bootstrap                                               # once per account and region
npx cdk deploy CrmShared                                        # image repositories + GitHub deploy role
cd ..
TAG=$(git rev-parse HEAD)
node infra/scripts/deploy.mjs images $TAG                       # build linux/arm64 images, push to ECR
cd infra
npx cdk deploy Crm-staging -c imageTag=$TAG -c start=false      # everything, no containers yet
cd ..
node infra/scripts/deploy.mjs migrate staging $TAG              # create the database schema
cd infra && npx cdk deploy Crm-staging -c imageTag=$TAG && cd ..  # start the containers
node infra/scripts/deploy.mjs smoke staging                     # production smoke tests
node infra/scripts/deploy.mjs organization staging --name "Your Company" --slug your-company \
  --admin-email you@example.com --admin-name "Your Name"        # first organisation + Cognito invitation
node infra/scripts/deploy.mjs status staging                    # URLs, version, services, database
```

Production is the same with `Crm-prod` / `prod`. Optional settings are environment variables of the
person running `cdk` (never files in the repository): `CRM_<ENV>_DOMAIN`, `CRM_<ENV>_HOSTED_ZONE_ID`,
`CRM_<ENV>_ZONE_NAME`, `CRM_<ENV>_EMAIL_FROM`, `CRM_<ENV>_EMAIL_FROM_NAME`, `CRM_<ENV>_ALARM_EMAIL`, and
`CRM_AWS_REGION`. Later infrastructure changes: `cdk deploy Crm-<env> -c imageTag=<currently deployed tag>`
(the tag is in SSM parameter `/crm/<env>/image-tag`), so CloudFormation keeps the running version.

## 7. Continuous delivery

`.github/workflows/deploy.yml`, after CI (lint, types, unit and end-to-end tests, image builds) passes on
`main`:

1. **Build** `crm-api`, `crm-migrate`, `crm-web` for ARM64 on a native ARM runner, tagged with the commit.
2. **Staging**: migrations as a one-off ECS task (the release stops if they fail), rolling update of API and
   web (new containers must pass health checks; failed rollouts roll back automatically), version recorded,
   smoke tests.
3. **Production**, after a reviewer approves: database snapshot, migrations, rolling update, smoke tests.

Manual runs (Actions, Deploy, Run workflow) deploy a chosen environment, optionally a given image tag (for
rollbacks) and optionally without migrations.

Set-up: repository variable `AWS_DEPLOY_ROLE_ARN` (output `DeployRoleArn` of `CrmShared`); environments
`development`, `staging`, `production` with required reviewers on production. The role trusts only this
repository's environments and `main`.

Smoke tests (`deploy.mjs smoke`): API ready with the database reachable, the expected version running, the
sign-in page served, Cognito configured, HTTP redirected to HTTPS, HSTS header, anonymous API calls refused
(401), unsigned WhatsApp webhooks refused (401), the database private, encrypted and backed up, the bucket
blocking public access.

## 8. Monitoring

- **Logs**: CloudWatch Logs groups `/crm/<env>/api`, `/crm/<env>/web`, `/crm/<env>/migrate` (JSON, request id
  on every line; tokens and passwords redacted) and the RDS `postgresql` log (slow queries over 2 s).
  Example in Logs Insights: `fields @timestamp, msg, req.url, err.message | filter level >= 50 | sort @timestamp desc`.
- **Alarms** (to the SNS topic `crm-<env>-alarms`; subscribe your e-mail with `CRM_<ENV>_ALARM_EMAIL` or in the
  SNS console): load balancer 5xx, API 5xx, API p95 latency above 3 s, unhealthy API or web containers, API/web
  CPU or memory above 85%, database CPU above 80%, free storage below 2 GB, freeable memory below 100 MB, more
  than 10 API errors logged in 5 minutes.
- **Status**: `node infra/scripts/deploy.mjs status <env>`; ECS console (deployments, task stops); Container
  Insights in production.

## 9. Backups and restore

- **Automated**: daily RDS backups with point-in-time recovery to any second within the retention period
  (3/7/30 days), taken 23:30-00:30 India time; Multi-AZ standby in production.
- **Before every production release** the pipeline takes a manual snapshot `crm-prod-predeploy-<commit>-<time>`
  (kept until you delete it).
- **On deletion** of a stack, RDS keeps a final snapshot; production also has deletion protection.
- **Files**: S3 versioning in production (deleted or replaced files recoverable for 90 days).
- **Restore** (never over the live database): RDS console, Automated backups, *Restore to point in time* (or
  Snapshots, *Restore*) into a new instance in the same VPC and subnet group with the database security
  group; check the data; then switch over by renaming the old instance and giving the restored one the
  original identifier `crm-<env>` (the containers find it through the same endpoint after a restart).
  Rehearse a restore in staging before go-live.

## 10. Rollback

- **Failed rollout**: automatic (ECS deployment circuit breaker returns to the previous task definition;
  the pipeline then fails and production is not touched).
- **Bad release that passed**: Actions, Deploy, Run workflow with the previous commit as *image tag* (shown by
  `deploy.mjs status` before the release, and in `/crm/<env>/image-tag` history) and *skip migrations* if the
  release added a migration that the old version can live with. Or locally:
  `node infra/scripts/deploy.mjs release prod <previous tag> --skip-migrations`.
- **Bad migration**: migrations only move forward. Fix forward with a new migration, or restore the
  pre-release snapshot into a new instance (section 9) and deploy the previous tag.
- **Infrastructure change**: redeploy the previous commit of `infra/` with `cdk deploy`.

## 11. Known limitations and follow-ups

- Without a custom domain: the CloudFront address uses CloudFront's default certificate (its TLS policy is
  fixed by AWS) and the CloudFront to load balancer hop is HTTP inside AWS. A domain fixes both.
- The API connects to the database with the master user; a separate login that is a member of `crm_app`
  (follow-up F10) is the next hardening step.
- One NAT in production (one zone). For full zone redundancy add a second NAT Gateway (about 48/month).
- AWS WAF (rate limits, common exploit rules) on CloudFront is optional and not included.
- SES starts in its sandbox; request production access after the domain is verified (MESSAGING_SETUP.md).
- The first image build on Windows runs ARM64 through emulation (slow); the pipeline uses native ARM runners.
