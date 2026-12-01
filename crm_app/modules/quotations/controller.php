<?php
declare(strict_types=1);

final class QuotationsController extends Controller
{
    protected array $perm = ['quotations.view'];
    protected array $postOnly = ['save', 'calc', 'status', 'duplicate', 'delete', 'convert', 'email'];

    private const EDITABLE = ['draft', 'sent', 'viewed', 'negotiation', 'rejected', 'expired'];

    public function index(): void
    {
        [$s, $p] = Scope::quotations('q');
        $w = 'q.deleted_at IS NULL' . $s;
        $status = (string)input('status', '');
        if ($status === 'open') {
            $w .= " AND q.status IN ('draft','sent','viewed','negotiation','pending_approval','approved')";
        } elseif (isset(lists('quote_status')[$status])) {
            $w .= ' AND q.status = ?';
            $p[] = $status;
        }
        if ($q = input_str('q', 100)) {
            $like = '%' . str_replace(['%', '_'], ['\%', '\_'], $q) . '%';
            $w .= ' AND (q.quote_number LIKE ? OR q.bill_name LIKE ? OR q.bill_company LIKE ? OR q.bill_phone LIKE ? OR q.subject LIKE ?)';
            array_push($p, $like, $like, $like, $like, $like);
        }
        if ($u = input_int('assigned_to')) {
            $w .= ' AND q.assigned_to = ?';
            $p[] = $u;
        }
        if ($d = input_date('from')) {
            $w .= ' AND q.quote_date >= ?';
            $p[] = $d;
        }
        if ($d = input_date('to')) {
            $w .= ' AND q.quote_date <= ?';
            $p[] = $d;
        }
        $from = 'FROM quotations q LEFT JOIN users u ON u.id = q.assigned_to';
        $page = paginate("SELECT COUNT(*) $from WHERE $w", "SELECT q.*, u.name owner $from WHERE $w ORDER BY q.id DESC", $p);
        $sum = DB::row("SELECT COUNT(*) n, COALESCE(SUM(q.grand_total),0) total FROM quotations q WHERE $w", $p);
        [$s2, $p2] = Scope::quotations('q');
        $counts = DB::pairs('SELECT q.status, COUNT(*) FROM quotations q WHERE q.deleted_at IS NULL' . $s2 . ' GROUP BY q.status', $p2);
        $this->render('quotations/index', ['page' => $page, 'sum' => $sum, 'counts' => $counts, 'users' => sales_users()], ['title' => 'Quotations', 'active' => 'quotations']);
    }

    // ------------------------------------------------------------- builder
    public function create(): void
    {
        Auth::require('quotations.create');
        $q = [
            'quote_date' => today(), 'valid_until' => date('Y-m-d', strtotime('+' . (int)setting('quote_validity_days', '15') . ' days')),
            'terms' => setting('quote_terms', ''), 'payment_terms' => setting('quote_payment_terms', ''), 'delivery_terms' => setting('quote_delivery_terms', ''),
            'place_of_supply' => setting('company_state_code', '27'), 'overall_discount_type' => 'amount', 'overall_discount_value' => 0, 'assigned_to' => Auth::id(),
        ];
        if ($leadId = input_int('lead_id')) {
            $l = Scope::lead($leadId);
            $q += ['lead_id' => $leadId, 'customer_id' => $l['customer_id']];
            if ($l['customer_id']) {
                $q = array_merge($q, $this->billFromCustomer((int)$l['customer_id']));
            } else {
                $code = state_code_from_name($l['state']);
                $q = array_merge($q, [
                    'bill_name' => $l['full_name'], 'bill_company' => $l['company_name'] ?: $l['business_name'], 'bill_phone' => $l['mobile'], 'bill_email' => $l['email'],
                    'bill_address' => implode(', ', array_filter([$l['address'], $l['city'], $l['state'], $l['pincode']])), 'bill_state_code' => $code,
                    'place_of_supply' => $code ?: setting('company_state_code', '27'), 'subject' => $l['requirement'] ? str_limit($l['requirement'], 120) : null,
                ]);
            }
            $q['assigned_to'] = $l['assigned_to'] ?: Auth::id();
        } elseif ($cid = input_int('customer_id')) {
            Scope::customer($cid);
            $q = array_merge($q, ['customer_id' => $cid], $this->billFromCustomer($cid));
        }
        $this->builder($q, []);
    }

