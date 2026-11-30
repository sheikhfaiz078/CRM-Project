#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as route53 from 'aws-cdk-lib/aws-route53';
import { ENVIRONMENTS, REGION } from '../lib/config';
import { EnvironmentStack } from '../lib/environment-stack';
import { SharedStack } from '../lib/shared-stack';

/**
 * Stacks:
 *   CrmShared        image repositories + GitHub Actions deploy role (once per account)
 *   Crm-dev          development   ┐
 *   Crm-staging      staging       ├ one complete, isolated environment each
 *   Crm-prod         production    ┘
 *   Crm-<env>-cert   CloudFront certificate in us-east-1 (only with a custom domain)
 *
 * The account comes from the AWS credentials of whoever runs cdk (never from this repository).
 * Context:
 *   -c imageTag=<git sha>   images to run (required to deploy an environment)
 *   -c start=false          first deploy: create everything but start no containers yet
 */
const app = new cdk.App();
const account = process.env.CDK_DEFAULT_ACCOUNT;
const env = { account, region: REGION };
const imageTag = String(app.node.tryGetContext('imageTag') ?? 'not-built-yet');
const startServices = String(app.node.tryGetContext('start') ?? 'true') !== 'false';

new SharedStack(app, 'CrmShared', {
  env,
  description: 'CRM: container image repositories and the GitHub Actions deploy role',
  githubRepository: String(app.node.tryGetContext('githubRepository') ?? 'sheikhfaiz078/CRM-Project'),
  githubEnvironments: ENVIRONMENTS.map((config) => config.name),
  terminationProtection: true,
});

for (const config of ENVIRONMENTS) {
  let cdnCertificate: acm.ICertificate | undefined;
  if (config.domain) {
    const certStack = new cdk.Stack(app, `Crm-${config.short}-cert`, {
      env: { account, region: 'us-east-1' },
      crossRegionReferences: true,
      description: `CRM ${config.name}: CloudFront certificate (must live in us-east-1)`,
    });
    cdnCertificate = new acm.Certificate(certStack, 'CdnCertificate', {
      domainName: config.domain.name,
      validation: acm.CertificateValidation.fromDns(
        route53.HostedZone.fromHostedZoneAttributes(certStack, 'Zone', {
          hostedZoneId: config.domain.hostedZoneId,
          zoneName: config.domain.zoneName,
        }),
      ),
    });
  }
  new EnvironmentStack(app, `Crm-${config.short}`, {
    env,
    crossRegionReferences: Boolean(config.domain),
    description: `CRM ${config.name}: network, database, containers, CDN, sign-in and monitoring`,
    config,
    imageTag,
    startServices,
    cdnCertificate,
    terminationProtection: config.protectData,
  });
}
