<?php
declare(strict_types=1);

/**
 * First-call SLA (Avon Fitness edition). Each time a lead is assigned, its owner has
 * first_call_sla_hours (default 24) to record a genuine call attempt. Any recorded attempt counts
 * (not answered, busy, switched off...), so the clock stops; attempts and real conversations are
 * reported separately. The CRM records what the executive logs: it cannot verify a phone call
 * by itself.
 *
 * When the deadline passes without an attempt the lead is marked First Call Overdue and the owner's
 * team leader and manager (the people above them in the reporting line) are alerted in the CRM and on
 * WhatsApp; admins too when global alerts are on. Every alert is recorded in lead_escalations.
 * A failed WhatsApp message never stops the escalation. Reassignment closes the open SLA and,
 * with the default policy, starts a new one for the new owner.
 */
final class FirstCallSla
{
    public const OUTCOMES = [
        'connected' => 'Spoke to the customer',
        'not_answered' => 'Not answered',
        'busy' => 'Busy',
        'switched_off' => 'Switched off',
        'not_reachable' => 'Not reachable',
        'wrong_number' => 'Wrong number',
        'call_back_later' => 'Asked to call back later',
    ];

    public static function hours(): int
    {
        return max(1, (int)setting('first_call_sla_hours', '24'));
    }

    /** Starts the clock for a new owner. Closed leads (won/lost) and unassigned leads get no SLA. */
    public static function start(int $leadId, ?int $userId, ?string $assignedAt = null): void
    {
        $open = DB::all("SELECT id FROM lead_first_call_sla WHERE lead_id = ? AND status IN ('open','overdue')", [$leadId]);
        $policy = (string)setting('sla_on_reassign', 'restart');
        if ($open) {
            DB::run("UPDATE lead_first_call_sla SET status = 'closed', closed_reason = 'reassigned' WHERE lead_id = ? AND status IN ('open','overdue')", [$leadId]);
        }
        if (!$userId || ($open === [] && self::hadAttempt($leadId) && $policy !== 'restart')) {
            return;
        }
        $slug = DB::val('SELECT s.slug FROM leads l JOIN lead_statuses s ON s.id = l.status_id WHERE l.id = ?', [$leadId]);
        if (in_array($slug, ['won', 'lost'], true)) {
            return;
        }
        if ($policy === 'keep' && self::hadAttempt($leadId)) {
            return;
        }
        $at = $assignedAt ?? now();
        DB::insert('lead_first_call_sla', [
            'lead_id' => $leadId, 'assigned_to' => $userId, 'assigned_at' => $at,
            'due_at' => date('Y-m-d H:i:s', strtotime($at) + self::hours() * 3600), 'status' => 'open',
        ]);
    }

    private static function hadAttempt(int $leadId): bool
    {
        return (bool)DB::val('SELECT 1 FROM lead_call_logs WHERE lead_id = ? LIMIT 1', [$leadId]);
    }

