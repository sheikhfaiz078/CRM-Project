<?php
declare(strict_types=1);

final class CustomersController extends Controller
{
    protected array $perm = ['customers.view'];
    protected array $postOnly = ['save', 'delete', 'address_save', 'address_delete', 'toggle'];

    /** Column names recognised by the customer import (matched loosely, like the lead import). */
    private const IMPORT_FIELDS = [
        'name' => ['name', 'customer name', 'full name', 'contact name'],
        'company_name' => ['company', 'company name', 'organisation', 'organization', 'business name'],
        'mobile' => ['mobile', 'mobile number', 'phone', 'phone number', 'whatsapp'],
        'alt_mobile' => ['alternate mobile', 'alt mobile', 'phone 2'],
        'email' => ['email', 'email address', 'e-mail'],
        'customer_type' => ['customer type', 'type'],
        'customer_category' => ['customer category', 'category'],
        'business_category' => ['business category'],
        'gstin' => ['gstin', 'gst number', 'gst no'],
        'pan' => ['pan', 'pan number'],
        'address' => ['address', 'address line 1', 'billing address'],
        'address2' => ['address line 2'],
        'city' => ['city'],
        'state' => ['state', 'state code'],
        'pincode' => ['pincode', 'pin code', 'zip', 'postal code'],
        'manager_email' => ['account manager email', 'account manager', 'owner email'],
        'notes' => ['notes', 'remarks'],
    ];

    private function filters(): array
    {
        $w = ['c.deleted_at IS NULL'];
        $p = [];
        [$s, $sp] = Scope::customers('c');
        if ($s) {
            $w[] = substr($s, 5);
            $p = array_merge($p, $sp);
        }
        if ($q = input_str('q', 100)) {
            $like = '%' . str_replace(['%', '_'], ['\%', '\_'], $q) . '%';
            $w[] = '(c.name LIKE ? OR c.company_name LIKE ? OR c.email LIKE ? OR c.customer_code LIKE ? OR c.mobile LIKE ? OR c.mobile_norm LIKE ? OR c.gstin LIKE ?)';
            array_push($p, $like, $like, $like, $like, $like, '%' . (normalize_mobile($q) ?: '~') . '%', $like);
        }
        if ($v = input_str('customer_category', 40)) {
            $w[] = 'c.customer_category = ?';
            $p[] = $v;
        }
        if ($v = input_in('customer_type', ['B2B', 'B2C'])) {
            $w[] = 'c.customer_type = ?';
            $p[] = $v;
        }
        if ($v = input_int('account_manager_id')) {
            $w[] = 'c.account_manager_id = ?';
            $p[] = $v;
        }
        if (($st = input_in('status', ['active', 'inactive'])) !== null) {
            $w[] = 'c.is_active = ?';
            $p[] = $st === 'active' ? 1 : 0;
        }
        if (input('outstanding') === '1') {
            $w[] = "EXISTS (SELECT 1 FROM orders ox WHERE ox.customer_id = c.id AND ox.status <> 'cancelled' AND ox.balance_due > 0)";
        }
        if ($v = input_str('city', 80)) {
            $w[] = 'EXISTS (SELECT 1 FROM customer_addresses ca WHERE ca.customer_id = c.id AND ca.city = ?)';
            $p[] = $v;
        }
        return [implode(' AND ', $w), $p];
    }

    public function index(): void
    {
        [$w, $p] = $this->filters();
        $select = "SELECT c.*, u.name manager,
              (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id AND o.status <> 'cancelled') orders_count,
              (SELECT COALESCE(SUM(o.grand_total),0) FROM orders o WHERE o.customer_id = c.id AND o.status <> 'cancelled') purchase_value,
              (SELECT COALESCE(SUM(o.balance_due),0) FROM orders o WHERE o.customer_id = c.id AND o.status <> 'cancelled') outstanding,
              (SELECT ca.city FROM customer_addresses ca WHERE ca.customer_id = c.id ORDER BY ca.is_default DESC, ca.id LIMIT 1) city
            FROM customers c LEFT JOIN users u ON u.id = c.account_manager_id WHERE $w";
        $sort = ['name' => 'c.name', 'created' => 'c.created_at', 'value' => 'purchase_value', 'outstanding' => 'outstanding'][input('sort', 'created')] ?? 'c.created_at';
        $dir = input('dir') === 'asc' ? 'ASC' : 'DESC';
        $page = paginate("SELECT COUNT(*) FROM customers c WHERE $w", "$select ORDER BY $sort $dir, c.id DESC", $p);
        $this->render('customers/index', ['page' => $page, 'users' => sales_users()], ['title' => 'Customers', 'active' => 'customers']);
    }

