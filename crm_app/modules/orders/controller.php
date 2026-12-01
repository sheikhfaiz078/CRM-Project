<?php
declare(strict_types=1);

final class OrdersController extends Controller
{
    protected array $perm = ['orders.view'];
    protected array $postOnly = ['status', 'cancel', 'update'];

    public function index(): void
    {
        [$s, $p] = Scope::orders('o');
        $w = '1=1' . $s;
        $st = (string)input('status', '');
        if ($st === 'open') {
            $w .= " AND o.status NOT IN ('closed','cancelled')";
        } elseif (isset(lists('order_status')[$st])) {
            $w .= ' AND o.status = ?';
            $p[] = $st;
        }
        if ($q = input_str('q', 100)) {
            $like = '%' . str_replace(['%', '_'], ['\%', '\_'], $q) . '%';
            $w .= ' AND (o.order_number LIKE ? OR o.bill_name LIKE ? OR o.bill_company LIKE ? OR o.bill_phone LIKE ?)';
            array_push($p, $like, $like, $like, $like);
        }
        if ($d = input_date('from')) {
            $w .= ' AND o.order_date >= ?';
            $p[] = $d;
        }
        if ($d = input_date('to')) {
            $w .= ' AND o.order_date <= ?';
            $p[] = $d;
        }
        if ($u = input_int('assigned_to')) {
            $w .= ' AND o.assigned_to = ?';
            $p[] = $u;
        }
        if (input('balance') === '1') {
            $w .= " AND o.balance_due > 0 AND o.status <> 'cancelled'";
        }
        if (input('delivery') === 'late') {
            $w .= " AND o.expected_delivery_date < CURDATE() AND o.status NOT IN ('delivered','installation_pending','installation_completed','closed','cancelled')";
        }
        $from = 'FROM orders o LEFT JOIN users u ON u.id = o.assigned_to';
        $page = paginate("SELECT COUNT(*) $from WHERE $w", "SELECT o.*, u.name owner $from WHERE $w ORDER BY o.id DESC", $p);
        $sum = DB::row("SELECT COUNT(*) n, COALESCE(SUM(o.grand_total),0) total, COALESCE(SUM(o.balance_due),0) due FROM orders o WHERE $w AND o.status <> 'cancelled'", $p);
        [$s2, $p2] = Scope::orders('o');
        $counts = DB::pairs('SELECT o.status, COUNT(*) FROM orders o WHERE 1=1' . $s2 . ' GROUP BY o.status', $p2);
        $this->render('orders/index', ['page' => $page, 'sum' => $sum, 'counts' => $counts, 'users' => sales_users()], ['title' => 'Orders', 'active' => 'orders']);
    }

    public function view(): void
    {
        $o = Scope::order($this->id());
        $id = (int)$o['id'];
        $this->render('orders/view', [
            'o' => $o,
            'items' => DB::all('SELECT * FROM order_items WHERE order_id = ? ORDER BY sort_order, id', [$id]),
            'history' => DB::all('SELECT h.*, u.name user_name FROM order_status_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.order_id = ? ORDER BY h.id', [$id]),
            'payments' => DB::all('SELECT p.*, u.name recorder FROM payments p LEFT JOIN users u ON u.id = p.recorded_by WHERE p.order_id = ? ORDER BY p.payment_date, p.id', [$id]),
            'invoice' => DB::row("SELECT * FROM invoices WHERE order_id = ? AND status <> 'cancelled' LIMIT 1", [$id]),
            'proformas' => DB::all('SELECT id, proforma_number, proforma_date, grand_total, status FROM proforma_invoices WHERE order_id = ? ORDER BY id DESC', [$id]),
            'cancelledInvoices' => DB::all("SELECT id, invoice_number, cancelled_reason FROM invoices WHERE order_id = ? AND status = 'cancelled'", [$id]),
            'deliveries' => DB::all('SELECT d.*, t.name team FROM deliveries d LEFT JOIN service_teams t ON t.id = d.team_id WHERE d.order_id = ? ORDER BY d.id DESC', [$id]),
            'installation' => DB::row('SELECT i.*, t.name team FROM installations i LEFT JOIN service_teams t ON t.id = i.team_id WHERE i.order_id = ? ORDER BY i.id DESC LIMIT 1', [$id]),
            'quote' => $o['quotation_id'] ? DB::row('SELECT id, quote_number FROM quotations WHERE id = ?', [$o['quotation_id']]) : null,
            'meta' => DB::row('SELECT ou.name owner, cu.name creator, w.name warehouse, xu.name canceller FROM orders o LEFT JOIN users ou ON ou.id = o.assigned_to LEFT JOIN users cu ON cu.id = o.created_by LEFT JOIN warehouses w ON w.id = o.warehouse_id LEFT JOIN users xu ON xu.id = o.cancelled_by WHERE o.id = ?', [$id]),
            'stock' => DB::all("SELECT oi.product_id, oi.name, SUM(oi.qty) qty, COALESCE(SUM(i.qty_on_hand),0) on_hand FROM order_items oi LEFT JOIN inventory i ON i.product_id = oi.product_id AND i.warehouse_id = ? WHERE oi.order_id = ? AND oi.item_type = 'product' AND oi.product_id IS NOT NULL GROUP BY oi.product_id, oi.name", [$o['warehouse_id'] ?? 0, $id]),
        ], ['title' => $o['order_number'], 'active' => 'orders']);
    }

