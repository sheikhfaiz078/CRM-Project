<?php
declare(strict_types=1);

/** Lead business rules: creation, duplicates, assignment, status changes, conversion. */
final class LeadService
{
    /** Columns that may be written from forms / imports / APIs. */
    public const FIELDS = [
        'full_name', 'company_name', 'mobile', 'alt_mobile', 'email', 'city', 'state', 'country', 'address', 'pincode',
        'customer_type', 'customer_category', 'business_category', 'gym_type', 'business_name', 'business_size', 'gym_members',
        'current_setup', 'project_type', 'requirement', 'estimated_budget', 'purchase_timeline', 'source_id', 'marketing_channel',
        'campaign_id', 'campaign_name', 'adset_name', 'ad_name', 'platform', 'landing_page', 'utm_source', 'utm_medium', 'utm_campaign',
        'priority', 'product_interest_id',
    ];

    public static function statusId(string $slug): int
    {
        static $map = null;
        $map ??= DB::pairs('SELECT slug, id FROM lead_statuses');
        return (int)($map[$slug] ?? 1);
    }

    public static function statusSlug(int $id): string
    {
        static $map = null;
        $map ??= DB::pairs('SELECT id, slug FROM lead_statuses');
        return (string)($map[$id] ?? 'new');
    }

    /** Sanitises and validates an input array. Returns [data, errors]. */
    public static function clean(array $in): array
    {
        $v = new Validator();
        $d = [];
        foreach (self::FIELDS as $f) {
            $val = $in[$f] ?? null;
            if (is_string($val)) {
                $val = trim(str_replace("\0", '', $val));
                $val = $val === '' ? null : $val;
            }
            $d[$f] = $val;
        }
        $v->required('full_name', $d['full_name'], 'Full name')->required('mobile', $d['mobile'], 'Mobile number')
          ->mobile('mobile', $d['mobile'])->mobile('alt_mobile', $d['alt_mobile'], 'Alternate mobile')->email('email', $d['email']);
        foreach (['full_name' => 150, 'company_name' => 150, 'business_name' => 150, 'city' => 80, 'state' => 80, 'country' => 60, 'pincode' => 10,
                  'campaign_name' => 150, 'adset_name' => 150, 'ad_name' => 150, 'landing_page' => 255, 'utm_source' => 150, 'utm_medium' => 150,
                  'utm_campaign' => 150, 'business_category' => 80, 'marketing_channel' => 60, 'platform' => 60] as $f => $max) {
            if ($d[$f] !== null) {
                $d[$f] = mb_substr((string)$d[$f], 0, $max);
            }
        }
        $d['email'] = $d['email'] ? strtolower((string)$d['email']) : null;
        $d['customer_type'] = in_array($d['customer_type'], ['B2B', 'B2C'], true) ? $d['customer_type'] : 'B2B';
        $d['priority'] = in_array($d['priority'], ['low', 'medium', 'high', 'hot'], true) ? $d['priority'] : 'medium';
        $d['project_type'] = in_array($d['project_type'], ['new', 'existing', 'upgrade'], true) ? $d['project_type'] : null;
        if ($d['customer_category'] !== null && !isset(lists('customer_category')[$d['customer_category']])) {
            $d['customer_category'] = 'Other';
        }
        $d['gym_members'] = $d['gym_members'] !== null && ctype_digit((string)$d['gym_members']) ? (int)$d['gym_members'] : null;
        if ($d['estimated_budget'] !== null) {
            $b = str_replace([',', ' ', '₹'], '', (string)$d['estimated_budget']);
            $d['estimated_budget'] = is_numeric($b) && (float)$b >= 0 ? round((float)$b, 2) : null;
        }
        foreach (['source_id', 'campaign_id', 'product_interest_id'] as $f) {
            $d[$f] = $d[$f] !== null && ctype_digit((string)$d[$f]) ? (int)$d[$f] : null;
        }
        if ($d['source_id'] && !DB::val('SELECT 1 FROM lead_sources WHERE id = ?', [$d['source_id']])) {
            $d['source_id'] = null;
        }
        if ($d['product_interest_id'] && !DB::val('SELECT 1 FROM products WHERE id = ?', [$d['product_interest_id']])) {
            $d['product_interest_id'] = null;
        }
        if ($d['campaign_id']) {
            $camp = DB::row('SELECT id, name FROM campaigns WHERE id = ?', [$d['campaign_id']]);
            if (!$camp) {
                $d['campaign_id'] = null;
            } elseif (!$d['campaign_name']) {
                $d['campaign_name'] = $camp['name'];
            }
        } elseif ($d['utm_campaign']) {
            $d['campaign_id'] = DB::val('SELECT id FROM campaigns WHERE utm_campaign = ? ORDER BY id DESC LIMIT 1', [$d['utm_campaign']]) ?: null;
        }
        $d['country'] = $d['country'] ?: 'India';
        $d['mobile_norm'] = normalize_mobile($d['mobile']);
        return [$d, $v->errors];
    }

