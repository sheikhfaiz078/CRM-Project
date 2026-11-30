#!/usr/bin/env node
// Application deploys for the CRM on AWS (used by GitHub Actions and by administrators).
//
//   node infra/scripts/deploy.mjs images  <tag>               build linux/arm64 images, push to ECR
//   node infra/scripts/deploy.mjs migrate <env> <tag>         run database migrations (one-off ECS task)
//   node infra/scripts/deploy.mjs release <env> <tag> [--skip-migrations]
//                                                             snapshot (production) -> migrate -> roll out -> smoke test
//   node infra/scripts/deploy.mjs smoke   <env>               production smoke tests against the live URL
//   node infra/scripts/deploy.mjs status  <env>               URLs, versions, services and database state
//   node infra/scripts/deploy.mjs organization <env> --name <name> --slug <slug> --admin-email <e-mail> --admin-name <name>
//                                                             first organisation + its administrator's Cognito invitation
//
// <env> is dev, staging or prod; <tag> is the git commit of the images. Uses the AWS CLI with the
// caller's credentials (GitHub OIDC role or `aws login`); never reads or prints secrets.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const REGION = process.env.AWS_REGION || 'ap-southeast-2';
const ENVIRONMENTS = ['dev', 'staging', 'prod'];

function aws(args, { json = true } = {}) {
  const out = execFileSync('aws', [...args, '--region', REGION, ...(json ? ['--output', 'json'] : [])], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 64 * 1024 * 1024,
  });
  return json && out.trim() ? JSON.parse(out) : out;
}

function step(message) {
  console.log(`\n== ${message}`);
}

function fail(message) {
  console.error(`\nFAILED: ${message}`);
  process.exit(1);
}

function outputs(env) {
  const stack = aws(['cloudformation', 'describe-stacks', '--stack-name', `Crm-${env}`]).Stacks[0];
  return Object.fromEntries((stack.Outputs ?? []).map((o) => [o.OutputKey, o.OutputValue]));
}

function registry() {
  const account = aws(['sts', 'get-caller-identity']).Account;
  return `${account}.dkr.ecr.${REGION}.amazonaws.com`;
}

/** A copy of a task definition with new images, registered as a new revision. */
function registerWithTag(taskDefinitionArn, tag) {
  const { taskDefinition: current } = aws([
    'ecs',
    'describe-task-definition',
    '--task-definition',
    taskDefinitionArn,
  ]);
  for (const key of [
    'taskDefinitionArn',
    'revision',
    'status',
    'requiresAttributes',
    'compatibilities',
    'registeredAt',
    'registeredBy',
    'deregisteredAt',
  ]) {
    delete current[key];
  }
  for (const container of current.containerDefinitions) {
    container.image = container.image.replace(/:[^:/]+$/, `:${tag}`);
    for (const variable of container.environment ?? []) {
      if (variable.name === 'APP_VERSION') variable.value = tag;
    }
  }
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'crm-deploy-')), 'task.json');
  writeFileSync(file, JSON.stringify(current));
  return aws(['ecs', 'register-task-definition', '--cli-input-json', `file://${file.replace(/\\/g, '/')}`])
    .taskDefinition.taskDefinitionArn;
}

function serviceTaskDefinition(cluster, service) {
  return aws(['ecs', 'describe-services', '--cluster', cluster, '--services', service]).services[0]
    .taskDefinition;
}

// ── Commands ────────────────────────────────────────────────────────────────────────────────

