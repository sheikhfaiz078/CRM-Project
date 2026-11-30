import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ENV, type Env } from '../../config/env';
import { SystemDb } from '../../prisma/tenant-db.service';
import { WhatsappService } from './whatsapp.service';

const INTERVAL_MS = 15_000;
const BATCH = 50;
/** A message still "pending" after this long was interrupted (the process stopped mid-send). */
const STUCK_AFTER_MS = 10 * 60_000;

/**
 * Retries WhatsApp messages that Meta could not take because of a temporary problem (rate limits,
 * outages): after 30 seconds, 2, 10 and 30 minutes, then the message is marked failed. Runs in the
 * API process every 15 seconds; `FOR UPDATE SKIP LOCKED` lets several instances run it at once
 * without sending a message twice.
 */
@Injectable()
export class WhatsappRetryService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(WhatsappRetryService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly system: SystemDb,
    private readonly whatsapp: WhatsappService,
  ) {}

  onApplicationBootstrap(): void {
    if (this.env.MESSAGE_RETRY_ENABLED && this.env.NODE_ENV !== 'test') {
      this.timer = setInterval(() => {
        if (this.running) return;
        this.running = true;
        this.runDue()
          .catch((error: unknown) => this.logger.error({ err: error }, 'WhatsApp retry run failed'))
          .finally(() => (this.running = false));
      }, INTERVAL_MS);
      this.timer.unref();
    }
  }

  onApplicationShutdown(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  /** Sends the retries that are due; returns how many were attempted. */
  async runDue(now = new Date()): Promise<number> {
    // A send that never finished may or may not have reached Meta: a person decides whether to resend.
    await this.system.client.$executeRaw`
      UPDATE whatsapp_messages
      SET status = 'failed', next_attempt_at = NULL, status_at = ${now},
          error_code = 'INTERRUPTED',
          error_message = 'Sending was interrupted; check with the customer before sending again'
      WHERE status = 'pending' AND direction = 'outbound'
        AND status_at < ${new Date(now.getTime() - STUCK_AFTER_MS)}`;

    const rows = await this.system.client.$queryRaw<{ id: string; organization_id: string }[]>`
      WITH due AS (
        SELECT id FROM whatsapp_messages
        WHERE status = 'queued' AND next_attempt_at <= ${now}
        ORDER BY next_attempt_at
        LIMIT ${BATCH}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE whatsapp_messages m SET status = 'pending', next_attempt_at = NULL, status_at = ${now}
      FROM due WHERE m.id = due.id
      RETURNING m.id, m.organization_id`;
    for (const row of rows) {
      try {
        await this.whatsapp.retryQueued(row.organization_id, row.id);
      } catch (error) {
        this.logger.error({ err: error, messageId: row.id }, 'WhatsApp retry failed');
      }
    }
    return rows.length;
  }
}
