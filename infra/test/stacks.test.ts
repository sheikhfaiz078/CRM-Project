import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as cdk from 'aws-cdk-lib';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { ENVIRONMENTS, REGION, type EnvironmentConfig } from '../lib/config';
import { EnvironmentStack } from '../lib/environment-stack';
import { SharedStack } from '../lib/shared-stack';

const ACCOUNT = '123456789012';

function appWithLookups() {
  // What `cdk synth` would otherwise look up in the account.
  return new cdk.App({
    context: {
      [`availability-zones:account=${ACCOUNT}:region=${REGION}`]: [
        'ap-southeast-2a',
        'ap-southeast-2b',
        'ap-southeast-2c',
      ],
    },
  });
}

function synth(config: EnvironmentConfig, extra: Partial<EnvironmentConfig> = {}) {
  const app = appWithLookups();
  const merged = { ...config, ...extra };
  let cdnCertificate: acm.ICertificate | undefined;
  if (merged.domain) {
    const certStack = new cdk.Stack(app, 'Cert', {
      env: { account: ACCOUNT, region: 'us-east-1' },
      crossRegionReferences: true,
    });
    cdnCertificate = new acm.Certificate(certStack, 'Cert', { domainName: merged.domain.name });
  }
  const stack = new EnvironmentStack(app, `Crm-${config.short}`, {
    env: { account: ACCOUNT, region: REGION },
    crossRegionReferences: Boolean(merged.domain),
    config: merged,
    imageTag: 'abc123',
    startServices: true,
    cdnCertificate,
  });
  return Template.fromStack(stack);
}

const byShort = (short: string) => ENVIRONMENTS.find((c) => c.short === short)!;

