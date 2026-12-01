<?php
/**
 * Fetch Meta leads the webhook missed (every 30 minutes).
 * Same as: php run-job.php meta-reconcile   (run-job.php due runs every job when it is due)
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Forbidden');
}
$argv = [__FILE__, 'meta-reconcile'];
require __DIR__ . '/run-job.php';
