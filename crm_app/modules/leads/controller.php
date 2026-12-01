<?php
declare(strict_types=1);

final class LeadsController extends Controller
{
    protected array $perm = ['leads.view'];
    protected array $postOnly = ['save', 'status', 'assign', 'bulk', 'note', 'delete', 'convert', 'duplicate_action', 'restore'];

    private const IMPORT_FIELDS = [
        'full_name' => ['full name', 'name', 'lead name', 'customer name', 'contact name'],
        'company_name' => ['company', 'company name', 'organisation', 'organization'],
        'mobile' => ['mobile', 'mobile number', 'phone', 'phone number', 'contact', 'whatsapp'],
        'alt_mobile' => ['alternate mobile', 'alt mobile', 'alternate phone', 'phone 2'],
        'email' => ['email', 'email address', 'e-mail'],
        'city' => ['city'], 'state' => ['state'], 'country' => ['country'], 'address' => ['address', 'full address'], 'pincode' => ['pincode', 'pin code', 'zip', 'postal code'],
        'customer_type' => ['customer type', 'type'], 'customer_category' => ['customer category', 'category'], 'business_category' => ['business category'],
        'gym_type' => ['gym type'], 'business_name' => ['business name', 'gym name'], 'business_size' => ['business size', 'size'], 'gym_members' => ['gym members', 'members'],
        'current_setup' => ['current setup', 'current gym setup'], 'project_type' => ['new or existing', 'project type'], 'requirement' => ['requirement', 'project requirement', 'message', 'notes'],
        'estimated_budget' => ['budget', 'estimated budget'], 'purchase_timeline' => ['timeline', 'purchase timeline'],
        'source' => ['source', 'lead source'], 'marketing_channel' => ['channel', 'marketing channel'], 'campaign_name' => ['campaign', 'campaign name'],
        'adset_name' => ['ad set', 'adset', 'ad set name', 'adset name'], 'ad_name' => ['ad', 'ad name'], 'platform' => ['platform'], 'landing_page' => ['landing page', 'page url'],
        'utm_source' => ['utm source', 'utm_source'], 'utm_medium' => ['utm medium', 'utm_medium'], 'utm_campaign' => ['utm campaign', 'utm_campaign'],
        'priority' => ['priority'], 'assigned_email' => ['assigned to', 'assigned email', 'owner email', 'assigned to email'],
        'created_at' => ['created', 'created date', 'lead date', 'lead creation date', 'date'],
    ];

    // ------------------------------------------------------------------ list
    /** @return array{0:string,1:array} WHERE clause + params for the current filters */
    private function filters(): array
    {
        $w = ['l.deleted_at IS NULL'];
        $p = [];
        [$ss, $sp] = Scope::leads('l');
        if ($ss) {
            $w[] = substr($ss, 5);
            $p = array_merge($p, $sp);
        }
        if ($q = input_str('q', 100)) {
            $like = '%' . str_replace(['%', '_'], ['\%', '\_'], $q) . '%';
            $digits = normalize_mobile($q);
            $w[] = '(l.full_name LIKE ? OR l.company_name LIKE ? OR l.business_name LIKE ? OR l.email LIKE ? OR l.lead_code LIKE ? OR l.mobile LIKE ?' . (strlen($digits) >= 4 ? ' OR l.mobile_norm LIKE ?' : '') . ')';
            array_push($p, $like, $like, $like, $like, $like, $like);
            if (strlen($digits) >= 4) {
                $p[] = '%' . $digits . '%';
            }
        }
        $statuses = input('status');
        if (is_string($statuses) && $statuses !== '') {
            $statuses = explode(',', $statuses);
        }
        if (is_array($statuses) && $statuses) {
            $statuses = array_values(array_filter($statuses, fn($s) => is_string($s) && preg_match('/^[a-z_]+$/', $s)));
            if ($statuses) {
                $w[] = 's.slug IN (' . DB::in($statuses, $p) . ')';
            }
        }
        $groups = [
            'open' => ['new', 'contact_attempted', 'contacted', 'interested', 'requirement_collected', 'product_recommended', 'quotation_sent', 'negotiation', 'future_followup'],
            'contacted' => ['contact_attempted', 'contacted'],
            'qualified' => ['requirement_collected', 'product_recommended', 'quotation_sent', 'negotiation'],
            'converted' => ['order_confirmed', 'payment_pending', 'won'],
        ];
        if (($g = input_in('status_group', array_keys($groups))) !== null) {
            $w[] = 's.slug IN (' . DB::in($groups[$g], $p) . ')';
        }
        if ($v = input_int('source_id')) {
            $w[] = 'l.source_id = ?';
            $p[] = $v;
        }
        if ($v = input_int('campaign_id')) {
            $w[] = 'l.campaign_id = ?';
            $p[] = $v;
        }
        $assigned = input('assigned_to');
        if ($assigned === 'none') {
            $w[] = 'l.assigned_to IS NULL';
        } elseif ($assigned === 'me') {
            $w[] = 'l.assigned_to = ?';
            $p[] = Auth::id();
        } elseif (is_string($assigned) && ctype_digit($assigned)) {
            $w[] = 'l.assigned_to = ?';
            $p[] = (int)$assigned;
        }
        if ($v = input_str('city', 80)) {
            $w[] = 'l.city = ?';
            $p[] = $v;
        }
        if ($v = input_str('customer_category', 40)) {
            $w[] = 'l.customer_category = ?';
            $p[] = $v;
        }
        if ($v = input_in('priority', ['low', 'medium', 'high', 'hot'])) {
            $w[] = 'l.priority = ?';
            $p[] = $v;
        }
        if (($v = input_dec('budget_min')) !== null) {
            $w[] = 'l.estimated_budget >= ?';
            $p[] = $v;
        }
        if (($v = input_dec('budget_max')) !== null) {
            $w[] = 'l.estimated_budget <= ?';
            $p[] = $v;
        }
        if ($v = input_date('created_from')) {
            $w[] = 'l.created_at >= ?';
            $p[] = $v . ' 00:00:00';
        }
        if ($v = input_date('created_to')) {
            $w[] = 'l.created_at <= ?';
            $p[] = $v . ' 23:59:59';
        }
        if ($v = input_date('followup_from')) {
            $w[] = 'l.next_followup_at >= ?';
            $p[] = $v . ' 00:00:00';
        }
        if ($v = input_date('followup_to')) {
            $w[] = 'l.next_followup_at <= ?';
            $p[] = $v . ' 23:59:59';
        }
        switch (input('followup')) {
            case 'overdue': $w[] = 'l.next_followup_at < NOW()'; break;
            case 'today': $w[] = 'DATE(l.next_followup_at) = CURDATE()'; break;
            case 'upcoming': $w[] = 'l.next_followup_at > NOW()'; break;
            case 'none': $w[] = "l.next_followup_at IS NULL AND s.slug NOT IN ('won','lost')"; break;
        }
        if (input('duplicates') === '1') {
            $w[] = "l.duplicate_status = 'pending'";
        }
        switch (input('first_call')) {
            case 'overdue': $w[] = "EXISTS (SELECT 1 FROM lead_first_call_sla fs WHERE fs.lead_id = l.id AND fs.status = 'overdue')"; break;
            case 'pending': $w[] = "EXISTS (SELECT 1 FROM lead_first_call_sla fs WHERE fs.lead_id = l.id AND fs.status IN ('open','overdue'))"; break;
        }
        return [implode(' AND ', $w), $p];
    }