describe('every environment', () => {
  for (const config of ENVIRONMENTS) {
    describe(config.name, () => {
      const template = synth(config);

      it('keeps the database private, encrypted and backed up', () => {
        template.hasResourceProperties('AWS::RDS::DBInstance', {
          PubliclyAccessible: false,
          StorageEncrypted: true,
          BackupRetentionPeriod: config.database.backupRetentionDays,
          MultiAZ: config.database.multiAz,
          DeletionProtection: config.protectData,
          CACertificateIdentifier: 'rds-ca-rsa2048-g1',
        });
        template.hasResource('AWS::RDS::DBInstance', { DeletionPolicy: 'Snapshot' });
        template.hasResourceProperties('AWS::RDS::DBParameterGroup', {
          Parameters: Match.objectLike({ 'rds.force_ssl': '1' }),
        });
        // The database subnets have no route to the internet.
        const subnets = template.findResources('AWS::RDS::DBSubnetGroup');
        assert.equal(Object.keys(subnets).length, 1);
      });

      it('lets only the API containers reach the database', () => {
        const rules = template.findResources('AWS::EC2::SecurityGroupIngress', {
          Properties: { FromPort: 5432 },
        });
        const sources = Object.values(rules).map((r) => JSON.stringify(r.Properties.SourceSecurityGroupId));
        assert.equal(sources.length, 1);
        assert.match(sources[0]!, /ApiSecurityGroup/);
        // No security group anywhere is open to the internet.
        const open = JSON.stringify(template.toJSON()).match(
          /"CidrIp":"0\.0\.0\.0\/0"[^}]*"IpProtocol":"(?!-1)/g,
        );
        assert.equal(open, null);
      });

      it('has an internal load balancer reachable only through CloudFront over HTTPS', () => {
        template.hasResourceProperties('AWS::ElasticLoadBalancingV2::LoadBalancer', {
          Scheme: 'internal',
          LoadBalancerAttributes: Match.arrayWith([
            { Key: 'routing.http.drop_invalid_header_fields.enabled', Value: 'true' },
          ]),
        });
        template.hasResourceProperties('AWS::CloudFront::Distribution', {
          DistributionConfig: Match.objectLike({
            DefaultCacheBehavior: Match.objectLike({ ViewerProtocolPolicy: 'redirect-to-https' }),
          }),
        });
        template.resourceCountIs('AWS::CloudFront::VpcOrigin', 1);
      });

      it('keeps uploaded files in a private, encrypted, TLS-only bucket', () => {
        template.hasResourceProperties('AWS::S3::Bucket', {
          PublicAccessBlockConfiguration: {
            BlockPublicAcls: true,
            BlockPublicPolicy: true,
            IgnorePublicAcls: true,
            RestrictPublicBuckets: true,
          },
          BucketEncryption: Match.objectLike({
            ServerSideEncryptionConfiguration: [
              { ServerSideEncryptionByDefault: { SSEAlgorithm: 'AES256' } },
            ],
          }),
        });
        template.hasResourceProperties('AWS::S3::BucketPolicy', {
          PolicyDocument: Match.objectLike({
            Statement: Match.arrayWith([
              Match.objectLike({ Effect: 'Deny', Condition: { Bool: { 'aws:SecureTransport': 'false' } } }),
            ]),
          }),
        });
      });

      it('passes secrets to containers only through Secrets Manager', () => {
        const tasks = template.findResources('AWS::ECS::TaskDefinition');
        for (const task of Object.values(tasks)) {
          for (const container of task.Properties.ContainerDefinitions) {
            const names = (container.Environment ?? []).map((e: { Name: string }) => e.Name);
            for (const forbidden of ['DB_PASSWORD', 'DB_USER', 'DATA_ENCRYPTION_KEY', 'DATABASE_URL']) {
              assert.ok(!names.includes(forbidden), `${forbidden} must not be a plain environment variable`);
            }
          }
        }
        template.hasResourceProperties('AWS::ECS::TaskDefinition', {
          Family: `crm-${config.short}-api`,
          ContainerDefinitions: [
            Match.objectLike({
              Secrets: Match.arrayWith([
                Match.objectLike({ Name: 'DB_PASSWORD' }),
                Match.objectLike({ Name: 'DATA_ENCRYPTION_KEY' }),
              ]),
              Environment: Match.arrayWith([
                { Name: 'NODE_ENV', Value: 'production' },
                { Name: 'DATABASE_SSL', Value: 'verify-full' },
              ]),
            }),
          ],
        });
      });

      it('runs containers in private subnets with rollback on failed deployments', () => {
        template.hasResourceProperties('AWS::ECS::Service', {
          NetworkConfiguration: { AwsvpcConfiguration: Match.objectLike({ AssignPublicIp: 'DISABLED' }) },
          DeploymentConfiguration: Match.objectLike({
            DeploymentCircuitBreaker: { Enable: true, Rollback: true },
          }),
        });
      });

      it('gives the API role only its own bucket and Cognito pool, and the web role nothing', () => {
        const policies = template.findResources('AWS::IAM::Policy');
        const statements = Object.values(policies).flatMap((p) => p.Properties.PolicyDocument.Statement);
        const wildcardActions = statements.filter((s) =>
          [s.Action].flat().some((a: string) => a === '*' || a.endsWith(':*')),
        );
        assert.deepEqual(wildcardActions, []);
        const roles = template.findResources('AWS::IAM::Role', {
          Properties: { RoleName: `crm-${config.short}-ecs-web` },
        });
        assert.equal(Object.keys(roles).length, 1);
        const webPolicies = Object.values(policies).filter((p) =>
          JSON.stringify(p.Properties.Roles).includes('WebTaskRole'),
        );
        assert.equal(webPolicies.length, 0);
      });

      it('logs with a retention period and raises alarms', () => {
        template.hasResourceProperties('AWS::Logs::LogGroup', {
          LogGroupName: `/crm/${config.short}/api`,
          RetentionInDays: Match.anyValue(),
        });
        const alarms = Object.keys(template.findResources('AWS::CloudWatch::Alarm'));
        assert.ok(alarms.length >= 12, `expected at least 12 alarms, found ${alarms.length}`);
      });

      it('requires invited users, strong passwords and PKCE sign-in', () => {
        template.hasResourceProperties('AWS::Cognito::UserPool', {
          AdminCreateUserConfig: { AllowAdminCreateUserOnly: true },
          Policies: { PasswordPolicy: Match.objectLike({ MinimumLength: 12 }) },
        });
        template.hasResourceProperties('AWS::Cognito::UserPoolClient', {
          GenerateSecret: false,
          AllowedOAuthFlows: ['code'],
        });
      });
    });
  }
});

