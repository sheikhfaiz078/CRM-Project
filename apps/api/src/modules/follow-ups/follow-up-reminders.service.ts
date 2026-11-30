import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ENV, type Env } from '../../config/env';
import { SystemDb } from '../../prisma/tenant-db.service';

const INTERVAL_MS = 60_000;
const BATCH = 500;

interface DueRow {
  id: string;
  organization_id: string;
  assigned_to_id: string;
  lead_id: string | null;
  due_at: Date;
  channel: string;
}

/**
 * Sends an in-app reminder to the assigned executive shortly before each pending follow-up is due.
 * Runs every minute in the API process. `FOR UPDATE SKIP LOCKED` plus the `reminder_sent_at` marker
 * make it safe to run on several instances at once: each follow-up is reminded exactly once
 * (again after it is rescheduled). Works across organisations, so it uses the system connection.
 */
@Injectable()
export class FollowUpReminderService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(FollowUpReminderService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly system: SystemDb,
  ) {}

  onApplicationBootstrap(): void {
    if (this.env.REMINDERS_ENABLED && this.env.NODE_ENV !== 'test') {
      this.timer = setInterval(() => {
        this.runDue().catch((error: unknown) =>
          this.logger.error({ err: error }, 'Follow-up reminder run failed'),
        );
      }, INTERVAL_MS);
      this.timer.unref();
    }
  }

  onApplicationShutdown(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  /** Sends the reminders that are due now; returns how many were sent. */
  async runDue(now = new Date()): Promise<number> {
    const horizon = new Date(now.getTime() + this.env.FOLLOW_UP_REMINDER_MINUTES * 60_000);
    const rows = await this.system.client.$queryRaw<DueRow[]>`
      WITH due AS (
        SELECT id FROM follow_ups
        WHERE status = 'pending' AND reminder_sent_at IS NULL AND due_at <= ${horizon}
        ORDER BY due_at
        LIMIT ${BATCH}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE follow_ups f SET reminder_sent_at = ${now}
      FROM due WHERE f.id = due.id
      RETURNING f.id, f.organization_id, f.assigned_to_id, f.lead_id, f.due_at, f.channel::text AS channel`;
    if (rows.length === 0) {
      return 0;
    }
    const leadIds = rows.map((row) => row.lead_id).filter((id): id is string => Boolean(id));
    const orgIds = [...new Set(rows.map((row) => row.organization_id))];
    const [leads, orgs] = await Promise.all([
      this.system.client.lead.findMany({
        where: { id: { in: leadIds } },
        select: { id: true, leadNumber: true, contactName: true },
      }),
      this.system.client.organization.findMany({
        where: { id: { in: orgIds } },
        select: { id: true, timezone: true },
      }),
    ]);
    const leadById = new Map(leads.map((lead) => [lead.id, lead]));
    const zoneByOrg = new Map(orgs.map((org) => [org.id, org.timezone]));

    await this.system.client.notification.createMany({
      data: rows.map((row) => {
        const lead = row.lead_id ? leadById.get(row.lead_id) : undefined;
        const when = new Intl.DateTimeFormat('en-IN', {
          timeZone: zoneByOrg.get(row.organization_id) ?? 'Asia/Kolkata',
          day: 'numeric',
          month: 'short',
          hour: 'numeric',
          minute: '2-digit',
        }).format(row.due_at);
        const overdue = row.due_at < now;
        return {
          organizationId: row.organization_id,
          userId: row.assigned_to_id,
          type: overdue ? 'follow_up.overdue' : 'follow_up.due',
          title: `${overdue ? 'Overdue' : 'Upcoming'} follow-up (${row.channel}) at ${when}`,
          body: lead ? `Lead ${lead.leadNumber}: ${lead.contactName}` : undefined,
          entityType: lead ? 'lead' : 'follow_up',
          entityId: lead ? lead.id : row.id,
        };
      }),
    });
    return rows.length;
  }
}
