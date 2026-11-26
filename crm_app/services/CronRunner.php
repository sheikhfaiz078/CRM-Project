<?php
declare(strict_types=1);

/**
 * Scheduled jobs (run every 5 minutes; every 15 also works, reminders are then up to 15 minutes late).
 *  - Follow-up reminders and overdue alerts. Missed follow-ups are NEVER
 *    completed automatically; they stay pending until a user records the outcome.
 *  - Expire quotations past their validity.
 *  - Flag overdue invoices and alert the accounts team.
 *  - Remind about tasks due today.
 */
final class CronRunner
{
    public static function run(): array
    {
        $lockFile = STORAGE_PATH . '/cron.lock';
        $fh = fopen($lockFile, 'c');
        if (!$fh || !flock($fh, LOCK_EX | LOCK_NB)) {
            return ['skipped' => 'Another run is in progress.'];
        }
        Auth::actAsSystem();
        Migrator::run();
        $out = ['reminders' => 0, 'overdue' => 0, 'expired_quotes' => 0, 'overdue_invoices' => 0, 'tasks' => 0, 'wa_steps' => 0, 'wa_digest' => 0];

        // 1. Upcoming follow-up reminders
        foreach (DB::all("SELECT f.*, l.full_name lead_name, c.name customer_name FROM followups f LEFT JOIN leads l ON l.id = f.lead_id LEFT JOIN customers c ON c.id = f.customer_id
                WHERE f.status = 'pending' AND f.reminder_sent_at IS NULL AND f.assigned_to IS NOT NULL
                  AND f.scheduled_at >= NOW() AND DATE_SUB(f.scheduled_at, INTERVAL f.remind_before_min MINUTE) <= DATE_ADD(NOW(), INTERVAL 15 MINUTE) LIMIT 500") as $f) {
            $who = $f['lead_name'] ?: $f['customer_name'];
            Notifier::send((int)$f['assigned_to'], 'followup_due', 'Follow-up due: ' . $who, (lists('followup_type')[$f['followup_type']] ?? '') . ' at ' . date('h:i A', strtotime($f['scheduled_at'])) . ($f['purpose'] ? ' – ' . $f['purpose'] : ''),
                $f['lead_id'] ? Notifier::link('leads/view', ['id' => $f['lead_id']]) : Notifier::link('customers/view', ['id' => $f['customer_id']]), 'fu-due:' . $f['id']);
            DB::run('UPDATE followups SET reminder_sent_at = NOW() WHERE id = ?', [$f['id']]);
            $out['reminders']++;
        }

        // 2. Overdue follow-ups: alert the owner and their manager once. Status is left untouched.
        foreach (DB::all("SELECT f.*, l.full_name lead_name, c.name customer_name, u.reports_to FROM followups f LEFT JOIN leads l ON l.id = f.lead_id LEFT JOIN customers c ON c.id = f.customer_id LEFT JOIN users u ON u.id = f.assigned_to
                WHERE f.status = 'pending' AND f.overdue_notified_at IS NULL AND f.scheduled_at < DATE_SUB(NOW(), INTERVAL 15 MINUTE) LIMIT 500") as $f) {
            $who = $f['lead_name'] ?: $f['customer_name'];
            $to = array_filter([(int)$f['assigned_to'], (int)$f['reports_to']]);
            Notifier::send($to, 'followup_overdue', 'Overdue follow-up: ' . $who, 'Was due ' . fdatetime($f['scheduled_at']) . '. Record the outcome or reschedule it.',
                $f['lead_id'] ? Notifier::link('leads/view', ['id' => $f['lead_id']]) : Notifier::link('followups', ['tab' => 'overdue']), 'fu-overdue:' . $f['id']);
            DB::run('UPDATE followups SET overdue_notified_at = NOW() WHERE id = ?', [$f['id']]);
            $out['overdue']++;
        }

        // 3. Expire quotations past validity
        foreach (DB::all("SELECT id, quote_number, lead_id, customer_id, assigned_to FROM quotations WHERE deleted_at IS NULL AND status IN ('sent','viewed','negotiation') AND valid_until < CURDATE() LIMIT 500") as $q) {
            DB::update('quotations', ['status' => 'expired'], 'id = ?', [$q['id']]);
            log_activity($q['lead_id'] ? (int)$q['lead_id'] : null, $q['customer_id'] ? (int)$q['customer_id'] : null, 'quotation', 'Quotation ' . $q['quote_number'] . ' expired (validity ended).', ['automatic' => true], null, null, null);
            $out['expired_quotes']++;
        }

        // 4. Overdue invoices
        $accounts = Notifier::usersWith('payments.record');
        foreach (DB::all("SELECT i.*, o.assigned_to FROM invoices i JOIN orders o ON o.id = i.order_id WHERE i.status IN ('pending','partially_paid') AND i.due_date < CURDATE() AND i.balance_due > 0 LIMIT 500") as $inv) {
            DB::update('invoices', ['status' => 'overdue'], 'id = ?', [$inv['id']]);
            Notifier::send(array_unique(array_merge($accounts, array_filter([(int)$inv['assigned_to']]))), 'payment_overdue', 'Payment overdue: ' . $inv['invoice_number'],
                $inv['bill_name'] . ' · ' . inr($inv['balance_due']) . ' due since ' . fdate($inv['due_date']), Notifier::link('payments/invoice', ['id' => $inv['id']]), 'inv-overdue:' . $inv['id']);
            WaAutomation::fire('invoice_overdue', ['invoice_id' => (int)$inv['id']]);
            $out['overdue_invoices']++;
        }

        // 5. Tasks due today (one reminder per task per day)
        foreach (DB::all("SELECT id, title, assigned_to, due_at FROM tasks WHERE status IN ('open','in_progress') AND assigned_to IS NOT NULL AND due_at BETWEEN NOW() AND DATE_ADD(NOW(), INTERVAL 2 HOUR) LIMIT 500") as $t) {
            Notifier::send((int)$t['assigned_to'], 'task_assigned', 'Task due soon: ' . $t['title'], 'Due ' . fdatetime($t['due_at']), Notifier::link('tasks'), 'task-due:' . $t['id'] . ':' . date('Ymd'));
            $out['tasks']++;
        }

        // 6. WhatsApp: due automation steps (sequences, reminders) and the morning team digest
        try {
            $out['wa_templates'] = WaAutomation::templateCheck();
            $out['wa_steps'] = WaAutomation::processDue(200);
            $out['wa_digest'] = WaAutomation::dailyDigest();
        } catch (Throwable $e) {
            app_log('error', 'WhatsApp cron: ' . $e->getMessage());
        }

        setting_set('cron_last_run', now());
        flock($fh, LOCK_UN);
        fclose($fh);
        return $out;
    }
}
