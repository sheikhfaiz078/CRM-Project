<?php
declare(strict_types=1);

/**
 * Follow-up rules
 *  - Every follow-up belongs to a lead or a customer.
 *  - Missed follow-ups are never closed automatically: they stay "pending"
 *    (shown as overdue) until a user records the outcome, reschedules or
 *    cancels them with a reason.
 */
final class FollowupService
{
    public static function schedule(array $d): int
    {
        $leadId = !empty($d['lead_id']) ? (int)$d['lead_id'] : null;
        $customerId = !empty($d['customer_id']) ? (int)$d['customer_id'] : null;
        if (!$leadId && !$customerId) {
            throw new DomainException('A follow-up must be linked to a lead or a customer.');
        }
        if ($leadId && !$customerId) {
            $customerId = DB::val('SELECT customer_id FROM leads WHERE id = ?', [$leadId]) ?: null;
        }
        $type = in_array($d['followup_type'] ?? 'call', array_keys(lists('followup_type')), true) ? $d['followup_type'] : 'call';
        if (empty($d['scheduled_at']) || strtotime((string)$d['scheduled_at']) === false) {
            throw new DomainException('Choose a date and time for the follow-up.');
        }
        $assignee = !empty($d['assigned_to']) ? (int)$d['assigned_to'] : Auth::id();
        $id = DB::insert('followups', [
            'lead_id' => $leadId,
            'customer_id' => $customerId,
            'followup_type' => $type,
            'scheduled_at' => date('Y-m-d H:i:s', strtotime((string)$d['scheduled_at'])),
            'remind_before_min' => max(0, min(1440, (int)($d['remind_before_min'] ?? 15))),
            'purpose' => isset($d['purpose']) ? mb_substr((string)$d['purpose'], 0, 255) : null,
            'assigned_to' => $assignee,
            'status' => 'pending',
            'created_by' => Auth::id(),
        ]);
        $label = lists('followup_type')[$type];
        log_activity($leadId, $customerId, 'followup', $label . ' scheduled for ' . fdatetime($d['scheduled_at']) . (!empty($d['purpose']) ? ' – ' . $d['purpose'] : '') . '.');
        LeadService::refreshNextFollowup($leadId);
        if ($assignee && $assignee !== Auth::id()) {
            $who = $leadId ? DB::val('SELECT full_name FROM leads WHERE id = ?', [$leadId]) : DB::val('SELECT name FROM customers WHERE id = ?', [$customerId]);
            Notifier::send($assignee, 'followup_due', 'Follow-up scheduled for you: ' . $who, $label . ' on ' . fdatetime($d['scheduled_at']), Notifier::link('followups'));
        }
        WaAutomation::fire('followup_scheduled', ['followup_id' => $id]);
        WaAutomation::fire('followup_upcoming', ['followup_id' => $id]);
        return $id;
    }

    public static function complete(int $id, string $outcome, ?string $notes, ?array $next = null): void
    {
        DB::tx(function () use ($id, $outcome, $notes, $next) {
            $f = DB::row('SELECT * FROM followups WHERE id = ? FOR UPDATE', [$id]);
            if (!$f || $f['status'] !== 'pending') {
                throw new DomainException('This follow-up is no longer pending.');
            }
            if (trim($outcome) === '') {
                throw new DomainException('Record the outcome of the follow-up.');
            }
            DB::update('followups', [
                'status' => 'completed', 'outcome' => mb_substr($outcome, 0, 60), 'completion_notes' => $notes,
                'completed_at' => now(), 'completed_by' => Auth::id(),
            ], 'id = ?', [$id]);
            $late = strtotime($f['scheduled_at']) < time() - 3600 ? ' (completed ' . human_span(time() - strtotime($f['scheduled_at'])) . ' after the scheduled time)' : '';
            log_activity($f['lead_id'] ? (int)$f['lead_id'] : null, $f['customer_id'] ? (int)$f['customer_id'] : null, $f['followup_type'] === 'call' ? 'call' : 'followup',
                lists('followup_type')[$f['followup_type']] . ' completed – ' . $outcome . ($notes ? ': ' . $notes : '') . $late . '.');
            if ($f['lead_id']) {
                DB::run('UPDATE leads SET last_contacted_at = NOW() WHERE id = ?', [$f['lead_id']]);
            }
            if ($next && !empty($next['scheduled_at'])) {
                self::schedule([
                    'lead_id' => $f['lead_id'], 'customer_id' => $f['customer_id'], 'followup_type' => $next['followup_type'] ?? $f['followup_type'],
                    'scheduled_at' => $next['scheduled_at'], 'purpose' => $next['purpose'] ?? null, 'assigned_to' => $f['assigned_to'],
                ]);
            }
            LeadService::refreshNextFollowup($f['lead_id'] ? (int)$f['lead_id'] : null);
        });
    }

    public static function reschedule(int $id, string $newAt, ?string $reason): int
    {
        $newId = DB::tx(function () use ($id, $newAt, $reason) {
            $f = DB::row('SELECT * FROM followups WHERE id = ? FOR UPDATE', [$id]);
            if (!$f || $f['status'] !== 'pending') {
                throw new DomainException('Only pending follow-ups can be rescheduled.');
            }
            if (strtotime($newAt) === false) {
                throw new DomainException('Choose a valid new date and time.');
            }
            $newId = DB::insert('followups', [
                'lead_id' => $f['lead_id'], 'customer_id' => $f['customer_id'], 'followup_type' => $f['followup_type'],
                'scheduled_at' => date('Y-m-d H:i:s', strtotime($newAt)), 'remind_before_min' => $f['remind_before_min'], 'purpose' => $f['purpose'],
                'assigned_to' => $f['assigned_to'], 'status' => 'pending', 'created_by' => Auth::id(),
            ]);
            DB::update('followups', ['status' => 'rescheduled', 'rescheduled_to_id' => $newId, 'completion_notes' => $reason, 'completed_by' => Auth::id(), 'completed_at' => now()], 'id = ?', [$id]);
            log_activity($f['lead_id'] ? (int)$f['lead_id'] : null, $f['customer_id'] ? (int)$f['customer_id'] : null, 'followup',
                lists('followup_type')[$f['followup_type']] . ' rescheduled from ' . fdatetime($f['scheduled_at']) . ' to ' . fdatetime($newAt) . ($reason ? ' – ' . $reason : '') . '.');
            LeadService::refreshNextFollowup($f['lead_id'] ? (int)$f['lead_id'] : null);
            return $newId;
        });
        WaAutomation::fire('followup_scheduled', ['followup_id' => $newId]);
        WaAutomation::fire('followup_upcoming', ['followup_id' => $newId]);
        return $newId;
    }

    public static function cancel(int $id, string $reason): void
    {
        $f = DB::row('SELECT * FROM followups WHERE id = ?', [$id]);
        if (!$f || $f['status'] !== 'pending') {
            throw new DomainException('Only pending follow-ups can be cancelled.');
        }
        if (trim($reason) === '') {
            throw new DomainException('Give a reason for cancelling.');
        }
        DB::update('followups', ['status' => 'cancelled', 'completion_notes' => $reason, 'completed_by' => Auth::id(), 'completed_at' => now()], 'id = ?', [$id]);
        log_activity($f['lead_id'] ? (int)$f['lead_id'] : null, $f['customer_id'] ? (int)$f['customer_id'] : null, 'followup', lists('followup_type')[$f['followup_type']] . ' on ' . fdatetime($f['scheduled_at']) . ' cancelled – ' . $reason . '.');
        LeadService::refreshNextFollowup($f['lead_id'] ? (int)$f['lead_id'] : null);
    }
}
