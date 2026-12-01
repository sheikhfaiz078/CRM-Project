<?php
/**
 * Avon Fitness CRM automated checks (command line only).
 *
 *   php crm_app/tests/run.php --confirm-test-db              business rules, rolled back at the end
 *   php crm_app/tests/run.php --confirm-test-db --concurrency  two processes assigning at once
 *
 * Run it on a local or staging copy, never on the live database: although every rule test runs
 * inside one transaction that is rolled back, the concurrency test commits round-robin counters.
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Forbidden');
}
if (!in_array('--confirm-test-db', $argv, true) && !in_array('--rr-worker', $argv, true)) {
    fwrite(STDERR, "Refusing to run without --confirm-test-db (use a local or staging copy).\n");
    exit(2);
}
require dirname(__DIR__) . '/bootstrap.php';
require __DIR__ . '/lib.php';

// Worker mode for the concurrency test: N assignments, one id per line.
if (($i = array_search('--rr-worker', $argv, true)) !== false) {
    $n = (int)($argv[$i + 1] ?? 50);
    for ($k = 0; $k < $n; $k++) {
        // Inside a transaction, like a real lead, so the deadlock-retry path is exercised too.
        echo DB::txRetry(fn() => Distribution::next(null)) ?? 0, "\n";
    }
    exit(0);
}

if (in_array('--concurrency', $argv, true)) {
    exit(require __DIR__ . '/concurrency.php');
}

$files = glob(__DIR__ . '/test_*.php');
sort($files);
try {
    DB::tx(function () use ($files) {
        foreach ($files as $f) {
            T::section(basename($f, '.php'));
            Auth::cliAs(null);
            setting('__reset');
            require $f;
        }
        throw new RollbackAll();
    });
} catch (RollbackAll) {
    // expected: nothing the tests wrote is kept
} catch (Throwable $e) {
    T::fail('Unexpected error: ' . get_class($e) . ': ' . $e->getMessage() . ' @ ' . basename($e->getFile()) . ':' . $e->getLine());
}
exit(T::summary());