    /** Finds leads/customers sharing the mobile number or e-mail. */
    public static function duplicates(?string $mobile, ?string $email, ?int $excludeLeadId = null): array
    {
        $norm = normalize_mobile($mobile);
        $email = $email ? strtolower(trim($email)) : null;
        if ($norm === '' && !$email) {
            return [];
        }
        $out = [];
        $conds = [];
        $p = [];
        if ($norm !== '') {
            $conds[] = 'l.mobile_norm = ?';
            $p[] = $norm;
        }
        if ($email) {
            $conds[] = 'l.email = ?';
            $p[] = $email;
        }
        $sql = 'SELECT l.id, l.lead_code, l.full_name, l.mobile, l.email, s.name status, u.name assigned FROM leads l
                JOIN lead_statuses s ON s.id = l.status_id LEFT JOIN users u ON u.id = l.assigned_to
                WHERE l.deleted_at IS NULL AND (' . implode(' OR ', $conds) . ')';
        if ($excludeLeadId) {
            $sql .= ' AND l.id <> ?';
            $p[] = $excludeLeadId;
        }
        foreach (DB::all($sql . ' ORDER BY l.id LIMIT 10', $p) as $r) {
            $out[] = ['type' => 'lead', 'id' => (int)$r['id'], 'code' => $r['lead_code'], 'name' => $r['full_name'], 'mobile' => $r['mobile'], 'email' => $r['email'], 'status' => $r['status'], 'assigned' => $r['assigned']];
        }
        $p = [];
        $conds = [];
        if ($norm !== '') {
            $conds[] = 'mobile_norm = ?';
            $p[] = $norm;
        }
        if ($email) {
            $conds[] = 'email = ?';
            $p[] = $email;
        }
        foreach (DB::all('SELECT id, customer_code, name, mobile, email FROM customers WHERE deleted_at IS NULL AND (' . implode(' OR ', $conds) . ') LIMIT 5', $p) as $r) {
            $out[] = ['type' => 'customer', 'id' => (int)$r['id'], 'code' => $r['customer_code'], 'name' => $r['name'], 'mobile' => $r['mobile'], 'email' => $r['email'], 'status' => 'Customer', 'assigned' => null];
        }
        return $out;
    }

