import * as cdk from 'aws-cdk-lib';
import * as ecr from 'aws-cdk-lib/aws-ecr';
import * as iam from 'aws-cdk-lib/aws-iam';
import type { Construct } from 'constructs';

export const REPOSITORIES = ['api', 'migrate', 'web'] as const;

export interface SharedStackProps extends cdk.StackProps {
  /** GitHub repository allowed to deploy, "owner/name". */
  githubRepository: string;
  /** GitHub environments (Settings > Environments) whose jobs may deploy; production should require a reviewer. */
  githubEnvironments: string[];
}

/**
 * Resources shared by every environment: the container image repositories (an image built once is
 * promoted from staging to production unchanged) and the role GitHub Actions assumes through
 * OpenID Connect, so no AWS access keys are stored anywhere.
 */
export class SharedStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: SharedStackProps) {
    super(scope, id, props);

    const repositories = REPOSITORIES.map(
      (name) =>
        new ecr.Repository(this, `${name}Repository`, {
          repositoryName: `crm-${name}`,
          // A tag (the git commit) always means the same image; rollbacks redeploy an older tag.
          imageTagMutability: ecr.TagMutability.IMMUTABLE,
          imageScanOnPush: true,
          encryption: ecr.RepositoryEncryption.AES_256,
          lifecycleRules: [{ description: 'Keep the last 30 images (rollback targets)', maxImageCount: 30 }],
          removalPolicy: cdk.RemovalPolicy.RETAIN,
        }),
    );

    const github = new iam.OpenIdConnectProvider(this, 'GitHubOidc', {
      url: 'https://token.actions.githubusercontent.com',
      clientIds: ['sts.amazonaws.com'],
    });

    // Only jobs of this repository's protected environments (and image builds on main) can assume it.
    const subjects = [
      ...props.githubEnvironments.map((name) => `repo:${props.githubRepository}:environment:${name}`),
      `repo:${props.githubRepository}:ref:refs/heads/main`,
    ];
    const role = new iam.Role(this, 'GitHubDeployRole', {
      roleName: 'crm-github-deploy',
      description: 'Assumed by GitHub Actions (OIDC) to build images and deploy new application versions',
      maxSessionDuration: cdk.Duration.hours(1),
      assumedBy: new iam.WebIdentityPrincipal(github.openIdConnectProviderArn, {
        StringEquals: { 'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com' },
        StringLike: { 'token.actions.githubusercontent.com:sub': subjects },
      }),
    });

    // Least privilege for application deploys. Infrastructure changes (cdk deploy) are made by an
    // administrator, not by the pipeline.
    for (const repository of repositories) {
      repository.grantPullPush(role);
    }
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: 'ReadStackOutputs',
        actions: ['cloudformation:DescribeStacks'],
        resources: [`arn:aws:cloudformation:${this.region}:${this.account}:stack/Crm-*/*`],
      }),
    );
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: 'RegisterTaskDefinitions',
        // ECS does not support resource-level permissions for these two actions.
        actions: ['ecs:RegisterTaskDefinition', 'ecs:DescribeTaskDefinition'],
        resources: ['*'],
      }),
    );
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: 'RunMigrationsAndUpdateServices',
        actions: ['ecs:RunTask', 'ecs:DescribeTasks', 'ecs:UpdateService', 'ecs:DescribeServices'],
        resources: [
          `arn:aws:ecs:${this.region}:${this.account}:task-definition/crm-*-migrate:*`,
          `arn:aws:ecs:${this.region}:${this.account}:task/crm-*/*`,
          `arn:aws:ecs:${this.region}:${this.account}:service/crm-*/*`,
        ],
      }),
    );
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: 'PassOnlyCrmTaskRoles',
        actions: ['iam:PassRole'],
        resources: [`arn:aws:iam::${this.account}:role/crm-*-ecs-*`],
        conditions: { StringEquals: { 'iam:PassedToService': 'ecs-tasks.amazonaws.com' } },
      }),
    );
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: 'SnapshotBeforeProductionMigrations',
        actions: [
          'rds:CreateDBSnapshot',
          'rds:DescribeDBSnapshots',
          'rds:DescribeDBInstances',
          'rds:AddTagsToResource',
        ],
        resources: [
          `arn:aws:rds:${this.region}:${this.account}:db:crm-*`,
          `arn:aws:rds:${this.region}:${this.account}:snapshot:crm-*`,
        ],
      }),
    );
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: 'RecordDeployedVersion',
        actions: ['ssm:GetParameter', 'ssm:PutParameter'],
        resources: [`arn:aws:ssm:${this.region}:${this.account}:parameter/crm/*`],
      }),
    );
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: 'ReadMigrationLogs',
        actions: ['logs:GetLogEvents', 'logs:FilterLogEvents'],
        resources: [`arn:aws:logs:${this.region}:${this.account}:log-group:/crm/*`],
      }),
    );
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: 'SmokeTestChecks',
        actions: ['s3:GetBucketPublicAccessBlock', 's3:GetEncryptionConfiguration'],
        resources: ['arn:aws:s3:::crm-*'],
      }),
    );

    new cdk.CfnOutput(this, 'DeployRoleArn', {
      value: role.roleArn,
      description: 'Set as the GitHub repository variable AWS_DEPLOY_ROLE_ARN',
    });
    new cdk.CfnOutput(this, 'RegistryUri', {
      value: `${this.account}.dkr.ecr.${this.region}.amazonaws.com`,
    });
  }
}