function images(tag) {
  const reg = registry();
  step(`Logging in to ${reg}`);
  const password = aws(['ecr', 'get-login-password'], { json: false });
  execFileSync('docker', ['login', '--username', 'AWS', '--password-stdin', reg], {
    input: password,
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  const builds = [
    ['api', 'apps/api/Dockerfile', 'runtime'],
    ['migrate', 'apps/api/Dockerfile', 'migrate'],
    ['web', 'apps/web/Dockerfile', 'runtime'],
  ];
  for (const [name, dockerfile, target] of builds) {
    step(`Building and pushing crm-${name}:${tag} (linux/arm64)`);
    execFileSync(
      'docker',
      [
        'buildx',
        'build',
        '--platform',
        'linux/arm64',
        '-f',
        dockerfile,
        '--target',
        target,
        '-t',
        `${reg}/crm-${name}:${tag}`,
        '--push',
        '.',
      ],
      { stdio: 'inherit' },
    );
  }
}

function migrate(env, tag, out = outputs(env)) {
  step(`Running database migrations for ${env} with crm-migrate:${tag}`);
  const family = out.MigrateTaskFamily;
  const taskDefinition = registerWithTag(family, tag);
  const network = `awsvpcConfiguration={subnets=[${out.AppSubnetIds}],securityGroups=[${out.ApiSecurityGroupId}],assignPublicIp=DISABLED}`;
  const run = aws([
    'ecs',
    'run-task',
    '--cluster',
    out.ClusterName,
    '--task-definition',
    taskDefinition,
    '--launch-type',
    'FARGATE',
    '--network-configuration',
    network,
    '--started-by',
    `deploy-${tag}`.slice(0, 36),
  ]);
  if (run.failures?.length) fail(`could not start the migration task: ${JSON.stringify(run.failures)}`);
  const taskArn = run.tasks[0].taskArn;
  aws(['ecs', 'wait', 'tasks-stopped', '--cluster', out.ClusterName, '--tasks', taskArn], { json: false });
  const task = aws(['ecs', 'describe-tasks', '--cluster', out.ClusterName, '--tasks', taskArn]).tasks[0];
  const container = task.containers.find((c) => c.name === 'migrate');
  const taskId = taskArn.split('/').pop();
  try {
    const events = aws([
      'logs',
      'get-log-events',
      '--log-group-name',
      `/crm/${env}/migrate`,
      '--log-stream-name',
      `migrate/migrate/${taskId}`,
    ]).events;
    for (const event of events) console.log(`   ${event.message}`);
  } catch {
    console.log('   (no migration log found)');
  }
  if (container?.exitCode !== 0) {
    fail(
      `migrations exited with ${container?.exitCode ?? 'no exit code'} (${task.stoppedReason ?? container?.reason ?? 'unknown reason'}); nothing was rolled out`,
    );
  }
  console.log('   Migrations applied.');
}

function snapshot(env, tag) {
  const id = `crm-${env}-predeploy-${tag.slice(0, 12)}-${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12)}`;
  step(`Taking database snapshot ${id} before migrating`);
  aws([
    'rds',
    'create-db-snapshot',
    '--db-instance-identifier',
    `crm-${env}`,
    '--db-snapshot-identifier',
    id,
    '--tags',
    `Key=Reason,Value=predeploy-${tag}`,
  ]);
  aws(['rds', 'wait', 'db-snapshot-available', '--db-snapshot-identifier', id], { json: false });
  console.log('   Snapshot ready.');
}

function rollout(env, tag, out) {
  const updated = [];
  for (const service of [out.ApiServiceName, out.WebServiceName]) {
    step(`Rolling out ${service}`);
    const taskDefinition = registerWithTag(serviceTaskDefinition(out.ClusterName, service), tag);
    aws([
      'ecs',
      'update-service',
      '--cluster',
      out.ClusterName,
      '--service',
      service,
      '--task-definition',
      taskDefinition,
    ]);
    updated.push([service, taskDefinition]);
  }
  step('Waiting until the new containers are healthy (failed rollouts roll back automatically)');
  aws(
    [
      'ecs',
      'wait',
      'services-stable',
      '--cluster',
      out.ClusterName,
      '--services',
      ...updated.map(([s]) => s),
    ],
    { json: false },
  );
  for (const [service, taskDefinition] of updated) {
    const current = serviceTaskDefinition(out.ClusterName, service);
    if (current !== taskDefinition) fail(`${service} rolled back to ${current}; check /crm/${env}/ logs`);
  }
  aws([
    'ssm',
    'put-parameter',
    '--name',
    `/crm/${env}/image-tag`,
    '--value',
    tag,
    '--type',
    'String',
    '--overwrite',
  ]);
  console.log(`   ${env} now runs ${tag}.`);
}

async function smoke(env, out = outputs(env), expectedTag) {
  step(`Smoke tests against ${out.AppUrl}`);
  const results = [];
  const check = async (name, fn) => {
    try {
      const detail = await fn();
      results.push([true, name, detail ?? '']);
    } catch (error) {
      results.push([false, name, error instanceof Error ? error.message : String(error)]);
    }
  };
  const get = (url, init) => fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20_000), ...init });
  const expect = (condition, message) => {
    if (!condition) throw new Error(message);
  };
  const app = out.AppUrl;

  await check('API ready (database reachable)', async () => {
    const r = await get(`${app}/api/v1/health`);
    const body = await r.json();
    expect(
      r.status === 200 && body.status === 'ok',
      `HTTP ${r.status} ${JSON.stringify(body).slice(0, 200)}`,
    );
    return 'database up';
  });
  await check('API version', async () => {
    const body = await (await get(`${app}/api/v1/health/live`)).json();
    expect(!expectedTag || body.version === expectedTag, `runs ${body.version}, expected ${expectedTag}`);
    return body.version;
  });
  await check('Web app serves the sign-in page', async () => {
    const r = await get(`${app}/sign-in`);
    const text = await r.text();
    expect(r.status === 200 && /sign in/i.test(text), `HTTP ${r.status}`);
  });
  await check('Sign-in (Cognito) configured', async () => {
    const body = await (await get(`${app}/api/v1/auth/config`)).json();
    expect(body.configured === true, JSON.stringify(body));
  });
  await check('HTTP redirects to HTTPS', async () => {
    const r = await get(app.replace(/^https:/, 'http:') + '/sign-in');
    expect(
      [301, 302, 307, 308].includes(r.status) && r.headers.get('location')?.startsWith('https://'),
      `HTTP ${r.status}`,
    );
  });
  await check('HSTS header', async () => {
    const r = await get(`${app}/sign-in`);
    expect(r.headers.get('strict-transport-security'), 'missing');
  });
  await check('Protected API refuses anonymous calls', async () => {
    const r = await get(`${app}/api/v1/leads`);
    expect(r.status === 401, `HTTP ${r.status}`);
  });
  await check('WhatsApp webhook refuses unsigned deliveries', async () => {
    const r = await get(`${app}/api/v1/webhooks/whatsapp/00000000-0000-4000-8000-000000000000`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': 'sha256=0' },
      body: '{}',
    });
    expect(r.status === 401, `HTTP ${r.status}`);
  });
  await check('Database is private, encrypted and backed up', async () => {
    const db = aws(['rds', 'describe-db-instances', '--db-instance-identifier', out.DatabaseInstanceId])
      .DBInstances[0];
    expect(db.PubliclyAccessible === false, 'publicly accessible');
    expect(db.StorageEncrypted === true, 'not encrypted');
    expect(db.BackupRetentionPeriod > 0, 'no automated backups');
    return `${db.DBInstanceStatus}, backups ${db.BackupRetentionPeriod} days${db.MultiAZ ? ', Multi-AZ' : ''}`;
  });
  await check('File bucket blocks public access', async () => {
    const block = aws([
      's3api',
      'get-public-access-block',
      '--bucket',
      out.FilesBucketName,
    ]).PublicAccessBlockConfiguration;
    expect(Object.values(block).every(Boolean), JSON.stringify(block));
  });

  for (const [ok, name, detail] of results)
    console.log(`   ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `: ${detail}` : ''}`);
  const failed = results.filter(([ok]) => !ok).length;
  if (failed) fail(`${failed} smoke test(s) failed`);
  console.log(`   All ${results.length} smoke tests passed.`);
}

