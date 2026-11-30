import * as cdk from 'aws-cdk-lib';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cwActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecr from 'aws-cdk-lib/aws-ecr';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as rds from 'aws-cdk-lib/aws-rds';
import * as route53 from 'aws-cdk-lib/aws-route53';
import * as targets from 'aws-cdk-lib/aws-route53-targets';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as secrets from 'aws-cdk-lib/aws-secretsmanager';
import * as ses from 'aws-cdk-lib/aws-ses';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subscriptions from 'aws-cdk-lib/aws-sns-subscriptions';
import * as cr from 'aws-cdk-lib/custom-resources';
import type { Construct } from 'constructs';
import type { EnvironmentConfig } from './config';

export interface EnvironmentStackProps extends cdk.StackProps {
  config: EnvironmentConfig;
  /** Image tag (git commit) of crm-api, crm-migrate and crm-web to run. */
  imageTag: string;
  /** False for the very first deploy: create everything, but start no containers until migrations ran. */
  startServices: boolean;
  /** CloudFront certificate (us-east-1), only with a custom domain. */
  cdnCertificate?: acm.ICertificate;
}

const API_PORT = 4000;
const WEB_PORT = 3000;
const CA_BUNDLE = '/certs/rds-global-bundle.pem';

/**
 * One complete environment (development, staging or production):
 *
 *   browser ─HTTPS─> CloudFront ─(VPC origin, private)─> internal ALB ─┬─> web (Next.js, Fargate)
 *                                                                       └─> api (NestJS, Fargate) ─TLS─> RDS PostgreSQL
 *
 * Nothing but CloudFront is reachable from the internet: the load balancer, containers and
 * database live in private subnets; the database subnets have no route to the internet at all.
 */
export class EnvironmentStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: EnvironmentStackProps) {
    super(scope, id, props);
    const c = props.config;
    const prefix = `crm-${c.short}`;
    const keep = c.protectData ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY;
    cdk.Tags.of(this).add('Project', 'crm');
    cdk.Tags.of(this).add('Environment', c.name);

    // ── Network ─────────────────────────────────────────────────────────────────────────────
    const natProvider =
      c.nat === 'instance'
        ? ec2.NatProvider.instanceV2({
            instanceType: new ec2.InstanceType('t4g.nano'),
            machineImage: ec2.MachineImage.latestAmazonLinux2023({ cpuType: ec2.AmazonLinuxCpuType.ARM_64 }),
            defaultAllowedTraffic: ec2.NatTrafficDirection.OUTBOUND_ONLY,
          })
        : ec2.NatProvider.gateway();
    const vpc = new ec2.Vpc(this, 'Vpc', {
      ipAddresses: ec2.IpAddresses.cidr(c.cidr),
      // Two zones, named so templates can be built without looking them up in the account.
      availabilityZones: [`${this.region}a`, `${this.region}b`],
      natGateways: 1,
      natGatewayProvider: natProvider,
      restrictDefaultSecurityGroup: true,
      subnetConfiguration: [
        { name: 'public', subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24 },
        { name: 'app', subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS, cidrMask: 22 },
        { name: 'data', subnetType: ec2.SubnetType.PRIVATE_ISOLATED, cidrMask: 24 },
      ],
      // S3 traffic stays inside AWS (and off the NAT bill).
      gatewayEndpoints: { S3: { service: ec2.GatewayVpcEndpointAwsService.S3 } },
    });
    if (natProvider instanceof ec2.NatInstanceProviderV2) {
      natProvider.connections.allowFrom(ec2.Peer.ipv4(vpc.vpcCidrBlock), ec2.Port.allTraffic());
    }
    if (c.protectData) {
      vpc.addFlowLog('RejectedTraffic', {
        trafficType: ec2.FlowLogTrafficType.REJECT,
        destination: ec2.FlowLogDestination.toCloudWatchLogs(
          new logs.LogGroup(this, 'FlowLogs', {
            logGroupName: `/crm/${c.short}/vpc-rejected`,
            retention: c.logRetention,
            removalPolicy: keep,
          }),
        ),
      });
    }
    const appSubnets = { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS };

    const albSg = new ec2.SecurityGroup(this, 'AlbSecurityGroup', {
      vpc,
      description: 'Internal load balancer: only CloudFront (VPC origin) may connect',
      allowAllOutbound: false,
    });
    const webSg = new ec2.SecurityGroup(this, 'WebSecurityGroup', {
      vpc,
      description: 'Web containers: from the load balancer only',
    });
    const apiSg = new ec2.SecurityGroup(this, 'ApiSecurityGroup', {
      vpc,
      description: 'API and migration containers: from the load balancer and the web containers only',
    });
    const dbSg = new ec2.SecurityGroup(this, 'DatabaseSecurityGroup', {
      vpc,
      description: 'PostgreSQL: from the API and migration containers only',
      allowAllOutbound: false,
    });
    apiSg.addIngressRule(webSg, ec2.Port.tcp(API_PORT), 'Server-side calls from the web app');
    dbSg.addIngressRule(apiSg, ec2.Port.tcp(5432), 'PostgreSQL over TLS');

    // ── Secrets ──────────────────────────────────────────────────────────────────────────────
    const dbCredentials = rds.Credentials.fromGeneratedSecret('crm_admin', {
      secretName: `${prefix}/database`,
      // Characters that need escaping in connection strings or shells are left out.
      excludeCharacters: ' %+~`#$&*()|[]{}:;<>?!\'/@"\\,=^',
    });
    const appSecret = new secrets.Secret(this, 'AppSecret', {
      secretName: `${prefix}/app`,
      description: 'DATA_ENCRYPTION_KEY: encrypts stored WhatsApp tokens (43 base64 characters = 32 bytes)',
      generateSecretString: {
        secretStringTemplate: '{}',
        generateStringKey: 'DATA_ENCRYPTION_KEY',
        passwordLength: 43,
        excludePunctuation: true,
        includeSpace: false,
      },
      removalPolicy: keep,
    });

    // ── Database ─────────────────────────────────────────────────────────────────────────────
    const parameters = new rds.ParameterGroup(this, 'DatabaseParameters', {
      engine: rds.DatabaseInstanceEngine.postgres({ version: rds.PostgresEngineVersion.VER_16_13 }),
      parameters: {
        'rds.force_ssl': '1',
        log_min_duration_statement: '2000',
        log_lock_waits: '1',
      },
    });
    const database = new rds.DatabaseInstance(this, 'Database', {
      instanceIdentifier: prefix,
      engine: rds.DatabaseInstanceEngine.postgres({ version: rds.PostgresEngineVersion.VER_16_13 }),
      instanceType: new ec2.InstanceType(c.database.instanceType),
      vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
      securityGroups: [dbSg],
      publiclyAccessible: false,
      credentials: dbCredentials,
      databaseName: 'crm',
      parameterGroup: parameters,
      caCertificate: rds.CaCertificate.RDS_CA_RSA2048_G1,
      multiAz: c.database.multiAz,
      storageType: rds.StorageType.GP3,
      allocatedStorage: c.database.storageGb,
      maxAllocatedStorage: c.database.maxStorageGb,
      storageEncrypted: true,
      backupRetention: cdk.Duration.days(c.database.backupRetentionDays),
      // 23:30-00:30 India time; maintenance on Sunday night.
      preferredBackupWindow: '18:00-19:00',
      preferredMaintenanceWindow: 'sun:19:30-sun:20:30',
      autoMinorVersionUpgrade: true,
      copyTagsToSnapshot: true,
      deletionProtection: c.protectData,
      deleteAutomatedBackups: false,
      // Deleting the stack never deletes data: a final snapshot is taken.
      removalPolicy: cdk.RemovalPolicy.SNAPSHOT,
      cloudwatchLogsExports: ['postgresql'],
      cloudwatchLogsRetention: c.logRetention,
    });
    const dbSecret = database.secret!;

    // ── File storage ─────────────────────────────────────────────────────────────────────────
    const files = new s3.Bucket(this, 'Files', {
      bucketName: `${prefix}-files-${this.account}`,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      minimumTLSVersion: 1.2,
      versioned: c.protectData,
      lifecycleRules: [
        { abortIncompleteMultipartUploadAfter: cdk.Duration.days(7) },
        ...(c.protectData ? [{ noncurrentVersionExpiration: cdk.Duration.days(90) }] : []),
      ],
      removalPolicy: keep,
      autoDeleteObjects: !c.protectData,
    });

