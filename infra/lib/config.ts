import * as logs from 'aws-cdk-lib/aws-logs';

/**
 * What differs between development, staging and production. Everything else (security groups,
 * encryption, private networking, logging) is identical, so staging tests what production runs.
 */
export interface EnvironmentConfig {
  /** Long name, used in tags and GitHub environments. */
  name: 'development' | 'staging' | 'production';
  /** Short name, used in resource names: crm-<short>-... */
  short: 'dev' | 'staging' | 'prod';
  /** VPC address range; distinct per environment so they could be peered later. */
  cidr: string;
  /**
   * Outbound internet for the private subnets (Meta, Amazon SES and Cognito APIs). "instance" is
   * one small NAT instance (cheap, fine for dev/staging); "gateway" a managed NAT Gateway.
   */
  nat: 'instance' | 'gateway';
  /** Fargate Spot (up to 70% cheaper, may be interrupted) instead of on-demand capacity. */
  spot: boolean;
  database: {
    instanceType: string;
    multiAz: boolean;
    storageGb: number;
    maxStorageGb: number;
    backupRetentionDays: number;
  };
  api: ServiceSize;
  web: ServiceSize;
  logRetention: logs.RetentionDays;
  containerInsights: boolean;
  /**
   * Production data protection: deletion protection on the database and load balancer, retained
   * bucket, user pool and logs when the stack is deleted, versioned files, VPC flow logs.
   */
  protectData: boolean;
  /** Optional custom domain (Route 53 hosted zone in this account). Without one, CloudFront's own *.cloudfront.net address is used. */
  domain?: { name: string; hostedZoneId: string; zoneName: string };
  /** Optional sender for e-mail (Amazon SES). An address on `domain` is verified automatically; any other address gets a verification e-mail. */
  emailFrom?: { address: string; name: string };
  /** Optional address that receives alarm e-mails (confirm the subscription e-mail once). */
  alarmEmail?: string;
}

export interface ServiceSize {
  /** Fargate CPU units (256 = 0.25 vCPU). */
  cpu: number;
  memoryMiB: number;
  desired: number;
  /** Upper limit for CPU-based auto scaling (equal to desired = no scaling). */
  max: number;
}

/**
 * Optional settings come from the environment of whoever runs `cdk deploy` (never from files in
 * the repository): CRM_<SHORT>_DOMAIN, CRM_<SHORT>_HOSTED_ZONE_ID, CRM_<SHORT>_ZONE_NAME,
 * CRM_<SHORT>_EMAIL_FROM, CRM_<SHORT>_EMAIL_FROM_NAME, CRM_<SHORT>_ALARM_EMAIL.
 */
function optional(short: string) {
  const read = (key: string) => process.env[`CRM_${short.toUpperCase()}_${key}`] || undefined;
  const domain = read('DOMAIN');
  const hostedZoneId = read('HOSTED_ZONE_ID');
  const emailFrom = read('EMAIL_FROM');
  return {
    domain:
      domain && hostedZoneId
        ? { name: domain, hostedZoneId, zoneName: read('ZONE_NAME') ?? domain.split('.').slice(-2).join('.') }
        : undefined,
    emailFrom: emailFrom ? { address: emailFrom, name: read('EMAIL_FROM_NAME') ?? 'CRM' } : undefined,
    alarmEmail: read('ALARM_EMAIL'),
  };
}

/**
 * AWS region of every environment. Sydney is the region this account can use today; Mumbai
 * (ap-south-1) is closer to users in India and keeps data in India once the account allows it.
 */
export const REGION = process.env.CRM_AWS_REGION || 'ap-southeast-2';

export const ENVIRONMENTS: EnvironmentConfig[] = [
  {
    name: 'development',
    short: 'dev',
    cidr: '10.10.0.0/16',
    nat: 'instance',
    spot: true,
    database: {
      instanceType: 't4g.micro',
      multiAz: false,
      storageGb: 20,
      maxStorageGb: 50,
      backupRetentionDays: 3,
    },
    api: { cpu: 512, memoryMiB: 1024, desired: 1, max: 1 },
    web: { cpu: 256, memoryMiB: 512, desired: 1, max: 1 },
    logRetention: logs.RetentionDays.TWO_WEEKS,
    containerInsights: false,
    protectData: false,
    ...optional('dev'),
  },
  {
    name: 'staging',
    short: 'staging',
    cidr: '10.20.0.0/16',
    nat: 'instance',
    spot: true,
    database: {
      instanceType: 't4g.micro',
      multiAz: false,
      storageGb: 20,
      maxStorageGb: 50,
      backupRetentionDays: 7,
    },
    api: { cpu: 512, memoryMiB: 1024, desired: 1, max: 2 },
    web: { cpu: 256, memoryMiB: 512, desired: 1, max: 2 },
    logRetention: logs.RetentionDays.ONE_MONTH,
    containerInsights: false,
    protectData: false,
    ...optional('staging'),
  },
  {
    name: 'production',
    short: 'prod',
    cidr: '10.30.0.0/16',
    nat: 'gateway',
    spot: false,
    database: {
      instanceType: 't4g.small',
      multiAz: true,
      storageGb: 50,
      maxStorageGb: 200,
      backupRetentionDays: 30,
    },
    api: { cpu: 512, memoryMiB: 1024, desired: 2, max: 4 },
    web: { cpu: 512, memoryMiB: 1024, desired: 2, max: 4 },
    logRetention: logs.RetentionDays.THREE_MONTHS,
    containerInsights: true,
    protectData: true,
    ...optional('prod'),
  },
];