    public function export(): void
    {
        Auth::require('customers.export');
        [$w, $p] = $this->filters();
        $rows = DB::run("SELECT c.customer_code, c.name, c.company_name, c.mobile, c.alt_mobile, c.email, c.customer_type, c.customer_category, c.business_category, c.gstin, c.pan,
                (SELECT CONCAT_WS(', ', ca.line1, ca.line2, ca.city, ca.state, ca.pincode) FROM customer_addresses ca WHERE ca.customer_id = c.id AND ca.address_type = 'billing' ORDER BY ca.is_default DESC LIMIT 1) billing,
                (SELECT CONCAT_WS(', ', ca.line1, ca.line2, ca.city, ca.state, ca.pincode) FROM customer_addresses ca WHERE ca.customer_id = c.id AND ca.address_type = 'shipping' ORDER BY ca.is_default DESC LIMIT 1) shipping,
                u.name manager, c.customer_since,
                (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id AND o.status <> 'cancelled') orders,
                (SELECT COALESCE(SUM(o.grand_total),0) FROM orders o WHERE o.customer_id = c.id AND o.status <> 'cancelled') value,
                (SELECT COALESCE(SUM(o.balance_due),0) FROM orders o WHERE o.customer_id = c.id AND o.status <> 'cancelled') outstanding
            FROM customers c LEFT JOIN users u ON u.id = c.account_manager_id WHERE $w ORDER BY c.id DESC LIMIT 50000", $p);
        audit('export', 'customers', null);
        $gen = (function () use ($rows) { while ($r = $rows->fetch()) { yield $r; } })();
        Spreadsheet::download('customers', ['Customer ID', 'Name', 'Company', 'Mobile', 'Alternate Mobile', 'Email', 'Type', 'Category', 'Business Category', 'GSTIN', 'PAN', 'Billing Address', 'Shipping Address', 'Account Manager', 'Customer Since', 'Orders', 'Purchase Value', 'Outstanding'], $gen, input('format') === 'xlsx' ? 'xlsx' : 'csv');
    }

    public function create(): void
    {
        Auth::require('customers.create');
        $this->form(['customer_type' => 'B2B', 'account_manager_id' => Auth::id(), 'customer_since' => today()], [], []);
    }

    public function edit(): void
    {
        Auth::require('customers.edit');
        $c = Scope::customer($this->id());
        $bill = DB::row("SELECT * FROM customer_addresses WHERE customer_id = ? AND address_type = 'billing' ORDER BY is_default DESC, id LIMIT 1", [$c['id']]) ?? [];
        $ship = DB::row("SELECT * FROM customer_addresses WHERE customer_id = ? AND address_type = 'shipping' ORDER BY is_default DESC, id LIMIT 1", [$c['id']]) ?? [];
        $this->form($c, $bill, $ship);
    }

    private function form(array $c, array $bill, array $ship): void
    {
        $this->render('customers/form', ['c' => $c, 'bill' => $bill, 'ship' => $ship, 'users' => sales_users()], ['title' => empty($c['id']) ? 'New customer' : 'Edit ' . $c['customer_code'], 'active' => 'customers']);
    }

    private function addressFrom(string $prefix): ?array
    {
        $line1 = input_str($prefix . '_line1', 255);
        if (!$line1) {
            return null;
        }
        $code = input_str($prefix . '_state_code', 2);
        return [
            'contact_name' => input_str($prefix . '_contact', 120), 'phone' => input_str($prefix . '_phone', 20), 'line1' => $line1, 'line2' => input_str($prefix . '_line2', 255),
            'city' => input_str($prefix . '_city', 80), 'state_code' => $code, 'state' => $code ? state_name($code) : null,
            'country' => input_str($prefix . '_country', 60) ?? 'India', 'pincode' => input_str($prefix . '_pincode', 10),
        ];
    }

    public function save(): void
    {
        $id = input_int('id');
        Auth::require($id ? 'customers.edit' : 'customers.create');
        $v = new Validator();
        $d = [
            'name' => input_str('name', 150), 'company_name' => input_str('company_name', 150), 'mobile' => input_str('mobile', 20), 'alt_mobile' => input_str('alt_mobile', 20),
            'email' => ($e = input_str('email', 150)) ? strtolower($e) : null, 'customer_category' => input_str('customer_category', 40), 'business_category' => input_str('business_category', 80),
            'customer_type' => input_in('customer_type', ['B2B', 'B2C'], 'B2B'), 'gstin' => ($g = input_str('gstin', 15)) ? strtoupper($g) : null, 'pan' => ($pn = input_str('pan', 10)) ? strtoupper($pn) : null,
            'account_manager_id' => input_int('account_manager_id'), 'customer_since' => input_date('customer_since'), 'notes' => input_str('notes', 4000),
        ];
        $v->required('name', $d['name'], 'Customer name')->required('mobile', $d['mobile'], 'Mobile')->mobile('mobile', $d['mobile'])->email('email', $d['email'])->gstin('gstin', $d['gstin'])->pan('pan', $d['pan']);
        $bill = $this->addressFrom('bill');
        $ship = input('same_as_billing') ? $bill : $this->addressFrom('ship');
        if ($d['gstin'] && $bill && $bill['state_code'] && substr($d['gstin'], 0, 2) !== str_pad((string)$bill['state_code'], 2, '0', STR_PAD_LEFT)) {
            $v->add('bill_state_code', 'Billing state does not match the GSTIN state code (' . substr($d['gstin'], 0, 2) . ').');
        }
        $v->failIfErrors();
        $d['mobile_norm'] = normalize_mobile($d['mobile']);
        $dupe = DB::val('SELECT customer_code FROM customers WHERE mobile_norm = ? AND deleted_at IS NULL' . ($id ? ' AND id <> ?' : ''), $id ? [$d['mobile_norm'], $id] : [$d['mobile_norm']]);
        if ($dupe && !input('confirm_duplicate')) {
            json_response(['ok' => false, 'duplicate' => true, 'matches' => [['type' => 'customer', 'code' => $dupe, 'name' => 'Existing customer', 'status' => 'Customer']], 'message' => 'Another customer already uses this mobile number.'], 409);
        }
        $id = DB::tx(function () use ($id, $d, $bill, $ship) {
            if ($id) {
                $old = Scope::customer($id);
                [$o, $n] = diff_values($old, $d);
                DB::update('customers', $d, 'id = ?', [$id]);
                if ($n) {
                    log_activity(null, $id, 'updated', 'Customer profile updated: ' . implode(', ', array_map(fn($k) => str_replace('_', ' ', $k), array_keys($n))) . '.', ['old' => $o, 'new' => $n]);
                }
            } else {
                $d['customer_code'] = Numbering::next('customer');
                $d['created_by'] = Auth::id();
                $d['customer_since'] = $d['customer_since'] ?: today();
                $id = DB::insert('customers', $d);
                log_activity(null, $id, 'created', 'Customer created by ' . Auth::user()['name'] . '.');
            }
            foreach (['billing' => $bill, 'shipping' => $ship] as $type => $addr) {
                if (!$addr) {
                    continue;
                }
                $existing = DB::val('SELECT id FROM customer_addresses WHERE customer_id = ? AND address_type = ? ORDER BY is_default DESC, id LIMIT 1', [$id, $type]);
                if ($existing) {
                    DB::update('customer_addresses', $addr, 'id = ?', [$existing]);
                } else {
                    DB::insert('customer_addresses', $addr + ['customer_id' => $id, 'address_type' => $type, 'is_default' => 1]);
                }
            }
            return $id;
        });
        flash('success', 'Customer saved.');
        json_ok('', ['redirect' => url('customers/view', ['id' => $id])]);
    }

    public function view(): void
    {
        $c = Scope::customer($this->id());
        $id = (int)$c['id'];
        $c['manager'] = $c['account_manager_id'] ? DB::val('SELECT name FROM users WHERE id = ?', [$c['account_manager_id']]) : null;
        $stats = DB::row("SELECT COUNT(*) orders, COALESCE(SUM(grand_total),0) value, COALESCE(SUM(amount_paid),0) paid, COALESCE(SUM(balance_due),0) outstanding FROM orders WHERE customer_id = ? AND status <> 'cancelled'", [$id]);
        $data = [
            'c' => $c,
            'stats' => $stats,
            'addresses' => DB::all('SELECT * FROM customer_addresses WHERE customer_id = ? ORDER BY address_type, is_default DESC, id', [$id]),
            'orders' => DB::all('SELECT id, order_number, order_date, grand_total, amount_paid, balance_due, status FROM orders WHERE customer_id = ? ORDER BY id DESC', [$id]),
            'quotes' => DB::all('SELECT id, quote_number, quote_date, grand_total, status FROM quotations WHERE customer_id = ? AND deleted_at IS NULL ORDER BY id DESC', [$id]),
            'invoices' => DB::all('SELECT id, invoice_number, invoice_date, due_date, grand_total, amount_paid, balance_due, status FROM invoices WHERE customer_id = ? ORDER BY id DESC', [$id]),
            'payments' => DB::all("SELECT p.*, o.order_number FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.customer_id = ? ORDER BY p.payment_date DESC, p.id DESC", [$id]),
            'items' => DB::all("SELECT oi.name, oi.sku, SUM(oi.qty) qty, SUM(oi.taxable_amount) value, MAX(o.order_date) last_date FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.customer_id = ? AND o.status <> 'cancelled' AND oi.item_type = 'product' GROUP BY oi.name, oi.sku ORDER BY last_date DESC", [$id]),
            'services' => DB::all("SELECT 'service' kind, sr.id, sr.request_number ref, sr.request_type type, sr.status, sr.created_at, sr.description info FROM service_requests sr WHERE sr.customer_id = ?
                                   UNION ALL SELECT 'installation', i.id, o.order_number, 'installation', i.status, i.created_at, i.technician_notes FROM installations i JOIN orders o ON o.id = i.order_id WHERE i.customer_id = ? ORDER BY created_at DESC", [$id, $id]),
            'followups' => DB::all('SELECT f.*, u.name assignee FROM followups f LEFT JOIN users u ON u.id = f.assigned_to WHERE f.customer_id = ? ORDER BY f.status = "pending" DESC, f.scheduled_at DESC', [$id]),
            'activities' => DB::all('SELECT a.*, u.name user_name FROM lead_activities a LEFT JOIN users u ON u.id = a.user_id WHERE a.customer_id = ? OR a.lead_id IN (SELECT id FROM leads WHERE customer_id = ?) ORDER BY a.id DESC LIMIT 200', [$id, $id]),
            'messages' => DB::all('SELECT m.*, u.name sender FROM whatsapp_messages m LEFT JOIN users u ON u.id = m.sent_by WHERE m.customer_id = ? ORDER BY m.id DESC LIMIT 50', [$id]),
            'attachments' => DB::all("SELECT a.*, u.name uploader FROM attachments a LEFT JOIN users u ON u.id = a.uploaded_by WHERE a.entity_type = 'customer' AND a.entity_id = ? ORDER BY a.id DESC", [$id]),
            'leads' => DB::all('SELECT l.id, l.lead_code, l.created_at, s.name status FROM leads l JOIN lead_statuses s ON s.id = l.status_id WHERE l.customer_id = ? AND l.deleted_at IS NULL', [$id]),
        ];
        $this->render('customers/view', $data, ['title' => $c['name'], 'active' => 'customers']);
    }

    public function delete(): void
    {
        Auth::require('customers.delete');
        $c = Scope::customer($this->id());
        if (DB::val('SELECT 1 FROM orders WHERE customer_id = ? LIMIT 1', [$c['id']])) {
            json_fail('This customer has orders and cannot be deleted. Financial history must be kept.');
        }
        DB::run('UPDATE customers SET deleted_at = NOW(), is_active = 0 WHERE id = ?', [$c['id']]);
        audit('delete', 'customer', (int)$c['id'], ['customer_code' => $c['customer_code'], 'name' => $c['name']], null);
        flash('success', 'Customer deleted.');
        json_ok('', ['redirect' => url('customers')]);
    }

    public function address_form(): void
    {
        Auth::require('customers.edit');
        $c = Scope::customer((int)input_int('customer_id'));
        $a = ($aid = input_int('id')) ? (DB::row('SELECT * FROM customer_addresses WHERE id = ? AND customer_id = ?', [$aid, $c['id']]) ?? abort(404)) : ['address_type' => 'site', 'country' => 'India'];
        $this->modal('customers/_address', ['c' => $c, 'a' => $a]);
    }

    public function address_save(): void
    {
        Auth::require('customers.edit');
        $c = Scope::customer((int)input_int('customer_id'));
        $v = new Validator();
        $line1 = input_str('line1', 255);
        $v->required('line1', $line1, 'Address line 1')->failIfErrors();
        $code = input_str('state_code', 2);
        $row = [
            'address_type' => input_in('address_type', ['billing', 'shipping', 'site'], 'site'), 'contact_name' => input_str('contact_name', 120), 'phone' => input_str('phone', 20),
            'line1' => $line1, 'line2' => input_str('line2', 255), 'city' => input_str('city', 80), 'state_code' => $code, 'state' => $code ? state_name($code) : null,
            'country' => input_str('country', 60) ?? 'India', 'pincode' => input_str('pincode', 10), 'is_default' => input('is_default') ? 1 : 0,
        ];
        DB::tx(function () use ($c, $row) {
            if ($row['is_default']) {
                DB::run('UPDATE customer_addresses SET is_default = 0 WHERE customer_id = ? AND address_type = ?', [$c['id'], $row['address_type']]);
            }
            if ($aid = input_int('id')) {
                DB::update('customer_addresses', $row, 'id = ? AND customer_id = ?', [$aid, $c['id']]);
            } else {
                DB::insert('customer_addresses', $row + ['customer_id' => $c['id']]);
            }
        });
        json_ok('Address saved.', ['reload' => true]);
    }

    public function address_delete(): void
    {
        Auth::require('customers.edit');
        $a = DB::row('SELECT * FROM customer_addresses WHERE id = ?', [$this->id()]) ?? json_fail('Address not found.');
        Scope::customer((int)$a['customer_id']);
        DB::run('DELETE FROM customer_addresses WHERE id = ?', [$a['id']]);
        json_ok('Address removed.', ['reload' => true]);
    }

    public function lookup(): void
    {
        [$s, $p] = Scope::customers('c');
        $q = '%' . str_replace(['%', '_'], ['\%', '\_'], (string)input('q', '')) . '%';
        $rows = DB::all('SELECT c.id, c.customer_code, c.name, c.company_name, c.mobile FROM customers c WHERE c.deleted_at IS NULL AND c.is_active = 1 AND (c.name LIKE ? OR c.company_name LIKE ? OR c.mobile LIKE ? OR c.customer_code LIKE ?)' . $s . ' ORDER BY c.name LIMIT 20', array_merge([$q, $q, $q, $q], $p));
        json_response(['ok' => true, 'items' => array_map(fn($r) => ['value' => $r['id'], 'text' => $r['name'] . ($r['company_name'] ? ' (' . $r['company_name'] . ')' : ''), 'sub' => $r['customer_code'] . ' · ' . $r['mobile']], $rows)]);
    }
    /** Deactivate or reactivate: history stays; deactivated customers cannot start new quotations. */
    public function toggle(): void
    {
        Auth::require('customers.edit');
        $c = Scope::customer($this->id());
        $active = $c['is_active'] ? 0 : 1;
        DB::update('customers', ['is_active' => $active], 'id = ?', [$c['id']]);
        audit($active ? 'activate' : 'deactivate', 'customer', (int)$c['id'], ['is_active' => $c['is_active']], ['is_active' => $active]);
        log_activity(null, (int)$c['id'], 'updated', ($active ? 'Customer reactivated' : 'Customer deactivated') . ' by ' . Auth::user()['name'] . '.');
        json_ok($active ? 'Customer reactivated.' : 'Customer deactivated. Existing quotations, orders and invoices are kept.', ['reload' => true]);
    }

    /** CSV / Excel import: validated rows only, duplicates (same mobile) skipped, never overwritten. */
    public function import(): void
    {
        Auth::require('customers.create');
        if (!is_post()) {
            $this->render('customers/import', ['users' => sales_users()], ['title' => 'Import customers', 'active' => 'customers']);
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
            json_fail('Import up to 5,000 customers per file.');
        }
        $map = Spreadsheet::mapHeaders(array_shift($rows), self::IMPORT_FIELDS);
        if (!isset($map['name'], $map['mobile'])) {
            json_fail('The header row must include at least "Name" and "Mobile" columns. Download the template for the exact format.');
        }
        $preview = input('mode') === 'preview';
        $defaultManager = input_int('account_manager_id');
        $usersByEmail = array_change_key_case(DB::pairs('SELECT email, id FROM users WHERE is_active = 1'));
        $stateCodes = [];
        foreach (indian_states() as $code => $name) {
            $stateCodes[strtolower($name)] = (string)$code;
            $stateCodes[(string)$code] = (string)$code;
        }
        $categoryNames = array_keys(lists('customer_category'));
        $categories = array_change_key_case(array_combine($categoryNames, $categoryNames));
        $created = $skipped = 0;
        $errors = [];
        $seen = [];
        @set_time_limit(300);
        foreach ($rows as $i => $r) {
            $line = $i + 2;
            $in = [];
            foreach ($map as $field => $col) {
                $in[$field] = isset($r[$col]) ? trim((string)$r[$col]) : '';
            }
            if (implode('', $in) === '') {
                continue;
            }
            $stateKey = strtolower($in['state'] ?? '');
            $stateKey = ctype_digit($stateKey) ? str_pad($stateKey, 2, '0', STR_PAD_LEFT) : $stateKey;
            $d = [
                'name' => mb_substr($in['name'] ?? '', 0, 150),
                'company_name' => mb_substr($in['company_name'] ?? '', 0, 150) ?: null,
                'mobile' => mb_substr($in['mobile'] ?? '', 0, 20),
                'alt_mobile' => mb_substr($in['alt_mobile'] ?? '', 0, 20) ?: null,
                'email' => ($in['email'] ?? '') !== '' ? strtolower(mb_substr($in['email'], 0, 150)) : null,
                'customer_type' => strtoupper(substr($in['customer_type'] ?? '', 0, 3)) === 'B2C' ? 'B2C' : 'B2B',
                'customer_category' => $categories[strtolower($in['customer_category'] ?? '')] ?? null,
                'business_category' => mb_substr($in['business_category'] ?? '', 0, 80) ?: null,
                'gstin' => ($in['gstin'] ?? '') !== '' ? strtoupper($in['gstin']) : null,
                'pan' => ($in['pan'] ?? '') !== '' ? strtoupper($in['pan']) : null,
                'notes' => mb_substr($in['notes'] ?? '', 0, 4000) ?: null,
                'account_manager_id' => !empty($in['manager_email']) ? ($usersByEmail[strtolower($in['manager_email'])] ?? $defaultManager) : $defaultManager,
            ];
            $v = new Validator();
            $v->required('name', $d['name'], 'Name')->required('mobile', $d['mobile'], 'Mobile')->mobile('mobile', $d['mobile'])->email('email', $d['email'])->gstin('gstin', $d['gstin'])->pan('pan', $d['pan']);
            $stateCode = $stateCodes[$stateKey] ?? null;
            if ($stateKey !== '' && !$stateCode) {
                $v->add('state', 'Unknown state "' . $in['state'] . '".');
            }
            if ($d['gstin'] && $stateCode && substr($d['gstin'], 0, 2) !== $stateCode) {
                $v->add('state', 'The state does not match the GSTIN.');
            }
            if ($v->errors) {
                $skipped++;
                $errors[] = 'Row ' . $line . ': ' . implode(' ', $v->errors);
                continue;
            }
            $d['mobile_norm'] = normalize_mobile($d['mobile']);
            $dupe = $seen[$d['mobile_norm']] ?? DB::val('SELECT customer_code FROM customers WHERE mobile_norm = ? AND deleted_at IS NULL', [$d['mobile_norm']]);
            if ($dupe) {
                $skipped++;
                if (count($errors) < 200) {
                    $errors[] = 'Row ' . $line . ': skipped, the mobile number already belongs to ' . $dupe . '.';
                }
                continue;
            }
            $seen[$d['mobile_norm']] = 'row ' . $line;
            if ($preview) {
                $created++;
                continue;
            }
            DB::tx(function () use ($d, $in, $stateCode) {
                $d['customer_code'] = Numbering::next('customer');
                $d['created_by'] = Auth::id();
                $d['customer_since'] = today();
                $id = DB::insert('customers', $d);
                if (($in['address'] ?? '') !== '' || ($in['city'] ?? '') !== '') {
                    DB::insert('customer_addresses', [
                        'customer_id' => $id, 'address_type' => 'billing', 'is_default' => 1,
                        'line1' => mb_substr(($in['address'] ?? '') !== '' ? $in['address'] : $in['city'], 0, 255),
                        'line2' => mb_substr($in['address2'] ?? '', 0, 255) ?: null, 'city' => mb_substr($in['city'] ?? '', 0, 80) ?: null,
                        'state_code' => $stateCode, 'state' => $stateCode ? state_name($stateCode) : null, 'country' => 'India',
                        'pincode' => mb_substr($in['pincode'] ?? '', 0, 10) ?: null,
                    ]);
                }
                log_activity(null, $id, 'created', 'Customer imported by ' . Auth::user()['name'] . '.');
            });
            $created++;
        }
        if (!$preview) {
            audit('import', 'customer', null, null, ['created' => $created, 'skipped' => $skipped]);
        }
        json_ok($preview
            ? 'Checked: ' . $created . ' customers can be imported and ' . $skipped . ' would be skipped. Nothing was saved.'
            : $created . ' customers imported, ' . $skipped . ' skipped.',
            ['summary' => ['created' => $created, 'skipped' => $skipped, 'preview' => $preview], 'errors' => array_slice($errors, 0, 200)]);
    }

    public function template(): void
    {
        Auth::require('customers.create');
        $headers = ['Name', 'Company', 'Mobile', 'Alternate Mobile', 'Email', 'Customer Type', 'Customer Category', 'Business Category', 'GSTIN', 'PAN',
            'Address', 'Address Line 2', 'City', 'State', 'PIN Code', 'Account Manager Email', 'Notes'];
        $sample = [['Rahul Mehta', 'FitZone Gym LLP', '9876543210', '', 'rahul@example.com', 'B2B', 'Commercial Gym', 'Fitness', '27ABCDE1234F1Z5', 'ABCDE1234F',
            'Baner Road', 'Near Balewadi', 'Pune', 'Maharashtra', '411045', '', '']];
        Spreadsheet::download('customer-import-template', $headers, $sample, input('format') === 'xlsx' ? 'xlsx' : 'csv');
    }
}