    private function billFromCustomer(int $cid): array
    {
        $c = DB::row('SELECT * FROM customers WHERE id = ?', [$cid]);
        $b = DB::row("SELECT * FROM customer_addresses WHERE customer_id = ? AND address_type = 'billing' ORDER BY is_default DESC, id LIMIT 1", [$cid]);
        $sh = DB::row("SELECT * FROM customer_addresses WHERE customer_id = ? AND address_type IN ('shipping','site') ORDER BY address_type = 'shipping' DESC, is_default DESC, id LIMIT 1", [$cid]);
        $fmt = fn(?array $a) => $a ? implode(', ', array_filter([$a['line1'], $a['line2'], $a['city'], $a['state'], $a['pincode']])) : null;
        $billState = $b['state_code'] ?? ($c['gstin'] ? substr($c['gstin'], 0, 2) : null);
        return [
            'bill_name' => $c['name'], 'bill_company' => $c['company_name'], 'bill_phone' => $c['mobile'], 'bill_email' => $c['email'], 'bill_gstin' => $c['gstin'],
            'bill_address' => $fmt($b), 'bill_state_code' => $billState, 'ship_address' => $fmt($sh),
            'place_of_supply' => ($sh['state_code'] ?? null) ?: ($billState ?: setting('company_state_code', '27')),
        ];
    }

    public function edit(): void
    {
        Auth::require('quotations.edit');
        $q = Scope::quotation($this->id());
        if (!in_array($q['status'], self::EDITABLE, true)) {
            flash('warning', 'Approved, pending-approval and converted quotations are locked. Use “Revise” to create a new version.');
            redirect(url('quotations/view', ['id' => $q['id']]));
        }
        $this->builder($q, DB::all('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY sort_order, id', [$q['id']]));
    }

    private function builder(array $q, array $items): void
    {
        $target = null;
        if (!empty($q['customer_id'])) {
            $target = ['type' => 'customer', 'id' => $q['customer_id'], 'label' => DB::val("SELECT CONCAT(customer_code, ' · ', name) FROM customers WHERE id = ?", [$q['customer_id']])];
        } elseif (!empty($q['lead_id'])) {
            $target = ['type' => 'lead', 'id' => $q['lead_id'], 'label' => DB::val("SELECT CONCAT(lead_code, ' · ', full_name) FROM leads WHERE id = ?", [$q['lead_id']])];
        }
        $this->render('quotations/form', [
            'q' => $q, 'items' => $items, 'target' => $target, 'users' => sales_users(),
            'chargeGst' => (float)setting('charges_gst_rate', '18'), 'companyState' => (string)setting('company_state_code', '27'),
            'roundOff' => setting('round_off_totals', '1') === '1',
        ], ['title' => empty($q['id']) ? 'New quotation' : 'Edit ' . $q['quote_number'], 'active' => 'quotations', 'scripts' => ['quotation.js']]);
    }

    /** Normalises posted item rows. */
    private function postedItems(): array
    {
        $out = [];
        foreach ((array)($_POST['items'] ?? []) as $it) {
            if (!is_array($it)) {
                continue;
            }
            $name = trim((string)($it['name'] ?? ''));
            if ($name === '' && empty($it['product_id']) && (float)($it['unit_price'] ?? 0) == 0.0) {
                continue;
            }
            $num = static fn($v) => is_numeric(str_replace([',', ' '], '', (string)$v)) ? (float)str_replace([',', ' '], '', (string)$v) : 0.0;
            $out[] = [
                'item_type' => in_array($it['item_type'] ?? '', ['product', 'charge', 'optional'], true) ? $it['item_type'] : 'product',
                'product_id' => !empty($it['product_id']) && ctype_digit((string)$it['product_id']) ? (int)$it['product_id'] : null,
                'name' => mb_substr($name, 0, 255),
                'description' => trim(mb_substr((string)($it['description'] ?? ''), 0, 4000)) ?: null,
                'sku' => trim(mb_substr((string)($it['sku'] ?? ''), 0, 60)) ?: null,
                'hsn_code' => trim(mb_substr((string)($it['hsn_code'] ?? ''), 0, 12)) ?: null,
                'unit' => trim(mb_substr((string)($it['unit'] ?? 'Nos'), 0, 20)) ?: 'Nos',
                'qty' => $num($it['qty'] ?? 1),
                'unit_price' => $num($it['unit_price'] ?? 0),
                'discount_type' => ($it['discount_type'] ?? 'percent') === 'amount' ? 'amount' : 'percent',
                'discount_value' => $num($it['discount_value'] ?? 0),
                'gst_rate' => $num($it['gst_rate'] ?? 0),
            ];
        }
        return $out;
    }

