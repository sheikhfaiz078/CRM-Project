<?php
/**
 * URL trigger for the scheduled jobs, for hosting plans or external cron
 * services that can only call a URL. Requires the secret cron_key from
 * crm_app/config/config.php:  https://crm.example.com/cron.php?key=...
 * Prefer the CLI cron (crm_app/cron/run-job.php due) when available. Runs every job that is due.
 */
declare(strict_types=1);

define('PUBLIC_ROOT', __DIR__);
foreach ([__DIR__ . '/../crm_app/bootstrap.php', __DIR__ . '/../../crm_app/bootstrap.php', __DIR__ . '/crm_app/bootstrap.php'] as $f) {
    if (is_file($f)) {
        require $f;
        break;
    }
}
if (!function_exists('config')) {
    http_response_code(500);
    exit('Not installed');
}
header('Content-Type: text/plain; charset=utf-8');
header('X-Robots-Tag: noindex');
$key = (string)($_GET['key'] ?? '');
$expected = (string)config('cron_key', '');
if ($expected === '' || strlen($expected) < 16 || !hash_equals($expected, $key)) {
    http_response_code(403);
    exit('Forbidden');
}
echo json_encode(Jobs::runDue());
