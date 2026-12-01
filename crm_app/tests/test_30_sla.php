<?php
declare(strict_types=1);

// Call logs, 24-hour first-call SLA, escalation, reassignment policy.
setting_set('assignment_mode', 'manual');
setting_set('first_call_sla_hours', '24');
setting_set('sla_on_reassign', 'restart');
setting_set('sla_alert_admins', '0');
$mgr = T::user('SLA Manager', 'sales_manager', null, ['phone' => '9876500001']);
$tl = T::user('SLA Leader', 'team_leader', $mgr, ['phone' => '9876500002']);
$ex = T::user('SLA Exec', 'sales_executive', $tl, ['phone' => '9876500003']);
$ex2 = T::user('SLA Exec Two', 'sales_executive', $tl);
$other = T::user('Unrelated Manager', 'sales_manager', null, ['phone' => '9876500009']);

// Attempt stops the clock; attempt and conversation are told apart
$l = T::lead([], ['assigned_to' => $ex])['id'];
Auth::cliAs($ex);
FirstCallSla::logCall($l, 'not_answered', 'No answer');
$sla = DB::row('SELECT * FROM lead_first_call_sla WHERE lead_id = ? ORDER BY id DESC LIMIT 1', [$l]);
T::eq('met', $sla['status'], 'A recorded attempt (not answered) stops the SLA clock');
T::eq('contact_attempted', LeadService::statusSlug((int)DB::val('SELECT status_id FROM leads WHERE id = ?', [$l])), 'Not answered moves the lead to Contact Attempted');
FirstCallSla::logCall($l, 'connected', 'Discussed treadmill');
T::eq('contacted', LeadService::statusSlug((int)DB::val('SELECT status_id FROM leads WHERE id = ?', [$l])), 'A real conversation moves the lead to Contacted');
T::eq(['0', '1'], array_map('strval', DB::col('SELECT connected FROM lead_call_logs WHERE lead_id = ? ORDER BY id', [$l])), 'Call log keeps attempts and conversations apart');
try {
    FirstCallSla::logCall($l, 'made_up');
    T::fail('Unknown call outcome is rejected');
} catch (DomainException) {
    T::ok(true, 'Unknown call outcome is rejected');
}

// Overdue -> escalation to team leader and manager only
$l2 = T::lead(['requirement' => 'Commercial treadmill'], ['assigned_to' => $ex])['id'];
$slaId = (int)DB::val("SELECT id FROM lead_first_call_sla WHERE lead_id = ? AND status = 'open'", [$l2]);
DB::run('UPDATE lead_first_call_sla SET assigned_at = DATE_SUB(NOW(), INTERVAL 25 HOUR), due_at = DATE_SUB(NOW(), INTERVAL 1 HOUR) WHERE id = ?', [$slaId]);
Auth::cliAs(null);
$n = FirstCallSla::monitor();
T::ok($n >= 1, 'Monitor finds the overdue lead', $n);
T::eq('overdue', DB::val('SELECT status FROM lead_first_call_sla WHERE id = ?', [$slaId]), 'Lead is marked First Call Overdue');
$esc = DB::all("SELECT user_id, level, channel FROM lead_escalations WHERE sla_id = ? ORDER BY user_id, channel", [$slaId]);
$inApp = array_map(fn($e) => (int)$e['user_id'], array_filter($esc, fn($e) => $e['channel'] === 'in_app'));
sort($inApp);
$exp = [$mgr, $tl];
sort($exp);
T::eq($exp, array_values($inApp), 'Team leader and manager are alerted in the CRM');
T::ok(!in_array($other, $inApp, true), 'Unrelated manager is not alerted');
T::eq(2, (int)DB::val("SELECT COUNT(*) FROM notifications WHERE dedupe_key LIKE ?", ['sla:' . $slaId . ':%']), 'In-app notifications created for both');
$q = DB::all('SELECT * FROM whatsapp_notification_queue WHERE lead_id = ? ORDER BY user_id', [$l2]);
T::eq(2, count($q), 'WhatsApp alerts queued for team leader and manager');
if ($q) {
    $params = json_decode($q[0]['params'], true);
    T::eq('avon_first_call_overdue', $q[0]['template_name'], 'Alert uses the avon_first_call_overdue template');
    T::eq(9, count($params), 'Template gets all 9 variables');
    T::eq('Commercial treadmill', $params[4], 'Product variable falls back to the requirement');
    T::eq('SLA Leader', $params[6], 'Team leader variable is filled');
}
T::eq(0, FirstCallSla::monitor(), 'Running the monitor again does not escalate twice');
T::ok(str_contains((string)DB::val("SELECT description FROM lead_activities WHERE lead_id = ? AND activity_type = 'sla' ORDER BY id DESC LIMIT 1", [$l2]), 'First call overdue'), 'Escalation is written to the lead timeline');

