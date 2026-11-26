<?php
declare(strict_types=1);

/** Delivery, installation and after-sales service. Progress here moves the related order forward. */
final class ServicesController extends Controller
{
    protected array $perm = ['services.view'];
    protected array $postOnly = ['delivery_save', 'installation_save', 'request_save', 'request_status', 'team_save'];

    public function index(): void
    {
        $tab = input_in('tab', ['deliveries', 'installations', 'requests', 'teams'], 'requests');
        $counts = DB::row("SELECT
            (SELECT COUNT(*) FROM deliveries WHERE status IN ('scheduled','dispatched','in_transit')) deliveries_open,
            (SELECT COUNT(*) FROM deliveries WHERE status IN ('scheduled','dispatched','in_transit') AND scheduled_date = CURDATE()) deliveries_today,
            (SELECT COUNT(*) FROM installations WHERE status IN ('pending','scheduled','in_progress','on_hold')) installs_open,
            (SELECT COUNT(*) FROM service_requests WHERE status NOT IN ('completed','cancelled')) requests_open,
            (SELECT COUNT(*) FROM service_requests WHERE status = 'new') requests_new");
        $st = (string)input('status', '');
        $q = input_str('q', 100);
        $like = $q ? '%' . str_replace(['%', '_'], ['\%', '\_'], $q) . '%' : null;
        $page = null;
        if ($tab === 'deliveries') {
            $w = '1=1';
            $p = [];
            if (isset(lists('delivery_status')[$st])) { $w .= ' AND d.status = ?'; $p[] = $st; } elseif ($st === '') { $w .= " AND d.status IN ('scheduled','dispatched','in_transit')"; }
            if ($like) { $w .= ' AND (o.order_number LIKE ? OR o.bill_name LIKE ? OR d.tracking_no LIKE ?)'; array_push($p, $like, $like, $like); }
            $from = 'FROM deliveries d JOIN orders o ON o.id = d.order_id LEFT JOIN service_teams t ON t.id = d.team_id';
            $page = paginate("SELECT COUNT(*) $from WHERE $w", "SELECT d.*, o.order_number, o.bill_name, o.bill_phone, t.name team $from WHERE $w ORDER BY d.scheduled_date IS NULL, d.scheduled_date, d.id DESC", $p);
        } elseif ($tab === 'installations') {
            $w = '1=1';
            $p = [];
            if (isset(lists('install_status')[$st])) { $w .= ' AND i.status = ?'; $p[] = $st; } elseif ($st === '') { $w .= " AND i.status IN ('pending','scheduled','in_progress','on_hold')"; }
            if ($like) { $w .= ' AND (o.order_number LIKE ? OR c.name LIKE ? OR i.technician_name LIKE ?)'; array_push($p, $like, $like, $like); }
            $from = 'FROM installations i JOIN orders o ON o.id = i.order_id JOIN customers c ON c.id = i.customer_id LEFT JOIN service_teams t ON t.id = i.team_id';
            $page = paginate("SELECT COUNT(*) $from WHERE $w", "SELECT i.*, o.order_number, c.name customer, c.mobile, t.name team $from WHERE $w ORDER BY i.scheduled_date IS NULL, i.scheduled_date, i.id DESC", $p);
        } elseif ($tab === 'requests') {
            $w = '1=1';
            $p = [];
            if (isset(lists('service_status')[$st])) { $w .= ' AND sr.status = ?'; $p[] = $st; } elseif ($st === '') { $w .= " AND sr.status NOT IN ('completed','cancelled')"; }
            if ($like) { $w .= ' AND (sr.request_number LIKE ? OR c.name LIKE ? OR c.mobile LIKE ? OR sr.serial_no LIKE ?)'; array_push($p, $like, $like, $like, $like); }
            if (input('mine')) { $w .= ' AND sr.assigned_to = ?'; $p[] = Auth::id(); }
            $from = 'FROM service_requests sr JOIN customers c ON c.id = sr.customer_id LEFT JOIN products pr ON pr.id = sr.product_id LEFT JOIN users u ON u.id = sr.assigned_to LEFT JOIN service_teams t ON t.id = sr.team_id';
            $page = paginate("SELECT COUNT(*) $from WHERE $w", "SELECT sr.*, c.name customer, c.mobile, pr.name product, u.name assignee, t.name team $from WHERE $w ORDER BY FIELD(sr.priority,'urgent','high','medium','low'), sr.id DESC", $p);
        }
        $teams = DB::all('SELECT * FROM service_teams ORDER BY is_active DESC, team_type, name');
        $this->render('services/index', ['tab' => $tab, 'page' => $page, 'counts' => $counts, 'teams' => $teams], ['title' => 'Service & Installation', 'active' => 'services']);
    }

    private function teams(string $type): array
    {
        return DB::pairs('SELECT id, name FROM service_teams WHERE is_active = 1 AND team_type = ? ORDER BY name', [$type]);
    }

    // ------------------------------------------------------------ delivery
    public function delivery_form(): void
    {
        Auth::require('services.manage');
        if ($id = input_int('id')) {
            $d = DB::row('SELECT * FROM deliveries WHERE id = ?', [$id]) ?? abort(404);
            $o = Scope::order((int)$d['order_id']);
        } else {
            $o = Scope::order((int)input_int('order_id'));
            $d = ['status' => 'scheduled', 'scheduled_date' => $o['expected_delivery_date'] ?: date('Y-m-d', strtotime('+3 days')), 'site_address' => $o['ship_address'] ?: $o['bill_address'], 'contact_phone' => $o['bill_phone']];
        }
        $this->modal('services/_delivery', ['d' => $d, 'o' => $o, 'teams' => $this->teams('delivery')]);
    }

    public function delivery_save(): void
    {
        Auth::require('services.manage');
        $id = input_int('id');
        $o = Scope::order((int)input_int('order_id'));
        if ($o['status'] === 'cancelled') {
            json_fail('The order is cancelled.');
        }
        $status = input_in('status', array_keys(lists('delivery_status')), 'scheduled');
        $d = [
            'order_id' => (int)$o['id'], 'team_id' => input_int('team_id'), 'delivery_person' => input_str('delivery_person', 120), 'contact_phone' => input_str('contact_phone', 20),
            'vehicle_no' => input_str('vehicle_no', 30), 'transporter' => input_str('transporter', 120), 'tracking_no' => input_str('tracking_no', 80),
            'scheduled_date' => input_date('scheduled_date'), 'site_address' => input_str('site_address', 1000), 'status' => $status,
            'received_by' => input_str('received_by', 120), 'notes' => input_str('notes', 2000),
        ];
        if ($status === 'delivered' && !$d['received_by']) {
            json_fail('Enter who received the goods at site.', ['received_by' => 'Required for delivered']);
        }
        $old = $id ? DB::row('SELECT * FROM deliveries WHERE id = ?', [$id]) : null;
        if (in_array($status, ['dispatched', 'in_transit', 'delivered'], true) && empty($old['dispatched_at'])) {
            $d['dispatched_at'] = now();
        }
        if ($status === 'delivered' && empty($old['delivered_at'])) {
            $d['delivered_at'] = now();
        }
        $this->attempt(function () use ($id, $d, $o, $status) {
            DB::tx(function () use ($id, $d, $o, $status) {
                if ($id) {
                    DB::update('deliveries', $d, 'id = ?', [$id]);
                } else {
                    DB::insert('deliveries', $d + ['created_by' => Auth::id()]);
                }
                $map = ['dispatched' => 'dispatched', 'in_transit' => 'in_transit', 'delivered' => (int)$o['installation_required'] ? 'installation_pending' : 'delivered'];
                if (isset($map[$status]) && Auth::can('orders.update_status')) {
                    $flow = OrderService::FLOW;
                    if (array_search($map[$status], $flow, true) > array_search($o['status'], $flow, true)) {
                        if ($status === 'delivered' && $map[$status] === 'installation_pending' && array_search('delivered', $flow, true) > array_search($o['status'], $flow, true)) {
                            OrderService::changeStatus((int)$o['id'], 'delivered', 'Delivery confirmed – received by ' . $d['received_by']);
                        }
                        OrderService::changeStatus((int)$o['id'], $map[$status], 'Updated from delivery record');
                    }
                }
            });
        });
        json_ok('Delivery saved.', ['reload' => true]);
    }

    // --------------------------------------------------------- installation
    public function installation_form(): void
    {
        Auth::require('services.manage');
        if ($id = input_int('id')) {
            $i = DB::row('SELECT * FROM installations WHERE id = ?', [$id]) ?? abort(404);
            $o = Scope::order((int)$i['order_id']);
        } else {
            $o = Scope::order((int)input_int('order_id'));
            $i = DB::row('SELECT * FROM installations WHERE order_id = ? ORDER BY id DESC LIMIT 1', [$o['id']]) ?? ['status' => 'scheduled', 'site_address' => $o['ship_address'] ?: $o['bill_address'], 'scheduled_date' => date('Y-m-d', strtotime('+5 days'))];
        }
        $this->modal('services/_installation', ['i' => $i, 'o' => $o, 'teams' => $this->teams('installation')]);
    }

    public function installation_save(): void
    {
        Auth::require('services.manage');
        $o = Scope::order((int)input_int('order_id'));
        $id = input_int('id') ?: (DB::val('SELECT id FROM installations WHERE order_id = ? ORDER BY id DESC LIMIT 1', [$o['id']]) ?: null);
        $status = input_in('status', array_keys(lists('install_status')), 'scheduled');
        $ack = (bool)input('customer_acknowledged');
        $d = [
            'order_id' => (int)$o['id'], 'customer_id' => (int)$o['customer_id'], 'team_id' => input_int('team_id'), 'technician_name' => input_str('technician_name', 120),
            'technician_phone' => input_str('technician_phone', 20), 'scheduled_date' => input_date('scheduled_date'), 'site_address' => input_str('site_address', 1000),
            'status' => $status, 'technician_notes' => input_str('technician_notes', 4000), 'customer_acknowledged' => $ack ? 1 : 0,
            'acknowledged_by' => input_str('acknowledged_by', 120), 'warranty_start_date' => input_date('warranty_start_date'),
        ];
        if ($status === 'completed') {
            if (!$ack || !$d['acknowledged_by']) {
                json_fail('Record the customer’s acknowledgement (name of the person who accepted the installation) before completing.', ['acknowledged_by' => 'Required']);
            }
            $d['completed_at'] = now();
            $d['warranty_start_date'] = $d['warranty_start_date'] ?: today();
        }
        if ($ack && $d['acknowledged_by']) {
            $d['acknowledged_at'] = now();
        }
        if ($status === 'in_progress') {
            $d['started_at'] = now();
        }
        $this->attempt(function () use ($id, $d, $o, $status) {
            DB::tx(function () use ($id, $d, $o, $status) {
                if ($id) {
                    $old = DB::row('SELECT started_at, completed_at, acknowledged_at FROM installations WHERE id = ?', [$id]);
                    foreach (['started_at', 'completed_at', 'acknowledged_at'] as $k) {
                        if (!empty($old[$k]) && isset($d[$k])) {
                            unset($d[$k]);
                        }
                    }
                    DB::update('installations', $d, 'id = ?', [$id]);
                } else {
                    DB::insert('installations', $d + ['created_by' => Auth::id()]);
                }
                if (!(int)$o['installation_required']) {
                    DB::update('orders', ['installation_required' => 1], 'id = ?', [$o['id']]);
                }
                if ($status === 'completed' && Auth::can('orders.update_status')) {
                    $flow = OrderService::FLOW;
                    if (array_search('installation_completed', $flow, true) > array_search($o['status'], $flow, true)) {
                        OrderService::changeStatus((int)$o['id'], 'installation_completed', 'Installation completed and acknowledged by ' . $d['acknowledged_by']);
                    }
                }
                log_activity($o['lead_id'] ? (int)$o['lead_id'] : null, (int)$o['customer_id'], 'service', 'Installation for ' . $o['order_number'] . ' → ' . lists('install_status')[$status] . '.');
            });
        });
        json_ok('Installation saved.', ['reload' => true]);
    }

    // ------------------------------------------------------ service requests
    public function request_form(): void
    {
        Auth::require('services.manage');
        $sr = ($id = input_int('id')) ? (DB::row('SELECT * FROM service_requests WHERE id = ?', [$id]) ?? abort(404)) : ['priority' => 'medium', 'request_type' => 'repair', 'status' => 'new', 'customer_id' => input_int('customer_id'), 'order_id' => input_int('order_id')];
        $customer = $sr['customer_id'] ? DB::row('SELECT id, name, customer_code FROM customers WHERE id = ?', [$sr['customer_id']]) : null;
        $orders = $customer ? DB::pairs("SELECT id, CONCAT(order_number, ' · ', DATE_FORMAT(order_date, '%d %b %Y')) FROM orders WHERE customer_id = ? AND status <> 'cancelled' ORDER BY id DESC", [$customer['id']]) : [];
        $products = $customer ? DB::pairs("SELECT DISTINCT p.id, p.name FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id WHERE o.customer_id = ? ORDER BY p.name", [$customer['id']]) : [];
        $this->modal('services/_request', ['sr' => $sr, 'customer' => $customer, 'orders' => $orders, 'products' => $products, 'teams' => $this->teams('service'), 'users' => users_list()]);
    }

    public function request_save(): void
    {
        Auth::require('services.manage');
        $id = input_int('id');
        $customerId = input_int('customer_id');
        if (!$customerId || !DB::val('SELECT 1 FROM customers WHERE id = ? AND deleted_at IS NULL', [$customerId])) {
            json_fail('Choose the customer.', ['customer_id' => 'Required']);
        }
        $desc = input_str('description', 4000);
        if (!$desc) {
            json_fail('Describe the problem.', ['description' => 'Required']);
        }
        $orderId = input_int('order_id');
        $productId = input_int('product_id');
        $warranty = (bool)input('under_warranty');
        if ($productId && $orderId && !input('under_warranty_manual')) {
            $months = (int)DB::val('SELECT warranty_months FROM products WHERE id = ?', [$productId]);
            $start = DB::val('SELECT warranty_start_date FROM installations WHERE order_id = ? AND warranty_start_date IS NOT NULL ORDER BY id DESC LIMIT 1', [$orderId]) ?: DB::val('SELECT order_date FROM orders WHERE id = ?', [$orderId]);
            if ($months && $start) {
                $warranty = strtotime($start . " +$months months") >= time();
            }
        }
        $d = [
            'customer_id' => $customerId, 'order_id' => $orderId, 'product_id' => $productId, 'serial_no' => input_str('serial_no', 80),
            'request_type' => input_in('request_type', array_keys(lists('service_type')), 'repair'), 'priority' => input_in('priority', array_keys(lists('task_priority')), 'medium'),
            'description' => $desc, 'site_address' => input_str('site_address', 1000), 'team_id' => input_int('team_id'), 'assigned_to' => input_int('assigned_to'),
            'technician_name' => input_str('technician_name', 120), 'scheduled_date' => input_date('scheduled_date'), 'under_warranty' => $warranty ? 1 : 0,
            'service_charge' => $warranty ? 0 : (float)(input_dec('service_charge') ?? 0),
        ];
        if ($id) {
            DB::update('service_requests', $d, 'id = ?', [$id]);
            json_ok('Service request updated.', ['reload' => true]);
        }
        $d['request_number'] = Numbering::next('service');
        $d['status'] = $d['assigned_to'] || $d['team_id'] ? ($d['scheduled_date'] ? 'scheduled' : 'assigned') : 'new';
        $d['created_by'] = Auth::id();
        $id = DB::insert('service_requests', $d);
        log_activity(null, $customerId, 'service', 'Service request ' . $d['request_number'] . ' opened: ' . str_limit($desc, 120));
        $to = array_unique(array_filter(array_merge($d['assigned_to'] ? [(int)$d['assigned_to']] : [], Notifier::usersWith('services.manage'))));
        Notifier::send(array_diff($to, [Auth::id()]), 'service_request', 'New service request ' . $d['request_number'], DB::val('SELECT name FROM customers WHERE id = ?', [$customerId]) . ' · ' . lists('service_type')[$d['request_type']] . ' · ' . ucfirst($d['priority']), Notifier::link('services/request', ['id' => $id]));
        flash('success', 'Service request ' . $d['request_number'] . ' created.');
        json_ok('', ['redirect' => url('services/request', ['id' => $id])]);
    }

    public function request(): void
    {
        $sr = DB::row('SELECT sr.*, c.name customer, c.mobile, c.customer_code, o.order_number, p.name product, p.warranty_months, u.name assignee, t.name team, cb.name creator
            FROM service_requests sr JOIN customers c ON c.id = sr.customer_id LEFT JOIN orders o ON o.id = sr.order_id LEFT JOIN products p ON p.id = sr.product_id
            LEFT JOIN users u ON u.id = sr.assigned_to LEFT JOIN service_teams t ON t.id = sr.team_id LEFT JOIN users cb ON cb.id = sr.created_by WHERE sr.id = ?', [$this->id()]) ?? abort(404);
        $history = DB::all("SELECT a.*, u.name user_name FROM lead_activities a LEFT JOIN users u ON u.id = a.user_id WHERE a.customer_id = ? AND a.activity_type = 'service' AND a.description LIKE ? ORDER BY a.id DESC", [$sr['customer_id'], '%' . $sr['request_number'] . '%']);
        $attachments = DB::all("SELECT a.*, u.name uploader FROM attachments a LEFT JOIN users u ON u.id = a.uploaded_by WHERE a.entity_type = 'service' AND a.entity_id = ? ORDER BY a.id DESC", [$sr['id']]);
        $this->render('services/request', ['sr' => $sr, 'history' => $history, 'attachments' => $attachments], ['title' => $sr['request_number'], 'active' => 'services']);
    }

    public function request_status(): void
    {
        Auth::require('services.manage');
        $sr = DB::row('SELECT * FROM service_requests WHERE id = ?', [$this->id()]) ?? json_fail('Request not found.');
        $status = input_in('status', array_keys(lists('service_status')));
        if (!$status) {
            json_fail('Choose a status.');
        }
        $notes = input_str('resolution_notes', 4000);
        if ($status === 'completed' && !$notes && !$sr['resolution_notes']) {
            json_fail('Describe the resolution before completing the request.', ['resolution_notes' => 'Required']);
        }
        $u = ['status' => $status];
        if ($notes) {
            $u['resolution_notes'] = $notes;
        }
        if ($status === 'completed') {
            $u['completed_at'] = now();
        }
        DB::update('service_requests', $u, 'id = ?', [$sr['id']]);
        log_activity(null, (int)$sr['customer_id'], 'service', 'Service request ' . $sr['request_number'] . ' → ' . lists('service_status')[$status] . ($notes ? ': ' . str_limit($notes, 200) : '') . '.');
        json_ok('Service request updated.', ['reload' => true]);
    }

    public function team_save(): void
    {
        Auth::require('services.manage');
        $name = input_str('name', 120);
        if (!$name) {
            json_fail('Enter the team name.', ['name' => 'Required']);
        }
        $d = ['name' => $name, 'team_type' => input_in('team_type', ['delivery', 'installation', 'service'], 'installation'), 'contact_person' => input_str('contact_person', 120), 'phone' => input_str('phone', 20), 'members' => input_str('members', 255), 'is_active' => input('is_active') ? 1 : 0];
        if ($id = input_int('id')) {
            DB::update('service_teams', $d, 'id = ?', [$id]);
        } else {
            DB::insert('service_teams', $d);
        }
        json_ok('Team saved.', ['reload' => true]);
    }
}
