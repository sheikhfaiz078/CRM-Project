<?php
/**
 * Import Meta leads waiting in the queue (every minute).
 * Same as: php run-job.php lead-queue   (run-job.php due runs every job when it is due)
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Forbidden');
}
$argv = [__FILE__, 'lead-queue'];
require __DIR__ . '/run-job.php';