function status(env) {
  const out = outputs(env);
  let deployed = '(none yet)';
  try {
    deployed = aws(['ssm', 'get-parameter', '--name', `/crm/${env}/image-tag`]).Parameter.Value;
  } catch {
    // Not deployed through this script yet.
  }
  const services = aws([
    'ecs',
    'describe-services',
    '--cluster',
    out.ClusterName,
    '--services',
    out.ApiServiceName,
    out.WebServiceName,
  ]).services;
  const db = aws(['rds', 'describe-db-instances', '--db-instance-identifier', out.DatabaseInstanceId])
    .DBInstances[0];
  console.log(`Environment  ${env}`);
  console.log(`App URL      ${out.AppUrl}`);
  console.log(`API URL      ${out.ApiUrl}`);
  console.log(`Version      ${deployed}`);
  for (const s of services) {
    console.log(
      `Service      ${s.serviceName}: ${s.runningCount}/${s.desiredCount} running, rollout ${s.deployments[0]?.rolloutState ?? 'n/a'}`,
    );
  }
  console.log(
    `Database     ${db.DBInstanceIdentifier}: ${db.DBInstanceStatus}, private=${!db.PubliclyAccessible}, encrypted=${db.StorageEncrypted}, backups ${db.BackupRetentionPeriod} days, latest restorable ${db.LatestRestorableTime ?? 'n/a'}`,
  );
}

