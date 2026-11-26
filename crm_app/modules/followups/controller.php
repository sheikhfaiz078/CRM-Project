<?php
declare(strict_types=1);

final class FollowupsController extends Controller
{
    protected array $perm = ['followups.view'];
    protected array $postOnly = ['save', 'complete_save', 'reschedule', 'cancel'];

    public function index(): void
    {
        $tab = input_in('tab', ['today', 'upcoming', 'overdue', 'completed', 'all'], 'today');
        [$s, $p] = Scope::followups('f');
        $w = '1=1' . $s;
        switch ($tab) {
            case 'today': $w .= " AND f.status = 'pending' AND f.scheduled_at >= CURDATE() AND f.scheduled_at < DATE_ADD(CURDATE(), INTERVAL 1 DAY)"; $order = 'f.scheduled_at ASC'; break;
            case 'upcoming': $w .= " AND f.status = 'pending' AND f.scheduled_at >= DATE_ADD(CURDATE(), INTERVAL 1 DAY)"; $order = 'f.scheduled_at ASC'; break;
            case 'overdue': $w .= " AND f.status = 'pending' AND f.scheduled_at < NOW()"; $order = 'f.scheduled_at ASC'; break;
            case 'completed': $w .= " AND f.status IN ('completed','rescheduled','cancelled')"; $order = 'f.completed_at DESC'; break;
            default: $order = 'f.scheduled_at DESC';
        }
        if (($u = input_int('assigned_to')) && Auth::can('followups.view_all')) {
            $w .= ' AND f.assigned_to = ?';
            $p[] = $u;
        }
        if ($t = input_in('type', array_keys(lists('followup_type')))) {
            $w .= ' AND f.followup_type = ?';
            $p[] = $t;
        }
        $from = 'FROM followups f LEFT JOIN leads l ON l.id = f.lead_id LEFT JOIN customers c ON c.id = f.customer_id LEFT JOIN users u ON u.id = f.assigned_to';
        $page = paginate("SELECT COUNT(*) $from WHERE $w", "SELECT f.*, l.full_name lead_name, l.lead_code, l.mobile lead_mobile, c.name customer_name, c.mobile customer_mobile, u.name assignee $from WHERE $w ORDER BY $order", $p, 50);
        $counts = DB::row("SELECT
              SUM(f.status = 'pending' AND f.scheduled_at >= CURDATE() AND f.scheduled_at < DATE_ADD(CURDATE(), INTERVAL 1 DAY)) today,
              SUM(f.status = 'pending' AND f.scheduled_at >= DATE_ADD(CURDATE(), INTERVAL 1 DAY)) upcoming,
              SUM(f.status = 'pending' AND f.scheduled_at < NOW()) overdue
            FROM followups f WHERE 1=1" . $s, Scope::followups('f')[1]);
        $this->render('followups/index', ['tab' => $tab, 'page' => $page, 'counts' => array_map('intval', $counts), 'users' => users_list()], ['title' => 'Follow-ups', 'active' => 'followups']);
    }

    /** Modal form to schedule a follow-up for a lead or customer. */
    public function form(): void
    {
        Auth::require('followups.manage');
        $leadId = input_int('lead_id');
        $customerId = input_int('customer_id');
        $target = null;
        if ($leadId) {
            $l = Scope::lead($leadId);
            $target = ['label' => $l['full_name'] . ' · ' . $l['lead_code'], 'assigned_to' => $l['assigned_to']];
        } elseif ($customerId) {
            $c = Scope::customer($customerId);
            $target = ['label' => $c['name'] . ' · ' . $c['customer_code'], 'assigned_to' => $c['account_manager_id']];
        }
        $this->modal('followups/_form', ['leadId' => $leadId, 'customerId' => $customerId, 'target' => $target, 'users' => users_list()]);
    }

    public function save(): void
    {
        Auth::require('followups.manage');
        $leadId = input_int('lead_id');
        $customerId = input_int('customer_id');
        if ($leadId) {
            Scope::lead($leadId);
        } elseif ($customerId) {
            Scope::customer($customerId);
        } else {
            json_fail('Choose the lead or customer to follow up with.', ['lead_id' => 'Required']);
        }
        $at = input_datetime('scheduled_at');
        if (!$at) {
            json_fail('Choose a date and time.', ['scheduled_at' => 'Choose a date and time.']);
        }
        $assignee = Auth::can('followups.view_all') ? (input_int('assigned_to') ?: Auth::id()) : (input_int('assigned_to') ?: Auth::id());
        $this->attempt(fn() => FollowupService::schedule([
            'lead_id' => $leadId, 'customer_id' => $customerId, 'followup_type' => input('followup_type'), 'scheduled_at' => $at,
            'purpose' => input_str('purpose', 255), 'assigned_to' => $assignee, 'remind_before_min' => input_int('remind_before_min') ?? 15,
        ]));
        json_ok('Follow-up scheduled for ' . fdatetime($at) . '.', ['reload' => true]);
    }

    private function find(int $id): array
    {
        [$s, $p] = Scope::followups('f');
        $f = DB::row('SELECT f.*, l.full_name lead_name, c.name customer_name FROM followups f LEFT JOIN leads l ON l.id = f.lead_id LEFT JOIN customers c ON c.id = f.customer_id WHERE f.id = ?' . $s, array_merge([$id], $p));
        if (!$f) {
            abort(404, 'Follow-up not found.');
        }
        return $f;
    }

    public function complete(): void
    {
        Auth::require('followups.manage');
        $f = $this->find($this->id());
        if ($f['status'] !== 'pending') {
            json_fail('This follow-up is already ' . $f['status'] . '.');
        }
        $this->modal('followups/_complete', ['f' => $f]);
    }

    public function complete_save(): void
    {
        Auth::require('followups.manage');
        $f = $this->find($this->id());
        $outcome = input_str('outcome', 60);
        if (!$outcome) {
            json_fail('Select the outcome.', ['outcome' => 'Select the outcome.']);
        }
        $next = input('schedule_next') ? ['scheduled_at' => input_datetime('next_at'), 'followup_type' => input('next_type'), 'purpose' => input_str('next_purpose', 255)] : null;
        if ($next && !$next['scheduled_at']) {
            json_fail('Choose when the next follow-up should happen.', ['next_at' => 'Required']);
        }
        $this->attempt(fn() => FollowupService::complete((int)$f['id'], $outcome, input_str('notes', 2000), $next));
        if ($f['lead_id'] && ($statusId = input_int('lead_status_id'))) {
            $this->attempt(fn() => LeadService::changeStatus((int)$f['lead_id'], $statusId, ['lost_reason_id' => input_int('lost_reason_id'), 'note' => 'After follow-up: ' . $outcome]));
        }
        json_ok('Follow-up completed' . ($next ? ' and the next one scheduled' : '') . '.', ['reload' => true]);
    }

    public function reschedule_form(): void
    {
        Auth::require('followups.manage');
        $f = $this->find($this->id());
        $this->modal('followups/_reschedule', ['f' => $f]);
    }

    public function reschedule(): void
    {
        Auth::require('followups.manage');
        $f = $this->find($this->id());
        $at = input_datetime('scheduled_at');
        if (!$at) {
            json_fail('Choose the new date and time.', ['scheduled_at' => 'Required']);
        }
        $this->attempt(fn() => FollowupService::reschedule((int)$f['id'], $at, input_str('reason', 255)));
        json_ok('Rescheduled to ' . fdatetime($at) . '.', ['reload' => true]);
    }

    public function cancel(): void
    {
        Auth::require('followups.manage');
        $f = $this->find($this->id());
        $this->attempt(fn() => FollowupService::cancel((int)$f['id'], (string)input_str('reason', 255)));
        json_ok('Follow-up cancelled.', ['reload' => true]);
    }
}
