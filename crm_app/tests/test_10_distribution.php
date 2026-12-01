<?php
declare(strict_types=1);

// One distribution engine: fair order, skips, daily limits, team pools, history, SLA start.
DB::run('UPDATE users SET in_round_robin = 0');
DB::run('DELETE FROM round_robin_counters');
setting_set('assignment_mode', 'round_robin');
foreach (DB::col("SELECT setting_key FROM company_settings WHERE setting_key LIKE 'dist_pool_%'") as $k) {
    setting_set((string)$k, '0');
}

$mgr = T::user('Dist Manager', 'sales_manager');
$tl = T::user('Dist Leader', 'team_leader', $mgr);
$rahul = T::user('Rahul', 'sales_executive', $tl, ['in_round_robin' => 1]);
$amit = T::user('Amit', 'sales_executive', $tl, ['in_round_robin' => 1]);
$neha = T::user('Neha', 'sales_executive', $tl, ['in_round_robin' => 1]);

$got = [];
for ($i = 0; $i < 6; $i++) {
    $got[] = T::owner(T::lead()['id']);
}
T::eq([$rahul, $amit, $neha, $rahul, $amit, $neha], $got, 'Round-robin cycles Rahul → Amit → Neha → Rahul → Amit → Neha');

$lead = T::lead();
T::eq('round_robin', DB::val('SELECT method FROM lead_assignments WHERE lead_id = ? ORDER BY id DESC LIMIT 1', [$lead['id']]), 'Assignment history records the round-robin method');
$a = DB::row('SELECT assigned_at FROM leads WHERE id = ?', [$lead['id']]);
T::ok(!empty($a['assigned_at']), 'Assignment timestamp is recorded');

DB::run('UPDATE users SET lead_paused = 1 WHERE id = ?', [$amit]);
$got = [];
for ($i = 0; $i < 4; $i++) {
    $got[] = T::owner(T::lead()['id']);
}
T::ok(!in_array($amit, $got, true), 'Paused executive is skipped', $got);
DB::run('UPDATE users SET lead_paused = 0 WHERE id = ?', [$amit]);

DB::run('UPDATE users SET is_active = 0 WHERE id = ?', [$neha]);
$got = [];
for ($i = 0; $i < 4; $i++) {
    $got[] = T::owner(T::lead()['id']);
}
T::ok(!in_array($neha, $got, true), 'Inactive executive is skipped', $got);
DB::run('UPDATE users SET is_active = 1 WHERE id = ?', [$neha]);

$today = Distribution::assignedToday($rahul);
DB::run('UPDATE users SET daily_lead_limit = ? WHERE id = ?', [$today, $rahul]);
$got = [];
for ($i = 0; $i < 4; $i++) {
    $got[] = T::owner(T::lead()['id']);
}
T::ok(!in_array($rahul, $got, true), 'Executive at the daily lead limit is skipped', $got);
DB::run('UPDATE users SET daily_lead_limit = NULL WHERE id = ?', [$rahul]);

DB::run('UPDATE users SET lead_paused = 1 WHERE id IN (?, ?, ?)', [$rahul, $amit, $neha]);
$lead = T::lead();
T::eq(null, T::owner($lead['id']), 'When nobody is available the lead stays unassigned');
DB::run('UPDATE users SET lead_paused = 0 WHERE id IN (?, ?, ?)', [$rahul, $amit, $neha]);

// Team pool for one source
$tl2 = T::user('Other Leader', 'team_leader', $mgr);
$ravi = T::user('Ravi', 'sales_executive', $tl2, ['in_round_robin' => 1]);
$fb = (int)DB::val("SELECT id FROM lead_sources WHERE name = 'Facebook Ads'");
setting_set('dist_pool_' . $fb, (string)$tl2);
$got = [];
for ($i = 0; $i < 3; $i++) {
    $got[] = T::owner(T::lead(['source_id' => $fb])['id']);
}
T::eq([$ravi, $ravi, $ravi], $got, 'Facebook leads routed to one team go only to that team');
$web = (int)DB::val("SELECT id FROM lead_sources WHERE name = 'Website'");
$other = T::owner(T::lead(['source_id' => $web])['id']);
T::ok(in_array($other, [$rahul, $amit, $neha, $ravi], true), 'Other sources still use the shared pool', $other);
setting_set('dist_pool_' . $fb, '0');

// Same engine for every source method
foreach (['api', 'import', 'meta', 'whatsapp'] as $m) {
    $l = T::lead([], ['method' => $m]);
    T::ok(T::owner($l['id']) !== null, "Lead created via '$m' is assigned by the same engine");
}

// SLA starts with every assignment
$sla = DB::row("SELECT * FROM lead_first_call_sla WHERE lead_id = ? AND status = 'open'", [$l['id']]);
T::ok($sla !== null, 'First-call SLA starts when the lead is assigned');
if ($sla) {
    T::eq(FirstCallSla::hours() * 3600, strtotime($sla['due_at']) - strtotime($sla['assigned_at']), 'SLA due time is assignment + configured hours');
}

// Manual assignment by setting still works and is recorded
setting_set('assignment_mode', 'manual');
$l = T::lead();
T::eq(null, T::owner($l['id']), 'Manual mode leaves API leads unassigned for a manager to assign');
Auth::cliAs($mgr);
LeadService::assign($l['id'], $amit, 'manual', 'Manager override');
T::eq($amit, T::owner($l['id']), 'Manager can assign manually (override)');
T::eq('manual', DB::val('SELECT method FROM lead_assignments WHERE lead_id = ? ORDER BY id DESC LIMIT 1', [$l['id']]), 'Manual override is in the assignment history');
