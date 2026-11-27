import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { HealthCheck, HealthCheckService } from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';
import { ENV, type Env } from '../config/env';
import { Public } from '../modules/access/access.decorators';
import { DatabaseHealthIndicator } from './database.health';

@ApiTags('Health')
@SkipThrottle()
@Public()
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly database: DatabaseHealthIndicator,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Readiness: the API can serve requests (database reachable). Used by the load balancer. */
  @Get()
  @HealthCheck()
  @ApiOperation({ summary: 'Readiness check including the database' })
  @ApiOkResponse({ description: 'API and database are healthy' })
  @ApiServiceUnavailableResponse({ description: 'A dependency is down' })
  readiness() {
    return this.health.check([() => this.database.isHealthy()]);
  }

  /** Liveness: the process is running. Used by the container health check; no dependencies. */
  @Get('live')
  @ApiOperation({ summary: 'Liveness check (process only)' })
  liveness() {
    return { status: 'ok', version: this.env.APP_VERSION, uptimeSeconds: Math.round(process.uptime()) };
  }
}
