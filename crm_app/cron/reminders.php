<?php
/**
 * GymSales CRM scheduled jobs.
 *
 * Hostinger hPanel → Advanced → Cron Jobs → Custom, every 5 minutes, so WhatsApp reminders go out on time:
 *   /usr/bin/php /home/uXXXXXXXXX/domains/yourdomain.com/crm_app/cron/reminders.php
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
