<?php
/**
 * GymSales CRM scheduled jobs.
 *
 * Older single-job entry point, kept so existing cron lines keep working. New installations should
 * use run-job.php due every minute instead (it includes these reminders).
 *
 * This script only runs from the command line. For URL-based cron services,
 * use public_html/cron.php?key=YOUR_CRON_KEY instead.
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Forbidden');
}
require dirname(__DIR__) . '/bootstrap.php';

$result = CronRunner::run();
echo '[' . date('Y-m-d H:i:s') . '] ' . json_encode($result) . PHP_EOL;