    private function sort(): string
    {
        $map = ['created' => 'l.created_at', 'name' => 'l.full_name', 'budget' => 'l.estimated_budget', 'followup' => 'l.next_followup_at', 'status' => 's.sort_order', 'updated' => 'l.updated_at'];
        $by = input_in('sort', array_keys($map), 'created');
        $dir = input('dir') === 'asc' ? 'ASC' : 'DESC';
        $col = $map[$by];
        return $by === 'followup' ? "$col IS NULL, $col $dir, l.id DESC" : "$col $dir, l.id DESC";
    }

    public function index(): void
    {
        [$where, $params] = $this->filters();
        $from = 'FROM leads l JOIN lead_statuses s ON s.id = l.status_id LEFT JOIN lead_sources src ON src.id = l.source_id LEFT JOIN users u ON u.id = l.assigned_to';
        $page = paginate(
            "SELECT COUNT(*) $from WHERE $where",
            "SELECT l.*, s.name status_name, s.slug status_slug, s.color status_color, src.name source_name, u.name assignee $from WHERE $where ORDER BY " . $this->sort(),
            $params
        );
        [$ss, $sp] = Scope::leads('l');
        $statusCounts = DB::all('SELECT s.slug, s.name, s.color, COUNT(l.id) n FROM lead_statuses s LEFT JOIN leads l ON l.status_id = s.id AND l.deleted_at IS NULL' . $ss . ' WHERE s.is_active = 1 GROUP BY s.id ORDER BY s.sort_order', $sp);
        $dupCount = Auth::can('leads.duplicates') ? (int)DB::val("SELECT COUNT(*) FROM leads WHERE duplicate_status = 'pending' AND deleted_at IS NULL") : 0;
        $this->render('leads/index', [
            'page' => $page,
            'statusCounts' => $statusCounts,
            'dupCount' => $dupCount,
            'sources' => DB::pairs('SELECT id, name FROM lead_sources ORDER BY sort_order, name'),
            'campaigns' => DB::pairs('SELECT id, name FROM campaigns ORDER BY created_at DESC'),
            'users' => sales_users(),
            'statuses' => DB::pairs('SELECT slug, name FROM lead_statuses WHERE is_active = 1 ORDER BY sort_order'),
            'statusIds' => DB::pairs('SELECT id, name FROM lead_statuses WHERE is_active = 1 ORDER BY sort_order'),
            'cities' => DB::col('SELECT DISTINCT city FROM leads WHERE city IS NOT NULL AND city <> "" AND deleted_at IS NULL ORDER BY city LIMIT 300'),
            'lostReasons' => DB::pairs('SELECT id, name FROM lost_reasons WHERE is_active = 1 ORDER BY sort_order'),
        ], ['title' => 'Leads', 'active' => 'leads']);
    }