    // ── Load balancer and CDN ────────────────────────────────────────────────────────────────
    const zone = c.domain
      ? route53.PublicHostedZone.fromPublicHostedZoneAttributes(this, 'Zone', {
          hostedZoneId: c.domain.hostedZoneId,
          zoneName: c.domain.zoneName,
        })
      : undefined;
    const originDomain = c.domain ? `origin.${c.domain.name}` : undefined;

    const alb = new elbv2.ApplicationLoadBalancer(this, 'LoadBalancer', {
      loadBalancerName: prefix,
      vpc,
      internetFacing: false,
      vpcSubnets: appSubnets,
      securityGroup: albSg,
      dropInvalidHeaderFields: true,
      deletionProtection: c.protectData,
      idleTimeout: cdk.Duration.seconds(60),
    });
    const listener =
      zone && originDomain
        ? alb.addListener('Https', {
            port: 443,
            protocol: elbv2.ApplicationProtocol.HTTPS,
            sslPolicy: elbv2.SslPolicy.RECOMMENDED_TLS,
            certificates: [
              new acm.Certificate(this, 'OriginCertificate', {
                domainName: originDomain,
                validation: acm.CertificateValidation.fromDns(zone),
              }),
            ],
            open: false,
          })
        : // Without a domain there is no certificate for the load balancer: CloudFront reaches it
          // over HTTP inside AWS's private network (VPC origin), never over the internet.
          alb.addListener('Http', { port: 80, protocol: elbv2.ApplicationProtocol.HTTP, open: false });

    const origin = origins.VpcOrigin.withApplicationLoadBalancer(alb, {
      vpcOriginName: prefix,
      protocolPolicy: originDomain
        ? cloudfront.OriginProtocolPolicy.HTTPS_ONLY
        : cloudfront.OriginProtocolPolicy.HTTP_ONLY,
      domainName: originDomain,
      readTimeout: cdk.Duration.seconds(60),
    });
    const distribution = new cloudfront.Distribution(this, 'Cdn', {
      comment: prefix,
      defaultBehavior: {
        origin,
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
        // Pages and API answers are per user: never cached.
        cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
        originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER,
        responseHeadersPolicy: cloudfront.ResponseHeadersPolicy.SECURITY_HEADERS,
        compress: true,
      },
      priceClass: cloudfront.PriceClass.PRICE_CLASS_200,
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      // TLS 1.2+ applies with a custom domain; *.cloudfront.net uses CloudFront's own policy.
      minimumProtocolVersion: c.domain ? cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021 : undefined,
      domainNames: c.domain ? [c.domain.name] : undefined,
      certificate: props.cdnCertificate,
    });
    // Next.js build files have unique names: cached at the edge.
    distribution.addBehavior('/_next/static/*', origin, {
      viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
      compress: true,
    });

    // Only the CloudFront VPC origin may reach the load balancer. Its security group is created by
    // CloudFront and its id is not exposed by CloudFormation, so it is looked up after creation.
    const vpcOriginSg = new cr.AwsCustomResource(this, 'VpcOriginSecurityGroup', {
      onUpdate: {
        service: 'EC2',
        action: 'describeSecurityGroups',
        parameters: {
          Filters: [
            { Name: 'vpc-id', Values: [vpc.vpcId] },
            { Name: 'group-name', Values: ['CloudFront-VPCOrigins-Service-SG'] },
          ],
        },
        physicalResourceId: cr.PhysicalResourceId.of(`${prefix}-vpc-origin-sg`),
      },
      policy: cr.AwsCustomResourcePolicy.fromSdkCalls({ resources: cr.AwsCustomResourcePolicy.ANY_RESOURCE }),
      installLatestAwsSdk: false,
    });
    vpcOriginSg.node.addDependency(distribution);
    albSg.connections.allowFrom(
      ec2.SecurityGroup.fromSecurityGroupId(
        this,
        'CloudFrontOriginSg',
        vpcOriginSg.getResponseField('SecurityGroups.0.GroupId'),
      ),
      originDomain ? ec2.Port.tcp(443) : ec2.Port.tcp(80),
      'CloudFront VPC origin',
    );