    public function status_form(): void
    {
        Auth::require('orders.update_status');
        $o = Scope::order($this->id());
        $this->modal('orders/_status', ['o' => $o, 'canNegative' => Auth::can('inventory.allow_negative')]);
    }

    public function status(): void
    {
        Auth::require('orders.update_status');
        $o = Scope::order($this->id());
        $to = (string)input('status', '');
        $this->attempt(fn() => OrderService::changeStatus((int)$o['id'], $to, (string)input_str('note', 255), (bool)input('force_negative')));
        json_ok('Order moved to ' . lists('order_status')[$to] . '.', ['reload' => true]);
    }

    public function cancel_form(): void
    {
        Auth::require('orders.cancel');
        $o = Scope::order($this->id());
        $this->modal('orders/_cancel', ['o' => $o]);
    }

    public function cancel(): void
    {
        Auth::require('orders.cancel');
        $o = Scope::order($this->id());
        $reason = input_str('reason', 255);
        if (!$reason) {
            json_fail('Give a reason for cancelling.', ['reason' => 'Required']);
        }
        $this->attempt(fn() => OrderService::cancel((int)$o['id'], $reason, (bool)input('return_stock')));
        json_ok('Order cancelled.', ['reload' => true]);
    }

    public function edit_form(): void
    {
        Auth::require('orders.update_status');
        $o = Scope::order($this->id());
        $this->modal('orders/_edit', ['o' => $o, 'warehouses' => DB::pairs('SELECT id, name FROM warehouses WHERE is_active = 1'), 'users' => sales_users()]);
    }

    public function update(): void
    {
        Auth::require('orders.update_status');
        $o = Scope::order($this->id());
        if (in_array($o['status'], ['cancelled', 'closed'], true)) {
            json_fail('Closed or cancelled orders cannot be edited.');
        }
        $data = [
            'expected_delivery_date' => input_date('expected_delivery_date'),
            'ship_address' => input_str('ship_address', 1000),
            'installation_required' => input('installation_required') ? 1 : 0,
            'installation_notes' => input_str('installation_notes', 2000),
            'notes' => input_str('notes', 4000),
        ];
        if (in_array($o['stock_state'], ['none'], true) && ($wh = input_int('warehouse_id'))) {
            $data['warehouse_id'] = $wh;
        }
        if (Auth::can('leads.assign') && ($u = input_int('assigned_to'))) {
            $data['assigned_to'] = $u;
        }
        [$old, $new] = diff_values($o, $data);
        DB::update('orders', $data, 'id = ?', [$o['id']]);
        if ($new) {
            audit('update', 'order', (int)$o['id'], $old, $new);
        }
        json_ok('Order details updated.', ['reload' => true]);
    }

    public function pdf(): void
    {
        $o = Scope::order($this->id());
        $items = DB::all('SELECT oi.*, p.specifications, p.warranty_months FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ? ORDER BY oi.sort_order, oi.id', [$o['id']]);
        $this->document('orders/document', ['o' => $o, 'items' => $items, 'title' => 'Sales order ' . $o['order_number'], 'filename' => 'Order-' . $o['order_number']]);
    }
}