    public function export(): void
    {
        Auth::require('leads.export');
        [$where, $params] = $this->filters();
        $rows = DB::run("SELECT l.lead_code, l.full_name, l.company_name, l.mobile, l.alt_mobile, l.email, l.city, l.state, l.country, l.address, l.pincode,
                l.customer_type, l.customer_category, l.business_category, l.gym_type, l.business_name, l.business_size, l.gym_members, l.current_setup, l.project_type,
                l.requirement, l.estimated_budget, l.purchase_timeline, src.name source, l.marketing_channel, l.campaign_name, l.adset_name, l.ad_name, l.platform,
                l.landing_page, l.utm_source, l.utm_medium, l.utm_campaign, s.name status, l.priority, u.name assigned_to, l.next_followup_at, lr.name lost_reason, l.created_at
            FROM leads l JOIN lead_statuses s ON s.id = l.status_id LEFT JOIN lead_sources src ON src.id = l.source_id LEFT JOIN users u ON u.id = l.assigned_to
            LEFT JOIN lost_reasons lr ON lr.id = l.lost_reason_id WHERE $where ORDER BY l.id DESC LIMIT 50000", $params);
        audit('export', 'leads', null, null, ['filters' => array_diff_key($_GET, ['r' => 1])]);
        $headers = ['Lead ID', 'Full Name', 'Company', 'Mobile', 'Alternate Mobile', 'Email', 'City', 'State', 'Country', 'Address', 'PIN Code', 'Customer Type', 'Customer Category',
            'Business Category', 'Gym Type', 'Business Name', 'Business Size', 'Gym Members', 'Current Setup', 'New or Existing', 'Requirement', 'Estimated Budget', 'Purchase Timeline',
            'Lead Source', 'Marketing Channel', 'Campaign', 'Ad Set', 'Ad', 'Platform', 'Landing Page', 'UTM Source', 'UTM Medium', 'UTM Campaign', 'Status', 'Priority', 'Assigned To',
            'Next Follow-up', 'Lost Reason', 'Created At'];
        $gen = (function () use ($rows) {
            while ($r = $rows->fetch()) {
                yield $r;
            }
        })();
        Spreadsheet::download('leads', $headers, $gen, input('format') === 'xlsx' ? 'xlsx' : 'csv');
    }

    // ------------------------------------------------------------- create/edit
    public function create(): void
    {
        Auth::require('leads.create');
        $lead = ['country' => 'India', 'customer_type' => 'B2B', 'priority' => 'medium', 'status_id' => LeadService::statusId('new')];
        // Prefill from links such as "Create lead" in the WhatsApp inbox.
        foreach (['full_name' => 150, 'mobile' => 20] as $k => $max) {
            if (($v = input_str($k, $max)) !== null && $v !== '') {
                $lead[$k] = $v;
            }
        }
        if (input('source') === 'whatsapp') {
            $lead['source_id'] = DB::val("SELECT id FROM lead_sources WHERE name = 'WhatsApp'") ?: null;
        }
        $this->form($lead);
    }

    public function edit(): void
    {
        Auth::require('leads.edit');
        $this->form(Scope::lead($this->id()));
    }

    private function form(array $lead): void
    {
        $this->render('leads/form', [
            'lead' => $lead,
            'sources' => DB::pairs('SELECT id, name FROM lead_sources WHERE is_active = 1 OR id = ? ORDER BY sort_order, name', [$lead['source_id'] ?? 0]),
            'campaigns' => DB::pairs("SELECT id, CONCAT(name, ' · ', platform) FROM campaigns ORDER BY created_at DESC"),
            'users' => sales_users(),
        ], ['title' => empty($lead['id']) ? 'New lead' : 'Edit ' . $lead['lead_code'], 'active' => 'leads']);
    }

    public function save(): void
    {
        $id = input_int('id');
        Auth::require($id ? 'leads.edit' : 'leads.create');
        [$data, $errors] = LeadService::clean($_POST);
        if ($errors) {
            json_fail('Please correct the highlighted fields.', $errors);
        }
        if ($id) {
            $old = Scope::lead($id);
            $dups = LeadService::duplicates($data['mobile'], $data['email'], $id);
            $mode = setting('duplicate_mode', 'warn');
            $changedContact = normalize_mobile($old['mobile']) !== $data['mobile_norm'] || (string)$old['email'] !== (string)$data['email'];
            if ($dups && $changedContact && $mode === 'block') {
                json_fail('Another lead or customer already uses this mobile number or e-mail (' . $dups[0]['code'] . ').', ['mobile' => 'Duplicate of ' . $dups[0]['code']]);
            }
            if ($dups && $changedContact && $mode === 'warn' && !input('confirm_duplicate')) {
                json_response(['ok' => false, 'duplicate' => true, 'matches' => $dups, 'message' => 'Another record already uses this mobile number or e-mail.'], 409);
            }
            $row = array_intersect_key($data, array_flip(array_merge(LeadService::FIELDS, ['mobile_norm'])));
            [$o, $n] = diff_values($old, $row);
            DB::update('leads', $row, 'id = ?', [$id]);
            if ($n) {
                $labels = array_map(fn($k) => str_replace('_', ' ', $k), array_keys($n));
                log_activity($id, $old['customer_id'] ? (int)$old['customer_id'] : null, 'updated', 'Updated ' . implode(', ', array_slice($labels, 0, 8)) . (count($labels) > 8 ? ' and more' : '') . '.', ['old' => $o, 'new' => $n]);
            }
            if (Auth::can('leads.assign') && array_key_exists('assigned_to', $_POST)) {
                $to = input_int('assigned_to');
                if ($to !== ($old['assigned_to'] ? (int)$old['assigned_to'] : null)) {
                    $this->assertAssignable($to);
                    $this->attempt(fn() => LeadService::assign($id, $to, 'manual'));
                }
            }
            flash('success', 'Lead updated.');
            json_ok('', ['redirect' => url('leads/view', ['id' => $id])]);
        }

        $assign = Auth::can('leads.assign') ? input_int('assigned_to') : null;
        $this->assertAssignable($assign);
        if (!$assign && !Auth::can('leads.assign') && setting('assignment_mode', 'manual') !== 'round_robin') {
            $assign = Auth::id();
        }
        if (!$data['source_id']) {
            $data['source_id'] = DB::val("SELECT id FROM lead_sources WHERE name = 'Manual Entry'") ?: null;
        }
        try {
            $res = LeadService::create($data, ['method' => 'manual', 'assigned_to' => $assign, 'confirm_duplicate' => (bool)input('confirm_duplicate'), 'note' => input_str('initial_note', 2000)]);
        } catch (DuplicateLeadException $e) {
            json_response(['ok' => false, 'duplicate' => true, 'matches' => $e->matches, 'message' => 'A lead or customer with this mobile number or e-mail already exists.'], 409);
        } catch (DomainException $e) {
            json_fail($e->getMessage(), ['mobile' => $e->getMessage()]);
        }
        if ($fu = input_datetime('followup_at')) {
            FollowupService::schedule(['lead_id' => $res['id'], 'followup_type' => 'call', 'scheduled_at' => $fu, 'purpose' => 'First contact', 'assigned_to' => DB::val('SELECT assigned_to FROM leads WHERE id = ?', [$res['id']]) ?: Auth::id()]);
        }
        $msg = 'Lead ' . $res['code'] . ' created' . ($res['duplicate'] ? ' and flagged for duplicate review' : '') . '.';
        if (input('quick')) {
            json_ok($msg, ['reload' => str_contains((string)($_SERVER['HTTP_REFERER'] ?? ''), '/leads'), 'id' => $res['id']]);
        }
        flash('success', $msg);
        json_ok('', ['redirect' => url('leads/view', ['id' => $res['id']])]);
    }

    public function check_duplicate(): void
    {
        $exclude = input_int('exclude');
        $matches = LeadService::duplicates(input_str('mobile', 20), input_str('email', 150), $exclude ?: null);
        foreach ($matches as &$m) {
            $m['url'] = $m['type'] === 'lead' ? url('leads/view', ['id' => $m['id']]) : url('customers/view', ['id' => $m['id']]);
        }
        json_response(['ok' => true, 'matches' => $matches]);
    }

    // ------------------------------------------------------------------ view
    public function view(): void
    {
        $lead = Scope::lead($this->id());
        $id = (int)$lead['id'];
        $lead = array_merge($lead, DB::row('SELECT s.name status_name, s.slug status_slug, s.color status_color, src.name source_name, u.name assignee, u.phone assignee_phone,
                cu.name creator, lr.name lost_reason, c.customer_code, cmp.name campaign_label
            FROM leads l JOIN lead_statuses s ON s.id = l.status_id LEFT JOIN lead_sources src ON src.id = l.source_id LEFT JOIN users u ON u.id = l.assigned_to
            LEFT JOIN users cu ON cu.id = l.created_by LEFT JOIN lost_reasons lr ON lr.id = l.lost_reason_id LEFT JOIN customers c ON c.id = l.customer_id
            LEFT JOIN campaigns cmp ON cmp.id = l.campaign_id WHERE l.id = ?', [$id]));
        $activities = DB::all('SELECT a.*, u.name user_name, os.name old_status, ns.name new_status FROM lead_activities a LEFT JOIN users u ON u.id = a.user_id
            LEFT JOIN lead_statuses os ON os.id = a.old_status_id LEFT JOIN lead_statuses ns ON ns.id = a.new_status_id WHERE a.lead_id = ? ORDER BY a.id DESC LIMIT 200', [$id]);
        $followups = DB::all('SELECT f.*, u.name assignee, cb.name completed_by_name FROM followups f LEFT JOIN users u ON u.id = f.assigned_to LEFT JOIN users cb ON cb.id = f.completed_by WHERE f.lead_id = ? ORDER BY f.status = "pending" DESC, f.scheduled_at DESC', [$id]);
        $quotes = DB::all('SELECT id, quote_number, quote_date, grand_total, status FROM quotations WHERE lead_id = ? AND deleted_at IS NULL ORDER BY id DESC', [$id]);
        $assignments = DB::all('SELECT la.*, fu.name from_name, tu.name to_name, bu.name by_name FROM lead_assignments la LEFT JOIN users fu ON fu.id = la.from_user_id LEFT JOIN users tu ON tu.id = la.to_user_id LEFT JOIN users bu ON bu.id = la.assigned_by WHERE la.lead_id = ? ORDER BY la.id DESC', [$id]);
        $messages = DB::all('SELECT m.*, u.name sender FROM whatsapp_messages m LEFT JOIN users u ON u.id = m.sent_by WHERE m.lead_id = ? ORDER BY m.id DESC LIMIT 50', [$id]);
        $attachments = DB::all("SELECT a.*, u.name uploader FROM attachments a LEFT JOIN users u ON u.id = a.uploaded_by WHERE a.entity_type = 'lead' AND a.entity_id = ? ORDER BY a.id DESC", [$id]);
        $duplicateOf = $lead['duplicate_of'] ? DB::row('SELECT id, lead_code, full_name FROM leads WHERE id = ?', [$lead['duplicate_of']]) : null;
        $sla = DB::row("SELECT * FROM lead_first_call_sla WHERE lead_id = ? AND status IN ('open','overdue') ORDER BY id DESC LIMIT 1", [$id]);
        $calls = DB::row('SELECT COUNT(*) attempts, COALESCE(SUM(connected), 0) talks, MAX(called_at) last_call FROM lead_call_logs WHERE lead_id = ?', [$id]);
        $meta = DB::row('SELECT * FROM meta_lead_imports WHERE lead_id = ? ORDER BY imported_at DESC LIMIT 1', [$id]);
        $this->render('leads/view', [
            'lead' => $lead, 'activities' => $activities, 'followups' => $followups, 'quotes' => $quotes, 'assignments' => $assignments,
            'messages' => $messages, 'attachments' => $attachments, 'duplicateOf' => $duplicateOf, 'sla' => $sla, 'calls' => $calls, 'meta' => $meta,
            'statuses' => DB::all('SELECT id, name, slug, color, is_won, is_lost FROM lead_statuses WHERE is_active = 1 ORDER BY sort_order'),
            'lostReasons' => DB::pairs('SELECT id, name FROM lost_reasons WHERE is_active = 1 ORDER BY sort_order'),
            'users' => sales_users(),
        ], ['title' => $lead['full_name'], 'active' => 'leads']);
    }

    // ------------------------------------------------------------- actions
    public function status(): void
    {
        Auth::require('leads.edit', 'pipeline.move');
        $lead = Scope::lead($this->id());
        $statusId = input_int('status_id') ?: (int)LeadService::statusId((string)input('status', ''));
        $status = DB::row('SELECT * FROM lead_statuses WHERE id = ?', [$statusId]);
        if (!$status) {
            json_fail('Select a valid status.');
        }
        if ((int)$status['is_won'] && !$lead['customer_id']) {
            if (!input('convert')) {
                json_response(['ok' => false, 'needs_conversion' => true, 'message' => 'Marking a lead Won requires converting it to a customer first.'], 422);
            }
            Auth::require('customers.create');
            $this->attempt(fn() => LeadService::convert((int)$lead['id']));
        }
        $this->attempt(fn() => LeadService::changeStatus((int)$lead['id'], $statusId, [
            'lost_reason_id' => input_int('lost_reason_id'), 'lost_note' => input_str('lost_note', 2000), 'note' => input_str('note', 500),
        ]));
        json_ok('Status changed to ' . $status['name'] . '.', ['reload' => !input('no_reload'), 'status' => $status['slug']]);
    }

    /** Managers and team leaders may assign only to people in their own team. */
    private function assertAssignable(?int $to): void
    {
        if ($to && !Scope::inMyTeam($to)) {
            json_fail('You can assign leads only to members of your own team.', ['assigned_to' => 'Not in your team.']);
        }
    }

    public function assign(): void
    {
        Auth::require('leads.assign');
        $lead = Scope::lead($this->id());
        $to = input_int('assigned_to');
        $this->assertAssignable($to);
        $this->attempt(fn() => LeadService::assign((int)$lead['id'], $to ?: null, 'manual', input_str('note', 255)));
        json_ok($to ? 'Lead assigned.' : 'Lead unassigned.', ['reload' => true]);
    }

    public function bulk(): void
    {
        $ids = input_ids('ids');
        if (!$ids) {
            json_fail('Select at least one lead.');
        }
        if (count($ids) > 1000) {
            json_fail('Bulk actions are limited to 1,000 leads at a time.');
        }
        [$ss, $sp] = Scope::leads('l');
        $p = [];
        $in = DB::in($ids, $p);
        $ids = array_map('intval', DB::col("SELECT l.id FROM leads l WHERE l.deleted_at IS NULL AND l.id IN ($in)" . $ss, array_merge($p, $sp)));
        $action = input_in('bulk_action', ['assign', 'status', 'priority', 'delete', 'round_robin']);
        $done = 0;
        $errors = [];
        switch ($action) {
            case 'assign':
            case 'round_robin':
                Auth::require('leads.assign');
                $to = input_int('assigned_to');
                if ($action === 'assign') {
                    $this->assertAssignable($to);
                }
                foreach ($ids as $id) {
                    try {
                        $target = $action === 'round_robin' ? LeadService::nextRoundRobin((int)DB::val('SELECT source_id FROM leads WHERE id = ?', [$id]) ?: null) : $to;
                        if ($action === 'round_robin' && !$target) {
                            json_fail('No users are in the round-robin pool. Add them under Settings → Leads.');
                        }
                        LeadService::assign($id, $target ?: null, $action === 'round_robin' ? 'round_robin' : 'bulk', input('note') ?: null);
                        $done++;
                    } catch (DomainException $e) {
                        $errors[] = $e->getMessage();
                    }
                }
                break;
            case 'status':
                Auth::require('leads.edit');
                $sid = input_int('status_id');
                foreach ($ids as $id) {
                    try {
                        LeadService::changeStatus($id, (int)$sid, ['lost_reason_id' => input_int('lost_reason_id'), 'note' => 'Bulk update']);
                        $done++;
                    } catch (DomainException $e) {
                        $errors[] = DB::val('SELECT lead_code FROM leads WHERE id = ?', [$id]) . ': ' . $e->getMessage();
                    }
                }
                break;
            case 'priority':
                Auth::require('leads.edit');
                $pr = input_in('priority', ['low', 'medium', 'high', 'hot']);
                if (!$pr) {
                    json_fail('Choose a priority.');
                }
                $p2 = [];
                $done = DB::run('UPDATE leads SET priority = ? WHERE id IN (' . DB::in($ids, $p2) . ')', array_merge([$pr], $p2))->rowCount();
                foreach ($ids as $id) {
                    log_activity($id, null, 'updated', 'Priority set to ' . $pr . ' (bulk).');
                }
                break;
            case 'delete':
                Auth::require('leads.delete');
                foreach ($ids as $id) {
                    $this->softDelete($id);
                    $done++;
                }
                break;
            default:
                json_fail('Choose a bulk action.');
        }
        $msg = $done . ' lead' . ($done === 1 ? '' : 's') . ' updated.';
        if ($errors) {
            $msg .= ' ' . count($errors) . ' skipped: ' . implode('; ', array_slice(array_unique($errors), 0, 3));
        }
        flash($errors ? 'warning' : 'success', $msg);
        json_ok('', ['reload' => true]);
    }

    public function note(): void
    {
        $lead = Scope::lead($this->id());
        $text = input_str('note', 4000);
        $type = input_in('note_type', ['note', 'call', 'whatsapp', 'email', 'meeting'], 'note');
        if ($type === 'call') {
            $outcome = input_in('call_outcome', array_keys(FirstCallSla::OUTCOMES));
            if (!$outcome) {
                json_fail('Choose what happened on the call.', ['call_outcome' => 'Choose the call outcome.']);
            }
            $this->attempt(fn() => FirstCallSla::logCall((int)$lead['id'], $outcome, $text ?: null));
            json_ok('Call recorded.', ['reload' => true]);
        }
        if (!$text) {
            json_fail('Write a note first.', ['note' => 'Write a note first.']);
        }
        $labels = ['note' => '', 'call' => 'Call logged: ', 'whatsapp' => 'WhatsApp conversation: ', 'email' => 'E-mail: ', 'meeting' => 'Meeting: '];
        log_activity((int)$lead['id'], $lead['customer_id'] ? (int)$lead['customer_id'] : null, $type === 'meeting' ? 'note' : $type, $labels[$type] . $text);
        if ($type !== 'note') {
            DB::run('UPDATE leads SET last_contacted_at = NOW() WHERE id = ?', [$lead['id']]);
        }
        json_ok($type === 'note' ? 'Note added.' : 'Interaction logged.', ['reload' => true]);
    }

    public function convert(): void
    {
        Auth::require('customers.create');
        $lead = Scope::lead($this->id());
        $cid = $this->attempt(fn() => LeadService::convert((int)$lead['id'], ['gstin' => input_str('gstin', 15)]));
        flash('success', 'Lead converted. Customer profile created with the full lead history.');
        json_ok('', ['redirect' => url('customers/view', ['id' => $cid])]);
    }

    private function softDelete(int $id): void
    {
        $old = DB::row('SELECT lead_code, full_name, mobile, email FROM leads WHERE id = ?', [$id]);
        DB::run('UPDATE leads SET deleted_at = NOW() WHERE id = ?', [$id]);
        DB::run("UPDATE followups SET status = 'cancelled', completion_notes = 'Lead deleted' WHERE lead_id = ? AND status = 'pending'", [$id]);
        audit('delete', 'lead', $id, $old, null);
    }

    public function delete(): void
    {
        Auth::require('leads.delete');
        $lead = Scope::lead($this->id());
        if (DB::val("SELECT 1 FROM quotations WHERE lead_id = ? AND status IN ('approved','converted') AND deleted_at IS NULL", [$lead['id']])) {
            json_fail('This lead has approved or converted quotations and cannot be deleted. Mark it Lost instead.');
        }
        $this->softDelete((int)$lead['id']);
        flash('success', 'Lead ' . $lead['lead_code'] . ' deleted. Its history is kept in the audit log.');
        json_ok('', ['redirect' => url('leads')]);
    }

    // -------------------------------------------------------- duplicates
    /** Register of every assignment and transfer: who moved which lead, from whom, to whom, why. */
    public function transfers(): void
    {
        Auth::require('leads.view');
        [$ss, $sp] = Scope::leads('l');
        $w = ['l.deleted_at IS NULL'];
        $p = [];
        if ($q = input('q')) {
            $w[] = '(l.full_name LIKE ? OR l.lead_code LIKE ? OR l.mobile LIKE ?)';
            $like = '%' . $q . '%';
            array_push($p, $like, $like, $like);
        }
        if ($user = input_int('user_id')) {
            $w[] = '(a.from_user_id = ? OR a.to_user_id = ?)';
            array_push($p, $user, $user);
        }
        if ($method = input_in('method', ['manual', 'bulk', 'round_robin', 'import', 'api', 'system'], '')) {
            $w[] = 'a.method = ?';
            $p[] = $method;
        }
        if ($from = input_date('from')) {
            $w[] = 'a.created_at >= ?';
            $p[] = $from . ' 00:00:00';
        }
        if ($to = input_date('to')) {
            $w[] = 'a.created_at <= ?';
            $p[] = $to . ' 23:59:59';
        }
        $where = implode(' AND ', $w) . $ss;
        $params = array_merge($p, $sp);
        $from = 'FROM lead_assignments a JOIN leads l ON l.id = a.lead_id LEFT JOIN users fu ON fu.id = a.from_user_id
            LEFT JOIN users tu ON tu.id = a.to_user_id LEFT JOIN users bu ON bu.id = a.assigned_by';
        $page = paginate("SELECT COUNT(*) $from WHERE $where",
            "SELECT a.*, l.lead_code, l.full_name, l.company_name, fu.name from_name, tu.name to_name, bu.name by_name $from WHERE $where ORDER BY a.id DESC",
            $params, 50);
        $users = sales_users();   // the user's own team (everyone for admins)
        $this->render('leads/transfers', ['page' => $page, 'users' => $users], ['title' => 'Lead transfer history', 'active' => 'transfers']);
    }

    public function duplicates(): void
    {
        Auth::require('leads.duplicates');
        $rows = DB::all("SELECT l.*, s.name status_name, u.name assignee, o.lead_code orig_code, o.full_name orig_name, o.mobile orig_mobile, o.email orig_email, os.name orig_status, ou.name orig_assignee
            FROM leads l JOIN lead_statuses s ON s.id = l.status_id LEFT JOIN users u ON u.id = l.assigned_to
            LEFT JOIN leads o ON o.id = l.duplicate_of LEFT JOIN lead_statuses os ON os.id = o.status_id LEFT JOIN users ou ON ou.id = o.assigned_to
            WHERE l.duplicate_status = 'pending' AND l.deleted_at IS NULL ORDER BY l.id DESC LIMIT 200");
        $this->render('leads/duplicates', ['rows' => $rows], ['title' => 'Duplicate review', 'active' => 'leads']);
    }

    public function duplicate_action(): void
    {
        Auth::require('leads.duplicates');
        $id = $this->id();
        $lead = DB::row("SELECT * FROM leads WHERE id = ? AND duplicate_status = 'pending' AND deleted_at IS NULL", [$id]);
        if (!$lead) {
            json_fail('This lead is no longer waiting for review.');
        }
        $action = input_in('action', ['keep', 'merge', 'lost']);
        switch ($action) {
            case 'keep':
                DB::update('leads', ['duplicate_status' => 'cleared'], 'id = ?', [$id]);
                log_activity($id, null, 'duplicate', 'Duplicate review: confirmed as a separate genuine lead.');
                $msg = 'Kept as a separate lead.';
                break;
            case 'lost':
                DB::update('leads', ['duplicate_status' => 'confirmed'], 'id = ?', [$id]);
                $this->attempt(fn() => LeadService::changeStatus($id, LeadService::statusId('lost'), ['lost_reason_id' => (int)DB::val("SELECT id FROM lost_reasons WHERE name = 'Duplicate Lead'"), 'lost_note' => 'Confirmed duplicate during review']));
                $msg = 'Marked as duplicate and closed as Lost.';
                break;
            case 'merge':
                if (!$lead['duplicate_of']) {
                    json_fail('No original lead to merge into.');
                }
                $orig = (int)$lead['duplicate_of'];
                DB::tx(function () use ($lead, $id, $orig) {
                    DB::run('UPDATE lead_activities SET lead_id = ? WHERE lead_id = ?', [$orig, $id]);
                    DB::run('UPDATE followups SET lead_id = ? WHERE lead_id = ?', [$orig, $id]);
                    DB::run('UPDATE quotations SET lead_id = ? WHERE lead_id = ?', [$orig, $id]);
                    DB::run('UPDATE whatsapp_messages SET lead_id = ? WHERE lead_id = ?', [$orig, $id]);
                    DB::run("UPDATE attachments SET entity_id = ? WHERE entity_type = 'lead' AND entity_id = ?", [$orig, $id]);
                    $fill = [];
                    $o = DB::row('SELECT * FROM leads WHERE id = ?', [$orig]);
                    foreach (['alt_mobile', 'email', 'company_name', 'city', 'state', 'address', 'pincode', 'requirement', 'estimated_budget', 'campaign_id', 'campaign_name', 'utm_source', 'utm_medium', 'utm_campaign'] as $f) {
                        if (($o[$f] === null || $o[$f] === '') && $lead[$f] !== null && $lead[$f] !== '') {
                            $fill[$f] = $lead[$f];
                        }
                    }
                    if ($fill) {
                        DB::update('leads', $fill, 'id = ?', [$orig]);
                    }
                    DB::update('leads', ['duplicate_status' => 'confirmed', 'deleted_at' => now()], 'id = ?', [$id]);
                    log_activity($orig, null, 'duplicate', 'Merged duplicate lead ' . $lead['lead_code'] . ' into this lead (' . ($lead['source_id'] ? DB::val('SELECT name FROM lead_sources WHERE id = ?', [$lead['source_id']]) : 'unknown source') . ').');
                    LeadService::refreshNextFollowup($orig);
                    audit('merge', 'lead', $id, ['lead_code' => $lead['lead_code']], ['merged_into' => $orig]);
                });
                $msg = 'Merged into the original lead.';
                break;
            default:
                json_fail('Choose an action.');
        }
        json_ok($msg, ['reload' => true]);
    }

    // ------------------------------------------------------------- import
    public function import(): void
    {
        Auth::require('leads.import');
        if (!is_post()) {
            $this->render('leads/import', [
                'users' => sales_users(),
                'sources' => DB::pairs('SELECT id, name FROM lead_sources WHERE is_active = 1 ORDER BY sort_order'),
            ], ['title' => 'Import leads', 'active' => 'leads']);
            return;
        }
        $file = $_FILES['file'] ?? null;
        if (!$file || ($file['error'] ?? 1) !== UPLOAD_ERR_OK) {
            json_fail('Choose a CSV or Excel (.xlsx) file to import.');
        }
        if ($file['size'] > 10 * 1024 * 1024) {
            json_fail('The file is larger than 10 MB. Split it into smaller files.');
        }
        try {
            $rows = Spreadsheet::read($file['tmp_name'], (string)$file['name']);
        } catch (DomainException $e) {
            json_fail($e->getMessage());
        }
        if (count($rows) < 2) {
            json_fail('The file has no data rows below the header row.');
        }
        if (count($rows) > 5001) {
            json_fail('Import up to 5,000 leads per file.');
        }
        $map = Spreadsheet::mapHeaders(array_shift($rows), self::IMPORT_FIELDS);
        if (!isset($map['full_name'], $map['mobile'])) {
            json_fail('The header row must include at least "Full Name" and "Mobile" columns. Download the template for the exact format.');
        }
        $dupPolicy = input_in('duplicates', ['skip', 'flag'], 'skip');
        $defaultSource = input_int('source_id');
        $defaultAssignee = input_int('assigned_to');
        $sources = array_change_key_case(DB::pairs('SELECT name, id FROM lead_sources'));
        $usersByEmail = array_change_key_case(DB::pairs('SELECT email, id FROM users WHERE is_active = 1'));
        $created = $skipped = $flagged = 0;
        $errors = [];
        @set_time_limit(300);
        foreach ($rows as $i => $r) {
            $line = $i + 2;
            $in = [];
            foreach ($map as $field => $col) {
                $in[$field] = isset($r[$col]) ? trim((string)$r[$col]) : null;
            }
            if (implode('', array_map('strval', $in)) === '') {
                continue;
            }
            if (!empty($in['source'])) {
                $in['source_id'] = $sources[strtolower($in['source'])] ?? null;
            }
            $in['source_id'] = $in['source_id'] ?? $defaultSource;
            if (!empty($in['customer_type'])) {
                $in['customer_type'] = strtoupper(substr($in['customer_type'], 0, 3)) === 'B2C' ? 'B2C' : 'B2B';
            }
            if (!empty($in['project_type'])) {
                $pt = strtolower($in['project_type']);
                $in['project_type'] = str_contains($pt, 'exist') ? 'existing' : (str_contains($pt, 'upgr') ? 'upgrade' : 'new');
            }
            if (!empty($in['priority'])) {
                $in['priority'] = strtolower($in['priority']);
            }
            [$data, $errs] = LeadService::clean($in);
            if ($errs) {
                $errors[] = 'Row ' . $line . ': ' . implode(' ', $errs);
                $skipped++;
                continue;
            }
            $dups = LeadService::duplicates($data['mobile'], $data['email']);
            if ($dups && $dupPolicy === 'skip') {
                $skipped++;
                if (count($errors) < 200) {
                    $errors[] = 'Row ' . $line . ': skipped – duplicate of ' . $dups[0]['code'] . '.';
                }
                continue;
            }
            $assignee = $defaultAssignee;
            if (!empty($in['assigned_email'])) {
                $assignee = $usersByEmail[strtolower($in['assigned_email'])] ?? $assignee;
            }
            $createdAt = !empty($in['created_at']) ? Spreadsheet::toDate($in['created_at']) : null;
            try {
                $res = LeadService::create($data, ['method' => 'import', 'assigned_to' => $assignee, 'created_at' => $createdAt ? $createdAt . ' ' . date('H:i:s') : null]);
                $created++;
                if ($res['duplicate']) {
                    $flagged++;
                }
            } catch (Throwable $e) {
                $skipped++;
                $errors[] = 'Row ' . $line . ': ' . ($e instanceof DomainException ? $e->getMessage() : 'could not be saved.');
                if (!$e instanceof DomainException) {
                    app_log('error', 'Lead import row ' . $line . ': ' . $e->getMessage());
                }
            }
        }
        audit('import', 'leads', null, null, ['file' => $file['name'], 'created' => $created, 'skipped' => $skipped, 'flagged' => $flagged]);
        json_response(['ok' => true, 'message' => "Import finished: $created created, $skipped skipped, $flagged flagged as possible duplicates.", 'summary' => compact('created', 'skipped', 'flagged'), 'errors' => array_slice($errors, 0, 200)]);
    }

    public function template(): void
    {
        Auth::require('leads.import');
        $headers = ['Full Name', 'Mobile', 'Email', 'Company', 'City', 'State', 'Country', 'Address', 'PIN Code', 'Customer Type', 'Customer Category', 'Business Category',
            'Gym Type', 'Business Name', 'Business Size', 'Gym Members', 'Current Setup', 'New or Existing', 'Requirement', 'Estimated Budget', 'Purchase Timeline', 'Lead Source',
            'Marketing Channel', 'Campaign', 'Ad Set', 'Ad', 'Platform', 'Landing Page', 'UTM Source', 'UTM Medium', 'UTM Campaign', 'Priority', 'Assigned To Email', 'Lead Creation Date'];
        $sample = [['Rahul Mehta', '9876543210', 'rahul@example.com', 'FitZone Gym', 'Pune', 'Maharashtra', 'India', 'Baner Road', '411045', 'B2B', 'Commercial Gym', 'Fitness',
            'Commercial Gym', 'FitZone', '2,500 - 5,000 sq ft', '300', '6 treadmills, basic racks', 'Existing', 'Upgrade cardio zone and add functional area', '1500000', '1 - 3 months',
            'Facebook Ads', 'Paid Social', 'Pune Gym Owners Oct', 'Gym owners 25-45', 'Carousel A', 'Facebook', 'https://example.com/commercial', 'facebook', 'cpc', 'pune_gym_oct', 'high', '', date('Y-m-d')]];
        Spreadsheet::download('lead-import-template', $headers, $sample, input('format') === 'xlsx' ? 'xlsx' : 'csv');
    }

    /** JSON lookup for searchable selects (quotation builder, follow-ups). */
    public function lookup(): void
    {
        [$ss, $sp] = Scope::leads('l');
        $q = '%' . str_replace(['%', '_'], ['\%', '\_'], (string)input('q', '')) . '%';
        $rows = DB::all('SELECT l.id, l.lead_code, l.full_name, l.company_name, l.mobile FROM leads l WHERE l.deleted_at IS NULL AND (l.full_name LIKE ? OR l.company_name LIKE ? OR l.mobile LIKE ? OR l.lead_code LIKE ?)' . $ss . ' ORDER BY l.id DESC LIMIT 20', array_merge([$q, $q, $q, $q], $sp));
        json_response(['ok' => true, 'items' => array_map(fn($r) => ['value' => $r['id'], 'text' => $r['full_name'] . ($r['company_name'] ? ' (' . $r['company_name'] . ')' : ''), 'sub' => $r['lead_code'] . ' · ' . $r['mobile']], $rows)]);
    }

    /** Modal: change status with lost-reason / conversion handling. */
    public function status_form(): void
    {
        $lead = Scope::lead($this->id());
        $this->modal('leads/_status_form', [
            'lead' => $lead,
            'statuses' => DB::all('SELECT id, name, slug, is_won, is_lost FROM lead_statuses WHERE is_active = 1 ORDER BY sort_order'),
            'lostReasons' => DB::pairs('SELECT id, name FROM lost_reasons WHERE is_active = 1 ORDER BY sort_order'),
            'preset' => input_int('status_id'),
        ]);
    }
}
