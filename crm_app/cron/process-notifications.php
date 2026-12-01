<?php
/**
 * Send WhatsApp alerts waiting in the queue (every minute).
 * Same as: php run-job.php notifications   (run-job.php due runs every job when it is due)
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Forbidden');
}
$argv = [__FILE__, 'notifications'];
require __DIR__ . '/run-job.php';