    const publicUrl = c.domain
      ? `https://${c.domain.name}`
      : `https://${distribution.distributionDomainName}`;
    if (zone && c.domain) {
      const target = route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(distribution));
      new route53.ARecord(this, 'AliasV4', { zone, recordName: c.domain.name, target });
      new route53.AaaaRecord(this, 'AliasV6', { zone, recordName: c.domain.name, target });
    }

    // ── Sign-in (Amazon Cognito) ───────────────────────────────────────────────────────────────
    const userPool = new cognito.UserPool(this, 'Users', {
      userPoolName: prefix,
      // People are invited by an administrator from the CRM; nobody signs up on their own.
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      autoVerify: { email: true },
      standardAttributes: { email: { required: true, mutable: true } },
      mfa: cognito.Mfa.OPTIONAL,
      mfaSecondFactor: { otp: true, sms: false },
      passwordPolicy: {
        minLength: 12,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: false,
        tempPasswordValidity: cdk.Duration.days(7),
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      deletionProtection: c.protectData,
      removalPolicy: keep,
    });
    const signInDomain = userPool.addDomain('SignInDomain', {
      cognitoDomain: { domainPrefix: `crm-${c.short}-${this.account}` },
    });
    const webClient = userPool.addClient('WebClient', {
      userPoolClientName: `${prefix}-web`,
      generateSecret: false,
      authFlows: {},
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [cognito.OAuthScope.OPENID, cognito.OAuthScope.EMAIL, cognito.OAuthScope.PROFILE],
        callbackUrls: [`${publicUrl}/auth/callback`],
        logoutUrls: [`${publicUrl}/sign-in`],
      },
      supportedIdentityProviders: [cognito.UserPoolClientIdentityProvider.COGNITO],
      preventUserExistenceErrors: true,
      enableTokenRevocation: true,
      accessTokenValidity: cdk.Duration.hours(1),
      idTokenValidity: cdk.Duration.hours(1),
      refreshTokenValidity: cdk.Duration.days(30),
    });

    // ── E-mail (Amazon SES), only when a sender is configured ─────────────────────────────────
    let emailEnvironment: Record<string, string> = {};
    let emailPolicy: iam.PolicyStatement | undefined;
    if (c.emailFrom) {
      const senderDomain = c.emailFrom.address.split('@')[1]!;
      const identity = new ses.EmailIdentity(this, 'EmailIdentity', {
        identity:
          zone && senderDomain === c.domain?.zoneName
            ? ses.Identity.publicHostedZone(zone)
            : ses.Identity.email(c.emailFrom.address),
        mailFromDomain: zone && senderDomain === c.domain?.zoneName ? `mail.${senderDomain}` : undefined,
      });
      const configurationSet = new ses.ConfigurationSet(this, 'EmailConfiguration', {
        configurationSetName: prefix,
        suppressionReasons: ses.SuppressionReasons.BOUNCES_AND_COMPLAINTS,
        tlsPolicy: ses.ConfigurationSetTlsPolicy.REQUIRE,
      });
      const events = new sns.Topic(this, 'EmailEvents', { topicName: `${prefix}-ses-events` });
      configurationSet.addEventDestination('ToCrm', {
        destination: ses.EventDestination.snsTopic(events),
        events: [
          ses.EmailSendingEvent.SEND,
          ses.EmailSendingEvent.REJECT,
          ses.EmailSendingEvent.BOUNCE,
          ses.EmailSendingEvent.COMPLAINT,
          ses.EmailSendingEvent.DELIVERY,
          ses.EmailSendingEvent.DELIVERY_DELAY,
          ses.EmailSendingEvent.RENDERING_FAILURE,
        ],
      });
      // The API confirms this subscription itself when SNS calls it (signature checked).
      events.addSubscription(
        new subscriptions.UrlSubscription(`${publicUrl}/api/v1/webhooks/ses`, {
          protocol: sns.SubscriptionProtocol.HTTPS,
          rawMessageDelivery: false,
        }),
      );
      emailEnvironment = {
        EMAIL_FROM_ADDRESS: c.emailFrom.address,
        EMAIL_FROM_NAME: c.emailFrom.name,
        SES_CONFIGURATION_SET: configurationSet.configurationSetName,
        SES_EVENTS_TOPIC_ARN: events.topicArn,
      };
      emailPolicy = new iam.PolicyStatement({
        actions: ['ses:SendEmail'],
        resources: [
          `arn:aws:ses:${this.region}:${this.account}:identity/${identity.emailIdentityName}`,
          `arn:aws:ses:${this.region}:${this.account}:configuration-set/${configurationSet.configurationSetName}`,
        ],
        conditions: { StringEquals: { 'ses:FromAddress': c.emailFrom.address } },
      });
    }

    // ── Containers ───────────────────────────────────────────────────────────────────────────
    const cluster = new ecs.Cluster(this, 'Cluster', {
      clusterName: prefix,
      vpc,
      containerInsightsV2: c.containerInsights
        ? ecs.ContainerInsights.ENABLED
        : ecs.ContainerInsights.DISABLED,
      enableFargateCapacityProviders: true,
      defaultCloudMapNamespace: { name: `${c.short}.crm.internal`, useForServiceConnect: false },
    });

    const repository = (name: string) =>
      ecr.Repository.fromRepositoryName(this, `${name}Repository`, `crm-${name}`);
    const logGroup = (name: string) =>
      new logs.LogGroup(this, `${name}Logs`, {
        logGroupName: `/crm/${c.short}/${name}`,
        retention: c.logRetention,
        removalPolicy: keep,
      });
    const taskRole = (name: string, description: string) =>
      new iam.Role(this, `${name}TaskRole`, {
        roleName: `${prefix}-ecs-${name}`,
        description,
        assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
      });
    // Pulls images, writes logs and reads exactly the secrets below (granted by CDK).
    const executionRole = taskRole(
      'execution',
      "ECS agent: pull images, write logs, read this environment's secrets",
    );

    const platform = {
      cpuArchitecture: ecs.CpuArchitecture.ARM64,
      operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
    };
    const databaseEnvironment = {
      DB_HOST: database.dbInstanceEndpointAddress,
      DB_PORT: database.dbInstanceEndpointPort,
      DB_NAME: 'crm',
      DATABASE_SSL: 'verify-full',
      DATABASE_SSL_CA_FILE: CA_BUNDLE,
      AWS_REGION: this.region,
    };
    const databaseSecrets = {
      DB_USER: ecs.Secret.fromSecretsManager(dbSecret, 'username'),
      DB_PASSWORD: ecs.Secret.fromSecretsManager(dbSecret, 'password'),
    };
    const fargateStrategy = c.spot
      ? [{ capacityProvider: 'FARGATE_SPOT', weight: 1 }]
      : [{ capacityProvider: 'FARGATE', weight: 1 }];

    // API
    const apiRole = taskRole('api', 'CRM API: its file bucket, Cognito invitations and password resets, and (if configured) SES');
    files.grantReadWrite(apiRole);
    files.grantDelete(apiRole);
    apiRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ['cognito-idp:AdminCreateUser', 'cognito-idp:AdminResetUserPassword'],
        resources: [userPool.userPoolArn],
      }),
    );
    if (emailPolicy) {
      apiRole.addToPolicy(emailPolicy);
      apiRole.addToPolicy(
        new iam.PolicyStatement({ actions: ['ses:GetAccount', 'ses:GetEmailIdentity'], resources: ['*'] }),
      );
    }
    const apiLogs = logGroup('api');
    const apiTask = new ecs.FargateTaskDefinition(this, 'ApiTask', {
      family: `${prefix}-api`,
      cpu: c.api.cpu,
      memoryLimitMiB: c.api.memoryMiB,
      runtimePlatform: platform,
      executionRole,
      taskRole: apiRole,
    });
    apiTask.addContainer('api', {
      containerName: 'api',
      image: ecs.ContainerImage.fromEcrRepository(repository('api'), props.imageTag),
      portMappings: [{ containerPort: API_PORT, name: 'http' }],
      environment: {
        NODE_ENV: 'production',
        PORT: String(API_PORT),
        APP_VERSION: props.imageTag,
        LOG_LEVEL: 'info',
        ...databaseEnvironment,
        DATABASE_POOL_MAX: '10',
        CORS_ORIGINS: publicUrl,
        PUBLIC_WEB_URL: publicUrl,
        PUBLIC_API_URL: publicUrl,
        COGNITO_REGION: this.region,
        COGNITO_USER_POOL_ID: userPool.userPoolId,
        COGNITO_CLIENT_ID: webClient.userPoolClientId,
        COGNITO_DOMAIN: signInDomain.baseUrl(),
        FILES_BUCKET: files.bucketName,
        REMINDERS_ENABLED: 'true',
        MESSAGE_RETRY_ENABLED: 'true',
        ...emailEnvironment,
      },
      secrets: {
        ...databaseSecrets,
        DATA_ENCRYPTION_KEY: ecs.Secret.fromSecretsManager(appSecret, 'DATA_ENCRYPTION_KEY'),
      },
      logging: ecs.LogDrivers.awsLogs({ logGroup: apiLogs, streamPrefix: 'api' }),
      healthCheck: {
        command: [
          'CMD-SHELL',
          `node -e "fetch('http://127.0.0.1:${API_PORT}/api/v1/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"`,
        ],
        interval: cdk.Duration.seconds(30),
        timeout: cdk.Duration.seconds(5),
        retries: 3,
        startPeriod: cdk.Duration.seconds(40),
      },
    });
    const apiService = new ecs.FargateService(this, 'ApiService', {
      serviceName: `${prefix}-api`,
      cluster,
      taskDefinition: apiTask,
      desiredCount: props.startServices ? c.api.desired : 0,
      securityGroups: [apiSg],
      vpcSubnets: appSubnets,
      assignPublicIp: false,
      capacityProviderStrategies: fargateStrategy,
      circuitBreaker: { enable: true, rollback: true },
      minHealthyPercent: 100,
      maxHealthyPercent: 200,
      healthCheckGracePeriod: cdk.Duration.seconds(90),
      cloudMapOptions: { name: 'api', dnsTtl: cdk.Duration.seconds(10) },
      propagateTags: ecs.PropagatedTagSource.SERVICE,
    });

    // Web
    const webRole = taskRole('web', 'CRM web app: no AWS permissions');
    const webTask = new ecs.FargateTaskDefinition(this, 'WebTask', {
      family: `${prefix}-web`,
      cpu: c.web.cpu,
      memoryLimitMiB: c.web.memoryMiB,
      runtimePlatform: platform,
      executionRole,
      taskRole: webRole,
    });
    webTask.addContainer('web', {
      containerName: 'web',
      image: ecs.ContainerImage.fromEcrRepository(repository('web'), props.imageTag),
      portMappings: [{ containerPort: WEB_PORT, name: 'http' }],
      environment: {
        NODE_ENV: 'production',
        PORT: String(WEB_PORT),
        HOSTNAME: '0.0.0.0',
        // Server-side calls go straight to the API inside the VPC (Cloud Map DNS).
        API_INTERNAL_URL: `http://api.${c.short}.crm.internal:${API_PORT}`,
        PUBLIC_WEB_URL: publicUrl,
      },
      logging: ecs.LogDrivers.awsLogs({ logGroup: logGroup('web'), streamPrefix: 'web' }),
      healthCheck: {
        command: [
          'CMD-SHELL',
          `node -e "fetch('http://127.0.0.1:${WEB_PORT}/sign-in').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"`,
        ],
        interval: cdk.Duration.seconds(30),
        timeout: cdk.Duration.seconds(5),
        retries: 3,
        startPeriod: cdk.Duration.seconds(40),
      },
    });
    const webService = new ecs.FargateService(this, 'WebService', {
      serviceName: `${prefix}-web`,
      cluster,
      taskDefinition: webTask,
      desiredCount: props.startServices ? c.web.desired : 0,
      securityGroups: [webSg],
      vpcSubnets: appSubnets,
      assignPublicIp: false,
      capacityProviderStrategies: fargateStrategy,
      circuitBreaker: { enable: true, rollback: true },
      minHealthyPercent: 100,
      maxHealthyPercent: 200,
      healthCheckGracePeriod: cdk.Duration.seconds(90),
      propagateTags: ecs.PropagatedTagSource.SERVICE,
    });

    // Migration task (run by the deploy script before new containers start).
    const migrateTask = new ecs.FargateTaskDefinition(this, 'MigrateTask', {
      family: `${prefix}-migrate`,
      cpu: 256,
      memoryLimitMiB: 512,
      runtimePlatform: platform,
      executionRole,
      taskRole: taskRole('migrate', 'Database migrations: no AWS permissions'),
    });
    migrateTask.addContainer('migrate', {
      containerName: 'migrate',
      image: ecs.ContainerImage.fromEcrRepository(repository('migrate'), props.imageTag),
      environment: databaseEnvironment,
      secrets: databaseSecrets,
      logging: ecs.LogDrivers.awsLogs({ logGroup: logGroup('migrate'), streamPrefix: 'migrate' }),
    });

    // Routing: /api/* to the API, everything else to the web app.
    const apiTargets = listener.addTargets('Api', {
      priority: 10,
      conditions: [elbv2.ListenerCondition.pathPatterns(['/api/*'])],
      port: API_PORT,
      protocol: elbv2.ApplicationProtocol.HTTP,
      targets: [apiService.loadBalancerTarget({ containerName: 'api', containerPort: API_PORT })],
      deregistrationDelay: cdk.Duration.seconds(20),
      healthCheck: {
        path: '/api/v1/health/live',
        healthyHttpCodes: '200',
        interval: cdk.Duration.seconds(15),
        healthyThresholdCount: 2,
        unhealthyThresholdCount: 3,
      },
    });
    const webTargets = listener.addTargets('Web', {
      port: WEB_PORT,
      protocol: elbv2.ApplicationProtocol.HTTP,
      targets: [webService.loadBalancerTarget({ containerName: 'web', containerPort: WEB_PORT })],
      deregistrationDelay: cdk.Duration.seconds(20),
      healthCheck: {
        path: '/sign-in',
        healthyHttpCodes: '200',
        interval: cdk.Duration.seconds(15),
        healthyThresholdCount: 2,
        unhealthyThresholdCount: 3,
      },
    });

    for (const [service, size] of [
      [apiService, c.api],
      [webService, c.web],
    ] as const) {
      if (size.max > size.desired && props.startServices) {
        service
          .autoScaleTaskCount({ minCapacity: size.desired, maxCapacity: size.max })
          .scaleOnCpuUtilization('Cpu', { targetUtilizationPercent: 60 });
      }
    }

    // ── Monitoring ───────────────────────────────────────────────────────────────────────────
    const alarms = new sns.Topic(this, 'Alarms', { topicName: `${prefix}-alarms` });
    if (c.alarmEmail) {
      alarms.addSubscription(new subscriptions.EmailSubscription(c.alarmEmail));
    }
    const alarm = (
      id: string,
      description: string,
      { metric, ...options }: cloudwatch.CreateAlarmOptions & { metric: cloudwatch.IMetric },
    ) => {
      const created = new cloudwatch.Alarm(this, id, {
        metric,
        alarmName: `${prefix}-${id}`,
        alarmDescription: description,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
        ...options,
      });
      created.addAlarmAction(new cwActions.SnsAction(alarms));
      created.addOkAction(new cwActions.SnsAction(alarms));
    };
    const fiveMinutes = cdk.Duration.minutes(5);
    alarm('alb-5xx', 'The load balancer returned server errors', {
      metric: alb.metrics.httpCodeElb(elbv2.HttpCodeElb.ELB_5XX_COUNT, {
        period: fiveMinutes,
        statistic: 'Sum',
      }),
      threshold: 5,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    });
    alarm('api-5xx', 'The API answered with server errors', {
      metric: apiTargets.metrics.httpCodeTarget(elbv2.HttpCodeTarget.TARGET_5XX_COUNT, {
        period: fiveMinutes,
        statistic: 'Sum',
      }),
      threshold: 10,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    });
    alarm('api-slow', 'API responses are slow (95th percentile above 3 seconds)', {
      metric: apiTargets.metrics.targetResponseTime({ period: fiveMinutes, statistic: 'p95' }),
      threshold: 3,
      evaluationPeriods: 3,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
    });
    for (const [name, group] of [
      ['api', apiTargets],
      ['web', webTargets],
    ] as const) {
      alarm(`${name}-unhealthy`, `Unhealthy ${name} containers behind the load balancer`, {
        metric: group.metrics.unhealthyHostCount({ period: cdk.Duration.minutes(1), statistic: 'Maximum' }),
        threshold: 1,
        evaluationPeriods: 3,
        comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      });
    }
    for (const [name, service] of [
      ['api', apiService],
      ['web', webService],
    ] as const) {
      alarm(`${name}-cpu`, `${name} containers above 85% CPU`, {
        metric: service.metricCpuUtilization({ period: fiveMinutes }),
        threshold: 85,
        evaluationPeriods: 3,
      });
      alarm(`${name}-memory`, `${name} containers above 85% memory`, {
        metric: service.metricMemoryUtilization({ period: fiveMinutes }),
        threshold: 85,
        evaluationPeriods: 3,
      });
    }
    alarm('db-cpu', 'Database CPU above 80%', {
      metric: database.metricCPUUtilization({ period: fiveMinutes }),
      threshold: 80,
      evaluationPeriods: 3,
    });
    alarm('db-storage', 'Database free storage below 2 GB', {
      metric: database.metricFreeStorageSpace({ period: fiveMinutes }),
      threshold: 2 * 1024 ** 3,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.LESS_THAN_THRESHOLD,
    });
    alarm('db-memory', 'Database freeable memory below 100 MB', {
      metric: database.metricFreeableMemory({ period: fiveMinutes }),
      threshold: 100 * 1024 ** 2,
      evaluationPeriods: 3,
      comparisonOperator: cloudwatch.ComparisonOperator.LESS_THAN_THRESHOLD,
    });
    const apiErrors = new logs.MetricFilter(this, 'ApiErrorLogs', {
      logGroup: apiLogs,
      metricNamespace: 'CRM',
      metricName: `${prefix}-api-errors`,
      // pino levels: 50 = error, 60 = fatal.
      filterPattern: logs.FilterPattern.numberValue('$.level', '>=', 50),
      metricValue: '1',
      defaultValue: 0,
    });
    alarm('api-error-logs', 'More than 10 errors logged by the API in 5 minutes', {
      metric: apiErrors.metric({ period: fiveMinutes, statistic: 'Sum' }),
      threshold: 10,
      evaluationPeriods: 1,
    });

    // ── Outputs (read by the deploy script; no secrets) ─────────────────────────────────────────
    const output = (id: string, value: string, description: string) =>
      new cdk.CfnOutput(this, id, { value, description });
    output('AppUrl', publicUrl, 'Web application');
    output('ApiUrl', `${publicUrl}/api/v1`, 'API (Swagger documentation at /api/docs)');
    output('ClusterName', cluster.clusterName, 'ECS cluster');
    output('ApiServiceName', apiService.serviceName, 'ECS service of the API');
    output('WebServiceName', webService.serviceName, 'ECS service of the web app');
    output('MigrateTaskFamily', migrateTask.family, 'Task definition family of database migrations');
    output(
      'AppSubnetIds',
      vpc.selectSubnets(appSubnets).subnetIds.join(','),
      'Private subnets of the containers',
    );
    output('ApiSecurityGroupId', apiSg.securityGroupId, 'Security group of the API and migration tasks');
    output('DatabaseInstanceId', prefix, 'RDS instance (private; credentials only in Secrets Manager)');
    output('DatabaseEndpoint', database.dbInstanceEndpointAddress, 'Private database host name');
    output('DatabaseSecretName', dbSecret.secretName, 'Secrets Manager secret with the database credentials');
    output('FilesBucketName', files.bucketName, 'Private S3 bucket for uploaded files');
    output('UserPoolId', userPool.userPoolId, 'Cognito user pool');
    output('UserPoolClientId', webClient.userPoolClientId, 'Cognito app client of the web app');
    output('SignInDomain', signInDomain.baseUrl(), 'Cognito sign-in domain');
    output('AlarmTopicArn', alarms.topicArn, 'Subscribe to receive alarm notifications');
    output('DistributionId', distribution.distributionId, 'CloudFront distribution');
    output('ImageTag', props.imageTag, 'Image tag CloudFormation last deployed');
  }
}