/** Creates an organisation with the API's CLI inside the VPC, then invites its administrator in Cognito. */
function organization(env, options) {
  const out = outputs(env);
  for (const key of ['name', 'slug', 'admin-email', 'admin-name']) {
    if (!options[key]) fail(`--${key} is required`);
  }
  step(`Creating organisation "${options.name}" in ${env}`);
  const taskDefinition = serviceTaskDefinition(out.ClusterName, out.ApiServiceName);
  const overrides = {
    containerOverrides: [
      {
        name: 'api',
        command: [
          'node',
          'dist/cli/create-organization.js',
          '--name',
          options.name,
          '--slug',
          options.slug,
          '--admin-email',
          options['admin-email'],
          '--admin-name',
          options['admin-name'],
        ],
      },
    ],
  };
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'crm-org-')), 'overrides.json');
  writeFileSync(file, JSON.stringify(overrides));
  const run = aws([
    'ecs',
    'run-task',
    '--cluster',
    out.ClusterName,
    '--task-definition',
    taskDefinition,
    '--launch-type',
    'FARGATE',
    '--network-configuration',
    `awsvpcConfiguration={subnets=[${out.AppSubnetIds}],securityGroups=[${out.ApiSecurityGroupId}],assignPublicIp=DISABLED}`,
    '--overrides',
    `file://${file.replace(/\\/g, '/')}`,
  ]);
  if (run.failures?.length) fail(JSON.stringify(run.failures));
  const taskArn = run.tasks[0].taskArn;
  aws(['ecs', 'wait', 'tasks-stopped', '--cluster', out.ClusterName, '--tasks', taskArn], { json: false });
  const task = aws(['ecs', 'describe-tasks', '--cluster', out.ClusterName, '--tasks', taskArn]).tasks[0];
  const exitCode = task.containers.find((c) => c.name === 'api')?.exitCode;
  if (exitCode !== 0) fail(`organisation set-up exited with ${exitCode}; see /crm/${env}/api logs`);
  step(`Inviting ${options['admin-email']} (Cognito e-mails a temporary password)`);
  aws([
    'cognito-idp',
    'admin-create-user',
    '--user-pool-id',
    out.UserPoolId,
    '--username',
    options['admin-email'],
    '--user-attributes',
    `Name=email,Value=${options['admin-email']}`,
    'Name=email_verified,Value=true',
    '--desired-delivery-mediums',
    'EMAIL',
  ]);
  console.log(`   Done. The administrator signs in at ${out.AppUrl}/sign-in`);
}

// ── Main ────────────────────────────────────────────────────────────────────────────────────

const [command, ...rest] = process.argv.slice(2);
const flags = new Set(rest.filter((a) => a.startsWith('--')));
const [first, second] = rest.filter((a) => !a.startsWith('--'));
const needEnv = (value) => {
  if (!ENVIRONMENTS.includes(value)) fail(`environment must be one of ${ENVIRONMENTS.join(', ')}`);
  return value;
};
const needTag = (value) => {
  if (!value || !/^[\w.-]{1,128}$/.test(value)) fail('give the image tag (git commit)');
  return value;
};

switch (command) {
  case 'images':
    images(needTag(first));
    break;
  case 'migrate':
    migrate(needEnv(first), needTag(second));
    break;
  case 'release': {
    const env = needEnv(first);
    const tag = needTag(second);
    const out = outputs(env);
    if (!flags.has('--skip-migrations')) {
      if (env === 'prod') snapshot(env, tag);
      migrate(env, tag, out);
    }
    rollout(env, tag, out);
    await smoke(env, out, tag);
    break;
  }
  case 'smoke':
    await smoke(needEnv(first));
    break;
  case 'status':
    status(needEnv(first));
    break;
  case 'organization': {
    const options = {};
    const args = process.argv.slice(4);
    for (let i = 0; i < args.length; i += 2) {
      if (!args[i].startsWith('--')) fail(`unexpected argument ${args[i]}`);
      options[args[i].slice(2)] = args[i + 1];
    }
    organization(needEnv(first), options);
    break;
  }
  default:
    console.log(
      'Usage: deploy.mjs images <tag> | migrate <env> <tag> | release <env> <tag> [--skip-migrations] | smoke <env> | status <env>',
    );
    process.exit(command ? 1 : 0);
}
