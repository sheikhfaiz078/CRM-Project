<?php
declare(strict_types=1);

final class PipelineController extends Controller
{
    protected array $perm = ['pipeline.view'];
    protected array $postOnly = ['move'];
    private const PER_COLUMN = 40;

    public function index(): void
    {
        [$s, $p] = Scope::leads('l');
        $w = 'l.deleted_at IS NULL' . $s;
        if ($u = input('assigned_to')) {
            if ($u === 'me') {
                $w .= ' AND l.assigned_to = ?';
                $p[] = Auth::id();
            } elseif (ctype_digit((string)$u)) {
                $w .= ' AND l.assigned_to = ?';
                $p[] = (int)$u;
            }
        }
        if ($src = input_int('source_id')) {
            $w .= ' AND l.source_id = ?';
            $p[] = $src;
        }
        if ($pr = input_in('priority', array_keys(lists('priority')))) {
            $w .= ' AND l.priority = ?';
            $p[] = $pr;
        }
        if ($q = input_str('q', 80)) {
            $like = '%' . str_replace(['%', '_'], ['\%', '\_'], $q) . '%';
            $w .= ' AND (l.full_name LIKE ? OR l.company_name LIKE ? OR l.mobile LIKE ? OR l.lead_code LIKE ?)';
            array_push($p, $like, $like, $like, $like);
        }
        if (!input('show_closed')) {
            $w .= " AND (l.status_id NOT IN (SELECT id FROM lead_statuses WHERE is_won = 1 OR is_lost = 1) OR l.updated_at >= DATE_SUB(NOW(), INTERVAL 30 DAY) OR l.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY))";
        }
        $statuses = DB::all('SELECT * FROM lead_statuses WHERE is_active = 1 ORDER BY sort_order');
        $totals = [];
        foreach (DB::all("SELECT l.status_id, COUNT(*) n, COALESCE(SUM(l.estimated_budget),0) v FROM leads l WHERE $w GROUP BY l.status_id", $p) as $r) {
            $totals[(int)$r['status_id']] = $r;
        }
        $cards = [];
        foreach ($statuses as $st) {
            $cards[(int)$st['id']] = DB::all("SELECT l.id, l.lead_code, l.full_name, l.company_name, l.city, l.mobile, l.estimated_budget, l.priority, l.next_followup_at, u.name assignee
                FROM leads l LEFT JOIN users u ON u.id = l.assigned_to WHERE $w AND l.status_id = ? ORDER BY FIELD(l.priority,'hot','high','medium','low'), l.next_followup_at IS NULL, l.next_followup_at, l.id DESC LIMIT " . self::PER_COLUMN,
                array_merge($p, [$st['id']]));
        }
        $this->render('pipeline/index', [
            'statuses' => $statuses, 'cards' => $cards, 'totals' => $totals, 'perColumn' => self::PER_COLUMN,
            'users' => sales_users(), 'sources' => DB::pairs('SELECT id, name FROM lead_sources ORDER BY sort_order'),
            'canMove' => Auth::can('pipeline.move'),
        ], ['title' => 'Sales Pipeline', 'active' => 'pipeline', 'sortable' => true, 'scripts' => ['pipeline.js']]);
    }

    /** Drag-and-drop stage change. Lost / Won need extra input and are answered with a modal hint. */
    public function move(): void
    {
        Auth::require('pipeline.move');
        $lead = Scope::lead($this->id());
        $status = DB::row('SELECT * FROM lead_statuses WHERE id = ? AND is_active = 1', [input_int('status_id')]);
        if (!$status) {
            json_fail('Unknown stage.');
        }
        if ((int)$status['is_lost'] || ((int)$status['is_won'] && !$lead['customer_id'])) {
            json_response(['ok' => false, 'needs_input' => true, 'modal' => url('leads/status-form', ['id' => $lead['id'], 'status_id' => $status['id']]), 'message' => (int)$status['is_lost'] ? 'Select a lost reason.' : 'Convert to a customer to mark Won.']);
        }
        $this->attempt(fn() => LeadService::changeStatus((int)$lead['id'], (int)$status['id'], ['note' => 'Moved on pipeline board']));
        json_ok($lead['full_name'] . ' moved to ' . $status['name'] . '.');
    }
}
