<?php
/**
 * Retry Meta leads that failed to import (every 5 minutes).
 * Same as: php run-job.php retry   (run-job.php due runs every job when it is due)
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Forbidden');
}
$argv = [__FILE__, 'retry'];
require __DIR__ . '/run-job.php';