    private function calculatePosted(): array
    {
        $pos = str_pad((string)input('place_of_supply', setting('company_state_code', '27')), 2, '0', STR_PAD_LEFT);
        $supply = Gst::supplyType($pos);
        $odType = input('overall_discount_type') === 'percent' ? 'percent' : 'amount';
        $odValue = (float)(input_dec('overall_discount_value') ?? 0);
        $res = Gst::calculate($this->postedItems(), $supply, $odType, $odValue, setting('round_off_totals', '1') === '1');
        return [$res, $pos, $supply, $odType, $odValue];
    }

    /** Live server-side totals for the builder (the browser preview is never trusted). */
    public function calc(): void
    {
        [$res, $pos, $supply] = $this->calculatePosted();
        $flags = array_map(fn($x) => Pricing::describe($x), Pricing::exceptions($res['items']));
        json_response(['ok' => true, 'supply_type' => $supply, 'place_of_supply' => $pos, 'totals' => $res['totals'], 'lines' => array_map(fn($l) => ['taxable' => $l['taxable_amount'], 'tax' => $l['cgst_amount'] + $l['sgst_amount'] + $l['igst_amount'], 'total' => $l['line_total']], $res['items']), 'errors' => $res['errors'],
            'price_flags' => (object)$flags, 'can_approve' => Auth::can('quotations.approve')]);
    }

    /** The price to quote for a product, customer or lead and quantity (pricing rules), with the reason and limits. */
    public function price(): void
    {
        Auth::require('quotations.create', 'quotations.edit');
        $productId = input_int('product_id') ?: json_fail('Choose a product.');
        $qty = max(0.001, (float)(input_dec('qty') ?? 1));
        $buyer = Pricing::buyer(input_int('customer_id'), input_int('lead_id'));
        json_response(['ok' => true] + $this->attempt(fn() => Pricing::resolve($productId, $buyer, $qty, input_date('date'))));
    }