    /**
     * Creates a lead. $opts: method (manual|import|api|bulk), assigned_to, status_id, created_at,
     * confirm_duplicate (bool), external_ref, note.
     * @return array{id:int, code:string, duplicate:bool, duplicates:array}
     * @throws DomainException when blocked as a duplicate
     */
    public static function create(array $data, array $opts = []): array
    {
        $method = $opts['method'] ?? 'manual';
        $dups = self::duplicates($data['mobile'] ?? null, $data['email'] ?? null);
        $mode = (string)setting('duplicate_mode', 'warn');
        $isDup = (bool)$dups;
        if ($isDup && $mode === 'block') {
            throw new DomainException('A lead or customer with this mobile number or e-mail already exists (' . $dups[0]['code'] . ' – ' . $dups[0]['name'] . ').');
        }
        if ($isDup && $mode === 'warn' && empty($opts['confirm_duplicate']) && $method === 'manual') {
            throw new DuplicateLeadException($dups);
        }

        // txRetry: if two leads arrive at the same instant and MySQL reports a deadlock, try again.
        $res = DB::txRetry(function () use ($data, $opts, $method, $dups, $isDup) {
            $assignTo = $opts['assigned_to'] ?? null;
            $assignMethod = in_array($method, ['manual', 'bulk', 'import', 'api'], true) ? $method : 'api';
            if (!$assignTo && setting('assignment_mode', 'manual') === 'round_robin') {
                $assignTo = Distribution::next(isset($data['source_id']) ? (int)$data['source_id'] : null);
                $assignMethod = 'round_robin';
            }
            $row = array_intersect_key($data, array_flip(array_merge(self::FIELDS, ['mobile_norm'])));
            $row['lead_code'] = Numbering::next('lead');
            $row['status_id'] = $opts['status_id'] ?? self::statusId('new');
            $row['created_by'] = Auth::id();
            $row['assigned_to'] = $assignTo ?: null;
            $row['assigned_at'] = $assignTo ? now() : null;
            $row['external_ref'] = $opts['external_ref'] ?? null;
            if (!empty($opts['created_at'])) {
                $row['created_at'] = $opts['created_at'];
            }
            if ($isDup) {
                $firstLead = array_values(array_filter($dups, fn($d) => $d['type'] === 'lead'))[0] ?? null;
                $row['duplicate_of'] = $firstLead['id'] ?? null;
                $row['duplicate_status'] = 'pending';
            }
            $id = DB::insert('leads', $row);
            $by = Auth::user()['name'] ?? 'System';
            $via = ['manual' => 'manual entry', 'import' => 'file import', 'api' => 'website / API', 'bulk' => 'bulk entry', 'meta' => 'Meta Lead Ads', 'whatsapp' => 'an incoming WhatsApp message'][$method] ?? str_replace('_', ' ', $method);
            log_activity($id, null, 'created', 'Lead created via ' . $via . ' by ' . $by . '.', [], null, (int)$row['status_id']);
            if ($isDup) {
                log_activity($id, null, 'duplicate', 'Possible duplicate of ' . implode(', ', array_map(fn($d) => $d['code'], $dups)) . ' – queued for duplicate review.');
            }
            if (!empty($opts['note'])) {
                log_activity($id, null, 'note', (string)$opts['note']);
            }
            if ($assignTo) {
                DB::insert('lead_assignments', ['lead_id' => $id, 'from_user_id' => null, 'to_user_id' => $assignTo, 'assigned_by' => Auth::id(), 'method' => $assignMethod]);
                log_activity($id, null, 'assignment', 'Assigned to ' . DB::val('SELECT name FROM users WHERE id = ?', [$assignTo]) . ' (' . str_replace('_', ' ', $assignMethod) . ').');
                if ((int)$assignTo !== Auth::id()) {
                    Notifier::send((int)$assignTo, 'lead_assigned', 'New lead assigned: ' . $row['full_name'], $row['lead_code'] . ' · ' . ($row['company_name'] ?? '') . ' · ' . $row['mobile'], Notifier::link('leads/view', ['id' => $id]));
                }
                FirstCallSla::start($id, (int)$assignTo, $row['assigned_at']);
            }
            return ['id' => $id, 'code' => $row['lead_code'], 'duplicate' => $isDup, 'duplicates' => $dups];
        });
        WaAutomation::fire('lead_created', ['lead_id' => $res['id'], 'method' => $method]);
        return $res;
    }

    /** Next executive from the shared distribution engine (locked counter, skips paused / full users). */
    public static function nextRoundRobin(?int $sourceId = null): ?int
    {
        return Distribution::next($sourceId);
    }

    public static function assign(int $leadId, ?int $toUser, string $method = 'manual', ?string $note = null): void
    {
        DB::txRetry(function () use ($leadId, $toUser, $method, $note) {
            $lead = DB::row('SELECT id, full_name, lead_code, assigned_to FROM leads WHERE id = ? FOR UPDATE', [$leadId]);
            if (!$lead) {
                throw new DomainException('Lead not found.');
            }
            $from = $lead['assigned_to'] ? (int)$lead['assigned_to'] : null;
            if ($from === $toUser) {
                return;
            }
            if ($toUser && !DB::val('SELECT 1 FROM users WHERE id = ? AND is_active = 1', [$toUser])) {
                throw new DomainException('Selected user is not active.');
            }
            $at = now();
            DB::update('leads', ['assigned_to' => $toUser, 'assigned_at' => $toUser ? $at : null], 'id = ?', [$leadId]);
            FirstCallSla::start($leadId, $toUser, $at);
            DB::insert('lead_assignments', ['lead_id' => $leadId, 'from_user_id' => $from, 'to_user_id' => $toUser, 'assigned_by' => Auth::id(), 'method' => $method, 'note' => $note ? mb_substr($note, 0, 255) : null]);
            $toName = $toUser ? (string)DB::val('SELECT name FROM users WHERE id = ?', [$toUser]) : 'nobody';
            $fromName = $from ? (string)DB::val('SELECT name FROM users WHERE id = ?', [$from]) : null;
            log_activity($leadId, null, 'assignment', ($fromName ? 'Reassigned from ' . $fromName . ' to ' : 'Assigned to ') . $toName . ($note ? ' – ' . $note : '') . '.');
            DB::run("UPDATE followups SET assigned_to = ? WHERE lead_id = ? AND status = 'pending' AND assigned_to <=> ?", [$toUser, $leadId, $from]);
            $link = Notifier::link('leads/view', ['id' => $leadId]);
            if ($toUser && $toUser !== Auth::id()) {
                Notifier::send($toUser, $from ? 'lead_reassigned' : 'lead_assigned', ($from ? 'Lead reassigned to you: ' : 'New lead assigned: ') . $lead['full_name'], $lead['lead_code'], $link);
            }
            if ($from && $from !== Auth::id()) {
                Notifier::send($from, 'lead_reassigned', 'Lead moved to ' . $toName . ': ' . $lead['full_name'], $lead['lead_code'], $link);
            }
        });
    }

