<?php
declare(strict_types=1);

/**
 * Simultaneous assignment: two processes ask the engine for 60 executives each at the same time.
 * With the counter row locked, the pool of three is used in strict rotation, so each person gets
 * exactly a third (40). Commits counter rows, then restores the previous state.
 */
$before = DB::row("SELECT * FROM round_robin_counters WHERE pool_key = 'all'");
$poolBefore = DB::pairs('SELECT id, in_round_robin FROM users');
$pausedBefore = DB::pairs('SELECT id, lead_paused FROM users');
$limitsBefore = DB::pairs('SELECT id, IFNULL(daily_lead_limit, -1) FROM users');
$ids = array_map('intval', DB::col("SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE u.is_active = 1 ORDER BY u.id LIMIT 3"));
if (count($ids) < 3) {
    T::fail('Need at least 3 active users for the concurrency test');
    return T::summary();
}
T::section('concurrency');
$restore = function () use ($before, $poolBefore, $pausedBefore, $limitsBefore) {
    foreach ($poolBefore as $id => $v) {
        DB::run('UPDATE users SET in_round_robin = ?, lead_paused = ?, daily_lead_limit = ? WHERE id = ?', [$v, $pausedBefore[$id], (int)$limitsBefore[$id] < 0 ? null : $limitsBefore[$id], $id]);
    }
    DB::run("DELETE FROM round_robin_counters WHERE pool_key = 'all'");
    if ($before) {
        DB::insert('round_robin_counters', $before);
    }
};
try {
    DB::run('UPDATE users SET in_round_robin = 0');
    $p = [];
    DB::run('UPDATE users SET in_round_robin = 1, lead_paused = 0, daily_lead_limit = NULL WHERE id IN (' . DB::in($ids, $p) . ')', $p);
    DB::run("DELETE FROM round_robin_counters WHERE pool_key = 'all'");

    $cmd = [PHP_BINARY, __DIR__ . '/run.php', '--rr-worker', '60'];
    $procs = [];
    for ($w = 0; $w < 2; $w++) {
        $procs[$w] = proc_open($cmd, [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes[$w]);
    }
    $picks = [];
    foreach ($procs as $w => $proc) {
        $out = stream_get_contents($pipes[$w][1]);
        $err = stream_get_contents($pipes[$w][2]);
        proc_close($proc);
        if (trim($err) !== '') {
            T::fail('Worker error: ' . trim($err));
        }
        foreach (preg_split('/\R/', trim($out)) as $v) {
            $picks[] = (int)$v;
        }
    }
    $counts = array_count_values($picks);
    ksort($counts);
    T::eq(120, count($picks), 'Two processes made 120 assignments');
    T::ok(!isset($counts[0]), 'No assignment failed');
    T::eq([40, 40, 40], array_values($counts), 'Each of the 3 executives received exactly 40 (no double assignment under concurrency)');
    T::eq(120, (int)DB::val("SELECT assigned FROM round_robin_counters WHERE pool_key = 'all'"), 'Counter in MySQL matches the number of assignments');
} finally {
    $restore();
}
return T::summary();