    public function save(): void
    {
        $id = input_int('id');
        Auth::require($id ? 'quotations.edit' : 'quotations.create');
        $old = $id ? Scope::quotation($id) : null;
        if ($old && !in_array($old['status'], self::EDITABLE, true)) {
            json_fail('This quotation is locked (' . lists('quote_status')[$old['status']] . '). Use Revise to create a new version.');
        }
        [$res, $pos, $supply, $odType, $odValue] = $this->calculatePosted();
        $v = new Validator();
        $billName = input_str('bill_name', 150);
        $v->required('bill_name', $billName, 'Customer name')->email('bill_email', input_str('bill_email', 150))->gstin('bill_gstin', input_str('bill_gstin', 15));
        $quoteDate = input_date('quote_date') ?? today();
        $validUntil = input_date('valid_until');
        if (!$validUntil || $validUntil < $quoteDate) {
            $v->add('valid_until', 'Validity must be on or after the quotation date.');
        }
        if (!isset(indian_states()[$pos])) {
            $v->add('place_of_supply', 'Choose the place of supply (state).');
        }
        $billable = array_filter($res['items'], fn($i) => $i['item_type'] !== 'optional');
        if (!$billable) {
            $v->add('items', 'Add at least one product or charge.');
        }
        foreach ($res['errors'] as $err) {
            $v->add('items', $err);
        }
        $gstin = ($g = input_str('bill_gstin', 15)) ? strtoupper($g) : null;
        if ($gstin && substr($gstin, 0, 2) !== str_pad((string)input('bill_state_code', ''), 2, '0', STR_PAD_LEFT) && input('bill_state_code')) {
            $v->add('bill_state_code', 'Billing state does not match the GSTIN.');
        }
        $v->failIfErrors();

        $leadId = input_int('lead_id');
        $customerId = input_int('customer_id');
        if ($leadId) {
            $lead = Scope::lead($leadId);
            $customerId = $customerId ?: ($lead['customer_id'] ? (int)$lead['customer_id'] : null);
        }
        if ($customerId) {
            $cust = Scope::customer($customerId);
            if (!$old && empty($cust['is_active'])) {
                json_fail('This customer is deactivated. Reactivate the customer before starting a new quotation.', ['target' => 'Deactivated customer']);
            }
        }
        if (!$leadId && !$customerId) {
            json_fail('Select the customer or lead this quotation is for.', ['target' => 'Required']);
        }

        $header = [
            'lead_id' => $leadId, 'customer_id' => $customerId, 'subject' => input_str('subject', 200), 'quote_date' => $quoteDate, 'valid_until' => $validUntil,
            'bill_name' => $billName, 'bill_company' => input_str('bill_company', 150), 'bill_address' => input_str('bill_address', 1000),
            'bill_state_code' => input_str('bill_state_code', 2), 'bill_gstin' => $gstin, 'bill_phone' => input_str('bill_phone', 20), 'bill_email' => input_str('bill_email', 150),
            'ship_address' => input_str('ship_address', 1000), 'place_of_supply' => $pos, 'supply_type' => $supply,
            'overall_discount_type' => $odType, 'overall_discount_value' => $odValue,
            'terms' => input_str('terms', 8000), 'payment_terms' => input_str('payment_terms', 2000), 'delivery_terms' => input_str('delivery_terms', 2000),
            'customer_notes' => input_str('customer_notes', 4000), 'internal_notes' => input_str('internal_notes', 4000),
            'assigned_to' => Auth::can('leads.assign') ? (input_int('assigned_to') ?: Auth::id()) : ($old['assigned_to'] ?? Auth::id()),
        ] + $res['totals'];

        // Prices outside a product's minimum/maximum need approval: a salesperson's quotation goes to
        // "pending approval"; someone who may approve it approves it by saving (recorded in the audit log).
        $exceptions = Pricing::exceptions($res['items']);
        $header['price_flags'] = $exceptions ? json_encode(array_values($exceptions), JSON_UNESCAPED_UNICODE) : null;
        $needsApproval = $exceptions && !Auth::can('quotations.approve');
        if ($needsApproval) {
            $header['status'] = 'pending_approval';
        }

        $qid = DB::tx(function () use ($id, $old, $header, $res, $exceptions, $needsApproval) {
            if ($id) {
                [$o, $n] = diff_values($old, $header);
                DB::update('quotations', $header, 'id = ?', [$id]);
                DB::run('DELETE FROM quotation_items WHERE quotation_id = ?', [$id]);
                if ((float)$old['grand_total'] !== (float)$header['grand_total']) {
                    audit('update', 'quotation', $id, ['grand_total' => $old['grand_total']], ['grand_total' => $header['grand_total']]);
                }
            } else {
                $header['quote_number'] = Numbering::next('quotation', $header['quote_date']);
                $header['status'] ??= 'draft';
                $header['created_by'] = Auth::id();
                $id = DB::insert('quotations', $header);
            }
            foreach ($res['items'] as $i => $it) {
                $row = array_intersect_key($it, array_flip(['item_type', 'product_id', 'name', 'description', 'sku', 'hsn_code', 'unit', 'qty', 'unit_price', 'discount_type', 'discount_value', 'gross_amount', 'discount_amount', 'taxable_amount', 'gst_rate', 'cgst_amount', 'sgst_amount', 'igst_amount', 'line_total']));
                $row['quotation_id'] = $id;
                $row['sort_order'] = $i;
                DB::insert('quotation_items', $row);
            }
            $number = $old['quote_number'] ?? $header['quote_number'];
            log_activity($header['lead_id'], $header['customer_id'], 'quotation', ($old ? 'Quotation ' . $number . ' updated' : 'Quotation ' . $number . ' created') . ' – ' . inr($header['grand_total']) . '.');
            if (!$old) {
                Notifier::send(array_diff(Notifier::usersWith('quotations.approve'), [Auth::id()]), 'quotation_new', 'New quotation ' . $number, $header['bill_name'] . ' · ' . inr($header['grand_total']) . ' by ' . Auth::user()['name'], Notifier::link('quotations/view', ['id' => $id]));
            }
            if ($needsApproval) {
                $what = implode('; ', array_map(fn($x) => Pricing::describe($x), $exceptions));
                Notifier::send(array_diff(Notifier::usersWith('quotations.approve'), [Auth::id()]), 'quotation_approval', 'Price approval needed: ' . $number, $what, Notifier::link('quotations/view', ['id' => $id]));
                log_activity($header['lead_id'], $header['customer_id'], 'quotation', 'Quotation ' . $number . ' sent for price approval – ' . $what . '.');
            } elseif ($exceptions) {
                audit('price_exception_approved', 'quotation', $id, null, ['lines' => array_values($exceptions)]);
            }
            return $id;
        });
        if ($needsApproval) {
            flash('warning', 'Quotation saved and sent to a manager for approval: a price is outside the allowed range.');
            json_ok('', ['redirect' => url('quotations/view', ['id' => $qid])]);
        }
        if (input('then') === 'send') {
            $this->transition($qid, 'send');
        }
        flash('success', 'Quotation saved.' . (input('then') === 'send' ? ' Marked as sent.' : ''));
        json_ok('', ['redirect' => url('quotations/view', ['id' => $qid])]);
    }