    /**
     * Changes the lead status with business rules.
     * $opts: lost_reason_id, lost_note, note, system (bool, skip permission rules)
     */
    public static function changeStatus(int $leadId, int $statusId, array $opts = []): void
    {
        $changed = DB::tx(function () use ($leadId, $statusId, $opts) {
            $lead = DB::row('SELECT * FROM leads WHERE id = ? FOR UPDATE', [$leadId]);
            $status = DB::row('SELECT * FROM lead_statuses WHERE id = ? AND is_active = 1', [$statusId]);
            if (!$lead || !$status) {
                throw new DomainException('Lead or status not found.');
            }
            if ((int)$lead['status_id'] === $statusId) {
                return false;
            }
            $update = ['status_id' => $statusId];
            if ((int)$status['is_won'] && !$lead['customer_id']) {
                throw new DomainException('Convert this lead to a customer before marking it Won.');
            }
            if ((int)$status['is_lost']) {
                $reason = (int)($opts['lost_reason_id'] ?? 0);
                if (!$reason || !DB::val('SELECT 1 FROM lost_reasons WHERE id = ?', [$reason])) {
                    throw new DomainException('Select a lost reason before marking the lead Lost.');
                }
                $update['lost_reason_id'] = $reason;
                $update['lost_note'] = !empty($opts['lost_note']) ? mb_substr((string)$opts['lost_note'], 0, 2000) : null;
            } elseif ($lead['lost_reason_id']) {
                $update['lost_reason_id'] = null;
                $update['lost_note'] = null;
            }
            if (in_array($status['slug'], ['contacted', 'interested', 'requirement_collected'], true)) {
                $update['last_contacted_at'] = now();
            }
            DB::update('leads', $update, 'id = ?', [$leadId]);
            $old = DB::val('SELECT name FROM lead_statuses WHERE id = ?', [$lead['status_id']]);
            $desc = 'Status changed from ' . $old . ' to ' . $status['name'];
            if ((int)$status['is_lost']) {
                $desc .= ' – reason: ' . DB::val('SELECT name FROM lost_reasons WHERE id = ?', [$update['lost_reason_id']]);
                if (!empty($update['lost_note'])) {
                    $desc .= ' (' . $update['lost_note'] . ')';
                }
            }
            if (!empty($opts['note'])) {
                $desc .= '. Note: ' . $opts['note'];
            }
            log_activity($leadId, $lead['customer_id'] ? (int)$lead['customer_id'] : null, 'status_change', $desc . '.', !empty($opts['system']) ? ['automatic' => true] : [], (int)$lead['status_id'], $statusId, !empty($opts['system']) ? null : Auth::id());
            return true;
        });
        if ($changed) {
            WaAutomation::fire('lead_status_changed', ['lead_id' => $leadId]);
        }
    }

    /** Moves the lead forward automatically (never backwards, never out of Won/Lost). */
    public static function advanceTo(?int $leadId, string $slug, string $why): void
    {
        if (!$leadId) {
            return;
        }
        $order = DB::pairs('SELECT slug, sort_order FROM lead_statuses');
        $lead = DB::row('SELECT l.id, s.slug FROM leads l JOIN lead_statuses s ON s.id = l.status_id WHERE l.id = ?', [$leadId]);
        if (!$lead || in_array($lead['slug'], ['won', 'lost'], true) && $slug !== 'won') {
            return;
        }
        if ($lead['slug'] === 'won') {
            return;
        }
        $cur = $lead['slug'] === 'future_followup' ? 0 : (int)($order[$lead['slug']] ?? 0);
        if ((int)($order[$slug] ?? 0) > $cur) {
            self::changeStatus($leadId, self::statusId($slug), ['note' => $why, 'system' => true]);
        }
    }