// WhatsApp alert switched off for a person -> CRM alert only
DB::run('UPDATE users SET wa_alerts = 0 WHERE id = ?', [$mgr]);
$l3 = T::lead([], ['assigned_to' => $ex])['id'];
DB::run("UPDATE lead_first_call_sla SET due_at = DATE_SUB(NOW(), INTERVAL 1 MINUTE) WHERE lead_id = ? AND status = 'open'", [$l3]);
FirstCallSla::monitor();
T::eq([$tl], array_map('intval', DB::col('SELECT user_id FROM whatsapp_notification_queue WHERE lead_id = ?', [$l3])), 'Users who turned WhatsApp alerts off get only CRM alerts');
DB::run('UPDATE users SET wa_alerts = 1 WHERE id = ?', [$mgr]);

// Global admin alerts
setting_set('sla_alert_admins', '1');
$levels = FirstCallSla::recipients($ex);
T::ok(in_array('admin', $levels, true), 'Admins are added when global alerts are on');
setting_set('sla_alert_admins', '0');
T::ok(!in_array('admin', FirstCallSla::recipients($ex), true), 'Admins are not alerted when global alerts are off');

// Late call closes an overdue SLA
Auth::cliAs($ex);
FirstCallSla::logCall($l2, 'busy');
T::eq('met', DB::val('SELECT status FROM lead_first_call_sla WHERE id = ?', [$slaId]), 'A late attempt closes the overdue SLA');

// Reassignment: history kept, new owner gets a fresh SLA
$l4 = T::lead([], ['assigned_to' => $ex])['id'];
Auth::cliAs($tl);
LeadService::assign($l4, $ex2, 'manual', 'Exec on leave');
$rows = DB::all('SELECT assigned_to, status, closed_reason FROM lead_first_call_sla WHERE lead_id = ? ORDER BY id', [$l4]);
T::eq(['closed', 'open'], array_column($rows, 'status'), 'Reassignment closes the old SLA and opens a new one');
T::eq($ex2, (int)end($rows)['assigned_to'], 'New SLA belongs to the new owner');
T::eq(2, (int)DB::val('SELECT COUNT(*) FROM lead_assignments WHERE lead_id = ?', [$l4]), 'Assignment history keeps both owners');

setting_set('sla_on_reassign', 'keep');
Auth::cliAs($ex2);
FirstCallSla::logCall($l4, 'connected');
Auth::cliAs($tl);
LeadService::assign($l4, $ex, 'manual');
T::eq(0, (int)DB::val("SELECT COUNT(*) FROM lead_first_call_sla WHERE lead_id = ? AND status = 'open'", [$l4]), "Policy 'keep': an already-called lead gets no new SLA");
setting_set('sla_on_reassign', 'restart');

// Won/lost leads get no SLA
$l5 = T::lead([], ['status_id' => LeadService::statusId('won')]);
DB::run('DELETE FROM lead_first_call_sla WHERE lead_id = ?', [$l5['id']]);
FirstCallSla::start($l5['id'], $ex);
T::eq(0, (int)DB::val('SELECT COUNT(*) FROM lead_first_call_sla WHERE lead_id = ?', [$l5['id']]), 'Closed (won) leads get no SLA');