    // ---------------------------------------------------------------- view
    public function view(): void
    {
        $q = Scope::quotation($this->id());
        $items = DB::all('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY sort_order, id', [$q['id']]);
        $history = DB::all("SELECT a.*, u.name user_name FROM lead_activities a LEFT JOIN users u ON u.id = a.user_id WHERE a.activity_type = 'quotation' AND a.description LIKE ? ORDER BY a.id DESC LIMIT 50", ['%' . $q['quote_number'] . '%']);
        $meta = DB::row('SELECT cu.name creator, au.name approver, ou.name owner FROM quotations q LEFT JOIN users cu ON cu.id = q.created_by LEFT JOIN users au ON au.id = q.approved_by LEFT JOIN users ou ON ou.id = q.assigned_to WHERE q.id = ?', [$q['id']]);
        $order = $q['converted_order_id'] ? DB::row('SELECT id, order_number, status FROM orders WHERE id = ?', [$q['converted_order_id']]) : null;
        $this->render('quotations/view', ['q' => $q, 'items' => $items, 'history' => $history, 'meta' => $meta, 'order' => $order, 'editable' => in_array($q['status'], self::EDITABLE, true)], ['title' => $q['quote_number'], 'active' => 'quotations']);
    }

    public function pdf(): void
    {
        $q = Scope::quotation($this->id());
        $this->document('quotations/document', self::documentData($q) + ['title' => 'Quotation ' . $q['quote_number'], 'filename' => 'Quotation-' . $q['quote_number']]);
    }

