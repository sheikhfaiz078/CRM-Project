<?php
/**
 * Check first-call deadlines and escalate (every 5 minutes).
 * Same as: php run-job.php sla   (run-job.php due runs every job when it is due)
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Forbidden');
}
$argv = [__FILE__, 'sla'];
require __DIR__ . '/run-job.php';
