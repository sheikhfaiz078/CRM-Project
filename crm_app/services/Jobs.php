<?php
declare(strict_types=1);

/**
 * Background jobs for shared hosting (Avon Fitness edition). Hostinger has no permanent PHP worker,
 * so all work waits in MySQL tables and these jobs are run by cron:
 *
 *   php crm_app/cron/run-job.php due          every minute: runs whatever is due (recommended)
 *   php crm_app/cron/run-job.php <job>        one job now (see JOBS)
 *
 * Each job has its own lock file (a second copy of the same job exits straight away), writes a row
 * to cron_execution_logs, and is safe to repeat: work is only marked done after it succeeded, so
 * nothing is lost if the server restarts in the middle.
 */
final class Jobs
{
    /** job => [interval in seconds, description] */
    public const JOBS = [
        'lead-queue' => [60, 'Import new Meta (Facebook / Instagram) leads waiting in the queue'],
        'notifications' => [60, 'Send WhatsApp alerts waiting in the queue'],
        'sla' => [300, 'Check first-call deadlines and escalate overdue leads'],
        'reminders' => [300, 'Follow-up reminders, quotation expiry, overdue invoices, WhatsApp automations'],
        'retry' => [300, 'Retry Meta leads that failed to import'],
        'meta-reconcile' => [1800, 'Fetch Meta leads the webhook may have missed'],
        'daily' => [86400, 'Health check and clean-up of old logs'],
    ];

    public static function run(string $job): array
    {
        if (!isset(self::JOBS[$job])) {
            throw new InvalidArgumentException('Unknown job: ' . $job);
        }
        $dir = STORAGE_PATH . '/locks';
        if (!is_dir($dir)) {
            @mkdir($dir, 0750, true);
        }
        $fh = fopen($dir . '/' . $job . '.lock', 'c');
        if (!$fh || !flock($fh, LOCK_EX | LOCK_NB)) {
            DB::insert('cron_execution_logs', ['job' => $job, 'started_at' => now(), 'finished_at' => now(), 'status' => 'skipped', 'summary' => 'Previous run still in progress.']);
            return ['job' => $job, 'status' => 'skipped'];
        }
        Auth::actAsSystem();
        $logId = DB::insert('cron_execution_logs', ['job' => $job, 'started_at' => now(), 'status' => 'running']);
        $t = microtime(true);
        try {
            $summary = self::work($job);
            $summary['seconds'] = round(microtime(true) - $t, 2);
            DB::update('cron_execution_logs', ['finished_at' => now(), 'status' => 'ok', 'summary' => json_encode($summary)], 'id = ?', [$logId]);
            setting_set('job_last_ok_' . $job, now());
            return ['job' => $job, 'status' => 'ok'] + $summary;
        } catch (Throwable $e) {
            if (DB::inTransaction()) {
                // a failed job must not leave a transaction open for the next one
                try { DB::pdo()->rollBack(); } catch (Throwable) {}
            }
            DB::update('cron_execution_logs', ['finished_at' => now(), 'status' => 'failed', 'error' => mb_substr($e->getMessage(), 0, 1000)], 'id = ?', [$logId]);
            app_log('error', 'Job ' . $job . ' failed: ' . $e->getMessage());
            return ['job' => $job, 'status' => 'failed', 'error' => $e->getMessage()];
        } finally {
            flock($fh, LOCK_UN);
            fclose($fh);
        }
    }

    /** Runs every job whose interval has passed since its last start. */
    public static function runDue(): array
    {
        Migrator::run();
        $last = DB::pairs("SELECT job, MAX(started_at) FROM cron_execution_logs WHERE status IN ('ok','failed','running') GROUP BY job");
        $out = [];
        foreach (self::JOBS as $job => [$every]) {
            $prev = isset($last[$job]) ? strtotime((string)$last[$job]) : 0;
            // 10 s of slack so a job due "every minute" is not skipped by a cron that fires a little early
            if (time() - $prev >= $every - 10) {
                $out[] = self::run($job);
            }
        }
        return $out;
    }

    private static function work(string $job): array
    {
        switch ($job) {
            case 'lead-queue':
                return MetaLeads::processQueue(100);
            case 'notifications':
                [$sent, $failed, $waiting] = NotificationQueue::process(100);
                return compact('sent', 'failed', 'waiting');
            case 'sla':
                return ['escalated' => FirstCallSla::monitor(300)];
            case 'reminders':
                return CronRunner::run();
            case 'retry':
                return ['requeued' => MetaLeads::retryFailed()];
            case 'meta-reconcile':
                return MetaLeads::reconcile();
            case 'daily':
                return self::daily();
        }
        return [];
    }

    /** Health check: tells admins (once a day) about failures that need a person. Clean-up of old logs. */
    private static function daily(): array
    {
        $health = [
            'meta_failed' => (int)DB::val("SELECT COUNT(*) FROM meta_webhook_events WHERE status = 'failed'"),
            'whatsapp_failed' => (int)DB::val("SELECT COUNT(*) FROM whatsapp_notification_queue WHERE status = 'failed' AND created_at > DATE_SUB(NOW(), INTERVAL 7 DAY)"),
            'first_call_overdue' => (int)DB::val("SELECT COUNT(*) FROM lead_first_call_sla WHERE status = 'overdue'"),
            'jobs_failed_24h' => (int)DB::val("SELECT COUNT(*) FROM cron_execution_logs WHERE status = 'failed' AND started_at > DATE_SUB(NOW(), INTERVAL 1 DAY)"),
            'unassigned_leads' => (int)DB::val('SELECT COUNT(*) FROM leads WHERE assigned_to IS NULL AND deleted_at IS NULL'),
        ];
        $problems = array_filter([
            $health['meta_failed'] ? $health['meta_failed'] . ' Meta lead(s) could not be imported' : null,
            $health['whatsapp_failed'] ? $health['whatsapp_failed'] . ' WhatsApp alert(s) failed this week' : null,
            $health['jobs_failed_24h'] ? $health['jobs_failed_24h'] . ' scheduled job run(s) failed in the last day' : null,
        ]);
        if ($problems) {
            Notifier::send(Notifier::usersWith('settings.manage'), 'system', 'CRM health check: action needed', implode('. ', $problems) . '.', Notifier::link('settings/system'), 'health:' . date('Y-m-d'));
        }
        $cleaned = DB::run('DELETE FROM cron_execution_logs WHERE started_at < DATE_SUB(NOW(), INTERVAL 60 DAY)')->rowCount();
        // Raw Meta payloads are only needed while an import can still be retried; the imported lead keeps every field.
        $cleaned += DB::run("UPDATE meta_webhook_events SET payload = NULL WHERE status IN ('imported','duplicate') AND processed_at < DATE_SUB(NOW(), INTERVAL 90 DAY) AND payload IS NOT NULL")->rowCount();
        setting_set('health_last', json_encode($health + ['at' => now()]));
        return $health + ['cleaned' => $cleaned];
    }

    /** Last run of each job for the System status page. */
    public static function status(): array
    {
        $rows = [];
        foreach (self::JOBS as $job => [$every, $desc]) {
            $last = DB::row('SELECT * FROM cron_execution_logs WHERE job = ? ORDER BY id DESC LIMIT 1', [$job]);
            $lastOk = setting('job_last_ok_' . $job, '');
            $late = !$lastOk || time() - strtotime((string)$lastOk) > max(3 * $every, 900);
            $rows[$job] = ['every' => $every, 'desc' => $desc, 'last' => $last, 'last_ok' => $lastOk, 'late' => $late];
        }
        return $rows;
    }
}