    public static function documentData(array $q): array
    {
        $items = DB::all('SELECT qi.*, (SELECT file_path FROM product_images i WHERE i.product_id = qi.product_id ORDER BY i.is_primary DESC, i.id LIMIT 1) image, p.specifications, p.warranty_months
            FROM quotation_items qi LEFT JOIN products p ON p.id = qi.product_id WHERE qi.quotation_id = ? ORDER BY qi.sort_order, qi.id', [$q['id']]);
        $owner = $q['assigned_to'] ? DB::row('SELECT name, phone, email FROM users WHERE id = ?', [$q['assigned_to']]) : null;
        return ['q' => $q, 'items' => $items, 'owner' => $owner, 'summary' => Gst::rateSummary($items)];
    }

    // -------------------------------------------------------------- status
    /** Applies a status transition with permission and state checks. */
    private function transition(int $id, string $action, string $reason = ''): string
    {
        $q = Scope::quotation($id);
        $allowed = [
            'send' => [['draft', 'negotiation', 'rejected', 'expired', 'sent', 'viewed'], 'sent', 'quotations.edit'],
            'negotiation' => [['sent', 'viewed'], 'negotiation', 'quotations.edit'],
            'request_approval' => [['draft', 'sent', 'viewed', 'negotiation'], 'pending_approval', 'quotations.edit'],
            'approve' => [['draft', 'sent', 'viewed', 'negotiation', 'pending_approval'], 'approved', 'quotations.approve'],
            'reject' => [['draft', 'sent', 'viewed', 'negotiation', 'pending_approval', 'approved'], 'rejected', 'quotations.edit'],
            'reopen' => [['rejected', 'expired', 'pending_approval', 'approved'], 'draft', 'quotations.edit'],
        ];
        if (!isset($allowed[$action])) {
            json_fail('Unknown action.');
        }
        [$from, $to, $perm] = $allowed[$action];
        Auth::require($perm);
        if (!in_array($q['status'], $from, true)) {
            json_fail('This action is not available while the quotation is ' . lists('quote_status')[$q['status']] . '.');
        }
        if ($action === 'approve' && $q['valid_until'] < today()) {
            json_fail('The quotation has expired. Edit it and extend the validity date before approving.');
        }
        if ($action === 'reject' && trim($reason) === '') {
            json_fail('Give a reason for rejecting.');
        }
        $u = ['status' => $to];
        if ($to === 'sent') {
            $u['sent_at'] = now();
            $u['share_token'] = $q['share_token'] ?: bin2hex(random_bytes(20));
        }
        if ($to === 'approved') {
            $u['approved_by'] = Auth::id();
            $u['approved_at'] = now();
        }
        if ($to === 'rejected') {
            $u['rejected_reason'] = mb_substr($reason, 0, 255);
        }
        if ($action === 'reopen') {
            $u += ['approved_by' => null, 'approved_at' => null];
        }
        DB::update('quotations', $u, 'id = ?', [$id]);
        $label = lists('quote_status')[$to];
        log_activity($q['lead_id'] ? (int)$q['lead_id'] : null, $q['customer_id'] ? (int)$q['customer_id'] : null, 'quotation', 'Quotation ' . $q['quote_number'] . ' → ' . $label . ($reason ? ' – ' . $reason : '') . '.');
        if ($action === 'send') {
            LeadService::advanceTo($q['lead_id'] ? (int)$q['lead_id'] : null, 'quotation_sent', 'Quotation ' . $q['quote_number'] . ' sent');
            WaAutomation::fire('quotation_sent', ['quotation_id' => $id]);
        } elseif ($action === 'negotiation') {
            LeadService::advanceTo($q['lead_id'] ? (int)$q['lead_id'] : null, 'negotiation', 'Quotation under negotiation');
        }
        $link = Notifier::link('quotations/view', ['id' => $id]);
        if ($action === 'request_approval') {
            Notifier::send(array_diff(Notifier::usersWith('quotations.approve'), [Auth::id()]), 'quotation_approval', 'Approval requested: ' . $q['quote_number'], $q['bill_name'] . ' · ' . inr($q['grand_total']) . ($reason ? ' – ' . $reason : ''), $link);
        }
        if ($action === 'approve') {
            Notifier::send(array_diff(array_filter([(int)$q['assigned_to'], (int)$q['created_by']]), [Auth::id()]), 'quotation_approved', 'Quotation approved: ' . $q['quote_number'], 'Approved by ' . Auth::user()['name'] . '. It can now be converted to an order.', $link);
        }
        return $label;
    }

    public function status(): void
    {
        $label = $this->transition($this->id(), (string)input('action', ''), (string)input_str('reason', 255));
        json_ok('Quotation marked ' . $label . '.', ['reload' => true]);
    }

    /** Creates a new editable version (revision) from any quotation. */
    public function duplicate(): void
    {
        Auth::require('quotations.create');
        $q = Scope::quotation($this->id());
        $newId = DB::tx(function () use ($q) {
            $copy = $q;
            unset($copy['id'], $copy['created_at'], $copy['updated_at'], $copy['deleted_at']);
            $copy = array_merge($copy, [
                'quote_number' => Numbering::next('quotation'), 'quote_date' => today(), 'valid_until' => date('Y-m-d', strtotime('+' . (int)setting('quote_validity_days', '15') . ' days')),
                'status' => 'draft', 'share_token' => null, 'view_count' => 0, 'first_viewed_at' => null, 'last_viewed_at' => null, 'sent_at' => null,
                'approved_by' => null, 'approved_at' => null, 'rejected_reason' => null, 'converted_order_id' => null, 'created_by' => Auth::id(),
                'internal_notes' => trim('Revision of ' . $q['quote_number'] . "\n" . (string)$q['internal_notes']),
            ]);
            $nid = DB::insert('quotations', $copy);
            foreach (DB::all('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY sort_order, id', [$q['id']]) as $it) {
                unset($it['id']);
                $it['quotation_id'] = $nid;
                DB::insert('quotation_items', $it);
            }
            log_activity($q['lead_id'] ? (int)$q['lead_id'] : null, $q['customer_id'] ? (int)$q['customer_id'] : null, 'quotation', 'Quotation ' . $copy['quote_number'] . ' created as a revision of ' . $q['quote_number'] . '.');
            return $nid;
        });
        flash('success', 'Revision created as a new draft.');
        json_ok('', ['redirect' => url('quotations/edit', ['id' => $newId])]);
    }

    public function delete(): void
    {
        Auth::require('quotations.delete');
        $q = Scope::quotation($this->id());
        if ($q['status'] !== 'draft') {
            json_fail('Only draft quotations can be deleted. Mark sent quotations as Rejected instead.');
        }
        DB::run('UPDATE quotations SET deleted_at = NOW() WHERE id = ?', [$q['id']]);
        audit('delete', 'quotation', (int)$q['id'], ['quote_number' => $q['quote_number'], 'grand_total' => $q['grand_total']], null);
        flash('success', 'Draft deleted.');
        json_ok('', ['redirect' => url('quotations')]);
    }

    public function convert(): void
    {
        Auth::require('orders.create');
        $q = Scope::quotation($this->id());
        $res = $this->attempt(fn() => OrderService::createFromQuotation((int)$q['id'], [
            'expected_delivery_date' => input_date('expected_delivery_date'),
            'advance_required' => (bool)input('advance_required'),
            'notes' => input_str('notes', 2000),
        ]));
        flash('success', 'Order ' . $res['number'] . ' created. Agreed prices and taxes are locked in.');
        json_ok('', ['redirect' => url('orders/view', ['id' => $res['id']]), 'warnings' => $res['warnings'] ? ['Stock to procure: ' . implode('; ', $res['warnings'])] : []]);
    }

    public function convert_form(): void
    {
        Auth::require('orders.create');
        $q = Scope::quotation($this->id());
        $this->modal('quotations/_convert', ['q' => $q]);
    }

    public function email_form(): void
    {
        Auth::require('quotations.edit');
        $this->modal('quotations/_email', ['q' => Scope::quotation($this->id())]);
    }

    public function email(): void
    {
        Auth::require('quotations.edit');
        $q = Scope::quotation($this->id());
        $to = input_str('to', 150) ?? $q['bill_email'];
        if (!$to || !filter_var($to, FILTER_VALIDATE_EMAIL)) {
            json_fail('Enter a valid e-mail address.', ['to' => 'Enter a valid e-mail address.']);
        }
        if (!$q['share_token']) {
            $q['share_token'] = bin2hex(random_bytes(20));
            DB::update('quotations', ['share_token' => $q['share_token']], 'id = ?', [$q['id']]);
        }
        $link = absolute_url('share/quote', ['t' => $q['share_token']]);
        try {
            Mailer::send($to, 'Quotation ' . $q['quote_number'] . ' from ' . setting('company_name', ''),
                '<p>Dear ' . e($q['bill_name']) . ',</p><p>Thank you for your interest. Please find our quotation <strong>' . e($q['quote_number']) . '</strong> for <strong>' . e(inr($q['grand_total'])) . '</strong>, valid until ' . e(fdate($q['valid_until'])) . '.</p>'
                . '<p><a href="' . e($link) . '" style="display:inline-block;background:#292720;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">View quotation</a></p>'
                . (input_str('message', 2000) ? '<p>' . nl2br(e(input_str('message', 2000))) . '</p>' : '') . '<p>Regards,<br>' . e(Auth::user()['name']) . '<br>' . e(setting('company_name', '')) . '</p>');
        } catch (Throwable $e) {
            json_fail('E-mail could not be sent: ' . $e->getMessage());
        }
        log_activity($q['lead_id'] ? (int)$q['lead_id'] : null, $q['customer_id'] ? (int)$q['customer_id'] : null, 'quotation', 'Quotation ' . $q['quote_number'] . ' e-mailed to ' . $to . '.');
        if (in_array($q['status'], ['draft'], true)) {
            $this->transition((int)$q['id'], 'send');
        }
        json_ok('Quotation e-mailed to ' . $to . '.', ['reload' => true]);
    }
}