    /**
     * Converts a lead into a customer (or links the existing customer with the
     * same mobile number). Returns the customer id. Lead history is preserved.
     */
    public static function convert(int $leadId, array $extra = []): int
    {
        return DB::tx(function () use ($leadId, $extra) {
            $lead = DB::row('SELECT * FROM leads WHERE id = ? FOR UPDATE', [$leadId]);
            if (!$lead) {
                throw new DomainException('Lead not found.');
            }
            if ($lead['customer_id']) {
                return (int)$lead['customer_id'];
            }
            $existing = $lead['mobile_norm'] ? DB::val('SELECT id FROM customers WHERE mobile_norm = ? AND deleted_at IS NULL ORDER BY id LIMIT 1', [$lead['mobile_norm']]) : null;
            if ($existing) {
                $cid = (int)$existing;
                $msg = 'Linked to existing customer ' . DB::val('SELECT customer_code FROM customers WHERE id = ?', [$cid]) . '.';
            } else {
                $cid = DB::insert('customers', [
                    'customer_code' => Numbering::next('customer'),
                    'lead_id' => $leadId,
                    'name' => $lead['full_name'],
                    'company_name' => $lead['company_name'] ?: $lead['business_name'],
                    'mobile' => $lead['mobile'],
                    'mobile_norm' => $lead['mobile_norm'],
                    'alt_mobile' => $lead['alt_mobile'],
                    'email' => $lead['email'],
                    'customer_category' => $lead['customer_category'],
                    'business_category' => $lead['business_category'],
                    'customer_type' => $lead['customer_type'],
                    'gstin' => isset($extra['gstin']) && $extra['gstin'] !== '' ? strtoupper((string)$extra['gstin']) : null,
                    'account_manager_id' => $lead['assigned_to'] ?: Auth::id(),
                    'customer_since' => today(),
                    'created_by' => Auth::id(),
                ]);
                if ($lead['address'] || $lead['city']) {
                    DB::insert('customer_addresses', [
                        'customer_id' => $cid, 'address_type' => 'billing', 'contact_name' => $lead['full_name'], 'phone' => $lead['mobile'],
                        'line1' => $lead['address'] ?: ($lead['city'] ?? ''), 'city' => $lead['city'], 'state' => $lead['state'],
                        'state_code' => state_code_from_name($lead['state']), 'country' => $lead['country'] ?: 'India', 'pincode' => $lead['pincode'], 'is_default' => 1,
                    ]);
                }
                $msg = 'Converted to customer ' . DB::val('SELECT customer_code FROM customers WHERE id = ?', [$cid]) . '.';
            }
            DB::update('leads', ['customer_id' => $cid, 'converted_at' => now()], 'id = ?', [$leadId]);
            DB::run('UPDATE lead_activities SET customer_id = ? WHERE lead_id = ? AND customer_id IS NULL', [$cid, $leadId]);
            DB::run('UPDATE followups SET customer_id = ? WHERE lead_id = ? AND customer_id IS NULL', [$cid, $leadId]);
            DB::run('UPDATE quotations SET customer_id = ? WHERE lead_id = ? AND customer_id IS NULL', [$cid, $leadId]);
            log_activity($leadId, $cid, 'conversion', $msg);
            audit('convert', 'lead', $leadId, null, ['customer_id' => $cid]);
            return $cid;
        });
    }

    /** Re-computes leads.next_followup_at from pending follow-ups. */
    public static function refreshNextFollowup(?int $leadId): void
    {
        if (!$leadId) {
            return;
        }
        $next = DB::val("SELECT MIN(scheduled_at) FROM followups WHERE lead_id = ? AND status = 'pending'", [$leadId]);
        DB::run('UPDATE leads SET next_followup_at = ? WHERE id = ?', [$next, $leadId]);
    }
}

final class DuplicateLeadException extends RuntimeException
{
    public function __construct(public array $matches)
    {
        parent::__construct('Possible duplicate lead found.');
    }
}
