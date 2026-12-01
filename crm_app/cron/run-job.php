<?php
/**
 * Avon Fitness CRM scheduled jobs (command line only; this folder is outside public_html).
 *
 * Hostinger hPanel -> Advanced -> Cron Jobs -> Custom, every minute (* * * * *):
 *   /usr/bin/php /home/uXXXXXXXXX/domains/YOURDOMAIN/crm_app/cron/run-job.php due
 *
 * "due" runs every job whose time has come (Meta lead queue and WhatsApp alerts every minute,
 * first-call deadlines and reminders every 5 minutes, Meta reconciliation every 30 minutes, health
 * check daily). One job can also be run by name: php run-job.php sla
 * If the plan only allows a 5-minute cron, use the same line every 5 minutes: everything still
 * runs, new Meta leads and alerts just wait up to 5 minutes.
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Forbidden');
}
require dirname(__DIR__) . '/bootstrap.php';

$job = $argv[1] ?? 'due';
if ($job === 'list') {
    foreach (Jobs::JOBS as $name => [$every, $desc]) {
        printf("%-15s every %5ds  %s\n", $name, $every, $desc);
    }
    exit(0);
}
try {
    $result = $job === 'due' ? Jobs::runDue() : [Jobs::run($job)];
} catch (InvalidArgumentException $e) {
    fwrite(STDERR, $e->getMessage() . " (php run-job.php list shows the jobs)\n");
    exit(2);
}
echo '[' . date('Y-m-d H:i:s') . '] ' . json_encode($result) . PHP_EOL;
$failed = array_filter($result, fn($r) => ($r['status'] ?? '') === 'failed');
exit($failed ? 1 : 0);