    /** Records a call attempt with its outcome and stops the SLA clock. */
    public static function logCall(int $leadId, string $outcome, ?string $notes = null, ?string $calledAt = null): int
    {
        if (!isset(self::OUTCOMES[$outcome])) {
            throw new DomainException('Choose the call outcome.');
        }
        return DB::tx(function () use ($leadId, $outcome, $notes, $calledAt) {
            $lead = DB::row('SELECT id, customer_id FROM leads WHERE id = ? FOR UPDATE', [$leadId]) ?? throw new DomainException('Lead not found.');
            $at = $calledAt ?: now();
            if (strtotime($at) > time() + 300) {
                throw new DomainException('The call time cannot be in the future.');
            }
            $connected = $outcome === 'connected' ? 1 : 0;
            $id = DB::insert('lead_call_logs', ['lead_id' => $leadId, 'user_id' => Auth::id(), 'outcome' => $outcome, 'connected' => $connected, 'notes' => $notes, 'called_at' => $at]);
            DB::run('UPDATE leads SET last_contacted_at = ? WHERE id = ?', [$at, $leadId]);
            log_activity($leadId, $lead['customer_id'] ? (int)$lead['customer_id'] : null, 'call', 'Call: ' . self::OUTCOMES[$outcome] . ($notes ? '. ' . $notes : '') . '.', ['outcome' => $outcome, 'call_log_id' => $id]);
            DB::run("UPDATE lead_first_call_sla SET status = IF(status = 'open', 'met', status), first_attempt_at = COALESCE(first_attempt_at, ?), call_log_id = COALESCE(call_log_id, ?)
                     WHERE lead_id = ? AND status IN ('open','overdue')", [$at, $id, $leadId]);
            DB::run("UPDATE lead_first_call_sla SET status = 'met', closed_reason = 'called late' WHERE lead_id = ? AND status = 'overdue'", [$leadId]);
            LeadService::advanceTo($leadId, $connected ? 'contacted' : 'contact_attempted', 'Call recorded');
            return $id;
        });
    }

    /** Cron: marks overdue SLAs and escalates. Returns the number of leads escalated. */
    public static function monitor(int $limit = 200): int
    {
        $rows = DB::all("SELECT s.*, l.lead_code, l.full_name, l.mobile, l.requirement, l.product_interest_id, u.name owner_name, u.reports_to
            FROM lead_first_call_sla s JOIN leads l ON l.id = s.lead_id LEFT JOIN users u ON u.id = s.assigned_to
            WHERE s.status = 'open' AND s.due_at <= NOW() AND l.deleted_at IS NULL ORDER BY s.due_at LIMIT " . (int)$limit);
        $count = 0;
        foreach ($rows as $s) {
            $changed = DB::run("UPDATE lead_first_call_sla SET status = 'overdue', overdue_at = NOW() WHERE id = ? AND status = 'open'", [$s['id']])->rowCount();
            if (!$changed) {
                continue;
            }
            self::escalate($s);
            $count++;
        }
        return $count;
    }

    /**
     * Who is alerted: everyone above the owner in the reporting line who leads people (team leaders
     * and managers, at any depth). Admins only when "global alerts" is switched on, or when the owner
     * has nobody above them. Unrelated managers are never included.
     * @return array<int,string> user id => level
     */
    public static function recipients(?int $ownerId): array
    {
        $out = [];
        $seen = [];
        $cur = $ownerId;
        for ($depth = 0; $cur && $depth < 8; $depth++) {
            $cur = (int)DB::val('SELECT reports_to FROM users WHERE id = ?', [$cur]) ?: null;
            if (!$cur || isset($seen[$cur])) {
                break;
            }
            $seen[$cur] = true;
            $r = DB::row('SELECT u.is_active, r.slug FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?', [$cur]);
            if (!$r || !(int)$r['is_active'] || in_array($r['slug'], ['super_admin', 'admin'], true)) {
                continue;
            }
            $out[$cur] = $r['slug'] === 'sales_manager' ? 'manager' : 'team_leader';
        }
        if (setting('sla_alert_admins', '0') === '1' || !$out) {
            foreach (DB::col("SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE u.is_active = 1 AND r.slug IN ('super_admin','admin')") as $a) {
                $out[(int)$a] ??= 'admin';
            }
        }
        unset($out[(int)$ownerId]);
        return $out;
    }

    /** "45 minutes", "3 hours", "2 days 4 hours" */
    public static function duration(int $seconds): string
    {
        $m = max(0, intdiv($seconds, 60));
        if ($m < 60) {
            return $m . ' minute' . ($m === 1 ? '' : 's');
        }
        $h = intdiv($m, 60);
        if ($h < 48) {
            return $h . ' hour' . ($h === 1 ? '' : 's');
        }
        $d = intdiv($h, 24);
        $h %= 24;
        return $d . ' days' . ($h ? ' ' . $h . ' hour' . ($h === 1 ? '' : 's') : '');
    }

    private static function escalate(array $s): void
    {
        $leadId = (int)$s['lead_id'];
        $recipients = self::recipients($s['assigned_to'] ? (int)$s['assigned_to'] : null);
        $tlId = array_search('team_leader', $recipients, true) ?: ($s['reports_to'] ? (int)$s['reports_to'] : null);
        $tlName = $tlId ? (string)DB::val('SELECT name FROM users WHERE id = ?', [$tlId]) : 'Not set';
        $product = $s['product_interest_id'] ? (string)DB::val('SELECT name FROM products WHERE id = ?', [$s['product_interest_id']]) : '';
        $product = $product ?: (str_limit((string)($s['requirement'] ?? ''), 60) ?: 'Not specified');
        $overdue = self::duration(time() - strtotime((string)$s['due_at'])) . ' overdue (assigned ' . self::duration(time() - strtotime((string)$s['assigned_at'])) . ' ago)';
        $link = Notifier::link('leads/view', ['id' => $leadId]);
        log_activity($leadId, null, 'sla', 'First call overdue: no call attempt recorded within ' . self::hours() . ' hours of assignment to ' . ($s['owner_name'] ?? 'nobody') . '. Escalated.', ['sla_id' => (int)$s['id']], null, null, null);
        foreach ($recipients as $uid => $level) {
            Notifier::send($uid, 'lead_overdue', 'First call overdue: ' . $s['full_name'], $s['lead_code'] . ' · assigned to ' . ($s['owner_name'] ?? 'nobody') . ' · ' . $overdue, $link, 'sla:' . $s['id'] . ':' . $uid);
            DB::run('INSERT IGNORE INTO lead_escalations (lead_id, sla_id, level, user_id, channel) VALUES (?, ?, ?, ?, ?)', [$leadId, $s['id'], $level, $uid, 'in_app']);
            $u = DB::row('SELECT name, phone, wa_alerts FROM users WHERE id = ? AND is_active = 1', [$uid]);
            if ($u && $u['wa_alerts'] && trim((string)$u['phone']) !== '') {
                $queued = NotificationQueue::push('sla:' . $s['id'] . ':' . $uid, 'avon_first_call_overdue', (string)$u['phone'], [
                    (string)(strtok((string)$u['name'], ' ') ?: $u['name']), (string)$s['lead_code'], (string)$s['full_name'], (string)$s['mobile'], $product,
                    (string)($s['owner_name'] ?? 'Unassigned'), $tlName, fdatetime((string)$s['assigned_at']), $overdue,
                ], $leadId, $uid);
                if ($queued) {
                    DB::run('INSERT IGNORE INTO lead_escalations (lead_id, sla_id, level, user_id, channel) VALUES (?, ?, ?, ?, ?)', [$leadId, $s['id'], $level, $uid, 'whatsapp']);
                }
            }
        }
    }
}