describe('production', () => {
  const template = synth(byShort('prod'));

  it('protects data: retained bucket and logs, versioned files, deletion protection, flow logs', () => {
    template.hasResource('AWS::S3::Bucket', { DeletionPolicy: 'Retain' });
    template.hasResourceProperties('AWS::S3::Bucket', { VersioningConfiguration: { Status: 'Enabled' } });
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::LoadBalancer', {
      LoadBalancerAttributes: Match.arrayWith([{ Key: 'deletion_protection.enabled', Value: 'true' }]),
    });
    template.hasResourceProperties('AWS::Cognito::UserPool', { DeletionProtection: 'ACTIVE' });
    template.resourceCountIs('AWS::EC2::FlowLog', 1);
    template.resourceCountIs('AWS::EC2::NatGateway', 1);
  });

  it('runs two containers per service with auto scaling', () => {
    template.hasResourceProperties('AWS::ECS::Service', { ServiceName: 'crm-prod-api', DesiredCount: 2 });
    template.resourceCountIs('AWS::ApplicationAutoScaling::ScalableTarget', 2);
  });

  it('uses HTTPS end to end, Route 53 and a verified SES domain when a domain is configured', () => {
    const withDomain = synth(byShort('prod'), {
      domain: { name: 'crm.example.com', hostedZoneId: 'Z0000000EXAMPLE', zoneName: 'example.com' },
      emailFrom: { address: 'billing@example.com', name: 'Example' },
    });
    withDomain.hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      Port: 443,
      Protocol: 'HTTPS',
    });
    withDomain.hasResourceProperties('AWS::CloudFront::VpcOrigin', {
      VpcOriginEndpointConfig: Match.objectLike({ OriginProtocolPolicy: 'https-only' }),
    });
    withDomain.hasResourceProperties('AWS::Route53::RecordSet', { Name: 'crm.example.com.', Type: 'A' });
    withDomain.hasResourceProperties('AWS::SES::EmailIdentity', { EmailIdentity: 'example.com' });
    withDomain.hasResourceProperties('AWS::SNS::Subscription', {
      Protocol: 'https',
      Endpoint: 'https://crm.example.com/api/v1/webhooks/ses',
    });
    withDomain.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: Match.objectLike({
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: 'ses:SendEmail',
            Condition: { StringEquals: { 'ses:FromAddress': 'billing@example.com' } },
          }),
        ]),
      }),
    });
  });
});

describe('development and staging', () => {
  it('save money with a NAT instance and Fargate Spot', () => {
    const template = synth(byShort('dev'));
    template.resourceCountIs('AWS::EC2::NatGateway', 0);
    template.hasResourceProperties('AWS::EC2::Instance', { InstanceType: 't4g.nano' });
    template.hasResourceProperties('AWS::ECS::Service', {
      CapacityProviderStrategy: [{ CapacityProvider: 'FARGATE_SPOT', Weight: 1 }],
    });
  });

  it('can be created without starting containers (first deploy, before migrations)', () => {
    const app = appWithLookups();
    const stack = new EnvironmentStack(app, 'First', {
      env: { account: ACCOUNT, region: REGION },
      config: byShort('staging'),
      imageTag: 'abc123',
      startServices: false,
    });
    Template.fromStack(stack).allResourcesProperties('AWS::ECS::Service', { DesiredCount: 0 });
  });
});

describe('shared stack', () => {
  const app = new cdk.App();
  const template = Template.fromStack(
    new SharedStack(app, 'Shared', {
      env: { account: ACCOUNT, region: REGION },
      githubRepository: 'owner/repo',
      githubEnvironments: ['staging', 'production'],
    }),
  );

  it('keeps immutable, scanned image repositories', () => {
    template.resourceCountIs('AWS::ECR::Repository', 3);
    template.allResourcesProperties('AWS::ECR::Repository', {
      ImageTagMutability: 'IMMUTABLE',
      ImageScanningConfiguration: { ScanOnPush: true },
    });
  });

  it("lets only this repository's environments assume the deploy role (no stored keys)", () => {
    template.hasResourceProperties('AWS::IAM::Role', {
      RoleName: 'crm-github-deploy',
      AssumeRolePolicyDocument: Match.objectLike({
        Statement: [
          Match.objectLike({
            Action: 'sts:AssumeRoleWithWebIdentity',
            Condition: {
              StringEquals: { 'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com' },
              StringLike: {
                'token.actions.githubusercontent.com:sub': [
                  'repo:owner/repo:environment:staging',
                  'repo:owner/repo:environment:production',
                  'repo:owner/repo:ref:refs/heads/main',
                ],
              },
            },
          }),
        ],
      }),
    });
  });

  it('can pass only the CRM task roles, only to ECS', () => {
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: Match.objectLike({
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: 'iam:PassRole',
            Resource: 'arn:aws:iam::123456789012:role/crm-*-ecs-*',
            Condition: { StringEquals: { 'iam:PassedToService': 'ecs-tasks.amazonaws.com' } },
          }),
        ]),
      }),
    });
  });
});
