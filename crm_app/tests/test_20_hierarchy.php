<?php
declare(strict_types=1);

// Admin -> Manager -> Team Leader -> Executive visibility, enforced in SQL.
setting_set('assignment_mode', 'manual');
$mgrA = T::user('Manager A', 'sales_manager');
$tlA = T::user('Leader A', 'team_leader', $mgrA);
$exA1 = T::user('Exec A1', 'sales_executive', $tlA);
$exA2 = T::user('Exec A2', 'sales_executive', $tlA);
$mgrB = T::user('Manager B', 'sales_manager');
$exB = T::user('Exec B', 'sales_executive', $mgrB);
$admin = (int)DB::val("SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.slug IN ('super_admin','admin') AND u.is_active = 1 ORDER BY u.id LIMIT 1");

$l1 = T::lead([], ['assigned_to' => $exA1])['id'];
$l2 = T::lead([], ['assigned_to' => $exA2])['id'];
$l3 = T::lead([], ['assigned_to' => $exB])['id'];

$visible = function (int $uid, array $ids): array {
    Auth::cliAs($uid);
    [$s, $p] = Scope::leads('l');
    $q = [];
    $in = DB::in($ids, $q);
    return array_map('intval', DB::col("SELECT l.id FROM leads l WHERE l.id IN ($in)" . $s . ' ORDER BY l.id', array_merge($q, $p)));
};
$all = [$l1, $l2, $l3];
T::eq([$l1], $visible($exA1, $all), 'Executive sees only their own leads');
T::eq([$l1, $l2], $visible($tlA, $all), "Team leader sees their executives' leads only");
T::eq([$l1, $l2], $visible($mgrA, $all), "Manager sees their whole team's leads, not other teams'");
T::eq([$l3], $visible($mgrB, $all), "Manager B sees only team B's leads");
T::eq($all, $visible($admin, $all), 'Admin sees every lead');

Auth::cliAs($tlA);
T::ok(Scope::inMyTeam($exA1) && !Scope::inMyTeam($exB), 'Team leader can assign within the team only');
Auth::cliAs($mgrA);
T::ok(Scope::inMyTeam($tlA) && Scope::inMyTeam($exA2) && !Scope::inMyTeam($exB), 'Manager can assign within the whole team only');
Auth::cliAs($admin);
T::ok(Scope::inMyTeam($exB), 'Admin can assign to anyone');

Auth::cliAs($exA1);
T::ok(!Auth::can('leads.view_all') && !Auth::can('leads.assign'), 'Executive has no view-all or assign permission');
Auth::cliAs($tlA);
T::ok(Auth::can('leads.assign') && !Auth::can('leads.view_all') && !Auth::can('settings.manage'), 'Team leader can assign, cannot view all or change settings');
Auth::cliAs($mgrA);
T::ok(!Auth::can('leads.view_all'), 'Manager no longer has view-all (team-scoped)');

// Customers and quotations follow the same tree
$cust = LeadService::convert($l1);
Auth::cliAs($exA2);
[$s, $p] = Scope::customers('c');
T::eq(0, (int)DB::val('SELECT COUNT(*) FROM customers c WHERE c.id = ?' . $s, array_merge([$cust], $p)), "Executive cannot see a team-mate's customer");
Auth::cliAs($tlA);
[$s, $p] = Scope::customers('c');
T::eq(1, (int)DB::val('SELECT COUNT(*) FROM customers c WHERE c.id = ?' . $s, array_merge([$cust], $p)), "Team leader sees their executive's customer");
Auth::cliAs($mgrB);
[$s, $p] = Scope::customers('c');
T::eq(0, (int)DB::val('SELECT COUNT(*) FROM customers c WHERE c.id = ?' . $s, array_merge([$cust], $p)), "Another team's manager cannot see it");

// sales_users() lists only the team for assignment drop-downs
Auth::cliAs($tlA);
$opts = array_map('intval', array_keys(sales_users()));
sort($opts);
$exp = [$tlA, $exA1, $exA2];
sort($exp);
T::eq($exp, $opts, "Team leader's assignment list contains only their team");
