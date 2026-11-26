<?php
declare(strict_types=1);

final class SuppliersController extends Controller
{
    protected array $perm = ['suppliers.view'];
    protected array $postOnly = ['save', 'delete', 'link_save', 'link_delete'];

    public function index(): void
    {
        $w = '1=1';
        $p = [];
        if ($q = input_str('q', 100)) {
            $like = '%' . str_replace(['%', '_'], ['\%', '\_'], $q) . '%';
            $w .= ' AND (s.name LIKE ? OR s.company LIKE ? OR s.contact_person LIKE ? OR s.phone LIKE ? OR s.email LIKE ? OR s.gstin LIKE ?)';
            array_push($p, $like, $like, $like, $like, $like, $like);
        }
        if (input('active') !== 'all') {
            $w .= ' AND s.is_active = 1';
        }
        $page = paginate("SELECT COUNT(*) FROM suppliers s WHERE $w", "SELECT s.*, (SELECT COUNT(*) FROM supplier_products sp WHERE sp.supplier_id = s.id) products,
            (SELECT MAX(created_at) FROM stock_movements sm WHERE sm.supplier_id = s.id AND sm.movement_type = 'purchase_in') last_purchase FROM suppliers s WHERE $w ORDER BY s.name", $p);
        $this->render('suppliers/index', ['page' => $page], ['title' => 'Suppliers', 'active' => 'suppliers']);
    }

    public function form(): void
    {
        Auth::require('suppliers.manage');
        $s = ($id = input_int('id')) ? (DB::row('SELECT * FROM suppliers WHERE id = ?', [$id]) ?? abort(404)) : ['is_active' => 1];
        $this->modal('suppliers/_form', ['s' => $s]);
    }

    public function save(): void
    {
        Auth::require('suppliers.manage');
        $v = new Validator();
        $d = [
            'name' => input_str('name', 150), 'company' => input_str('company', 150), 'contact_person' => input_str('contact_person', 120), 'phone' => input_str('phone', 20),
            'email' => input_str('email', 150), 'address' => input_str('address', 1000), 'city' => input_str('city', 80), 'state' => input_str('state', 80),
            'gstin' => ($g = input_str('gstin', 15)) ? strtoupper($g) : null, 'purchase_terms' => input_str('purchase_terms', 4000), 'notes' => input_str('notes', 4000),
            'is_active' => input('is_active') ? 1 : 0,
        ];
        $v->required('name', $d['name'], 'Supplier name')->email('email', $d['email'])->mobile('phone', $d['phone'], 'Phone')->gstin('gstin', $d['gstin'])->failIfErrors();
        if ($id = input_int('id')) {
            DB::update('suppliers', $d, 'id = ?', [$id]);
        } else {
            $id = DB::insert('suppliers', $d + ['created_by' => Auth::id()]);
        }
        flash('success', 'Supplier saved.');
        json_ok('', ['redirect' => url('suppliers/view', ['id' => $id])]);
    }

    public function view(): void
    {
        $s = DB::row('SELECT * FROM suppliers WHERE id = ?', [$this->id()]) ?? abort(404);
        $this->render('suppliers/view', [
            's' => $s,
            'products' => DB::all('SELECT sp.*, p.name, p.sku, p.selling_price, (SELECT COALESCE(SUM(qty_on_hand),0) FROM inventory i WHERE i.product_id = p.id) on_hand FROM supplier_products sp JOIN products p ON p.id = sp.product_id WHERE sp.supplier_id = ? ORDER BY p.name', [$s['id']]),
            'purchases' => DB::all('SELECT sm.*, p.name, p.sku, w.name warehouse, u.name user_name FROM stock_movements sm JOIN products p ON p.id = sm.product_id JOIN warehouses w ON w.id = sm.warehouse_id LEFT JOIN users u ON u.id = sm.user_id WHERE sm.supplier_id = ? ORDER BY sm.id DESC LIMIT 100', [$s['id']]),
            'attachments' => DB::all("SELECT a.*, u.name uploader FROM attachments a LEFT JOIN users u ON u.id = a.uploaded_by WHERE a.entity_type = 'supplier' AND a.entity_id = ? ORDER BY a.id DESC", [$s['id']]),
        ], ['title' => $s['name'], 'active' => 'suppliers']);
    }

    public function delete(): void
    {
        Auth::require('suppliers.manage');
        $s = DB::row('SELECT * FROM suppliers WHERE id = ?', [$this->id()]) ?? json_fail('Supplier not found.');
        if (DB::val('SELECT 1 FROM stock_movements WHERE supplier_id = ? LIMIT 1', [$s['id']])) {
            DB::update('suppliers', ['is_active' => 0], 'id = ?', [$s['id']]);
            json_ok('Supplier has purchase history, so it was deactivated instead of deleted.', ['reload' => true]);
        }
        DB::run('DELETE FROM suppliers WHERE id = ?', [$s['id']]);
        audit('delete', 'supplier', (int)$s['id'], ['name' => $s['name']], null);
        flash('success', 'Supplier deleted.');
        json_ok('', ['redirect' => url('suppliers')]);
    }

    public function link_form(): void
    {
        Auth::require('suppliers.manage');
        $this->modal('suppliers/_link', [
            'supplierId' => input_int('supplier_id'), 'productId' => input_int('product_id'),
            'suppliers' => DB::pairs('SELECT id, name FROM suppliers WHERE is_active = 1 ORDER BY name'),
            'product' => ($pid = input_int('product_id')) ? DB::row('SELECT id, name, sku FROM products WHERE id = ?', [$pid]) : null,
        ]);
    }

    public function link_save(): void
    {
        Auth::require('suppliers.manage');
        $sid = input_int('supplier_id');
        $pid = input_int('product_id');
        if (!$sid || !$pid) {
            json_fail('Choose both a supplier and a product.');
        }
        DB::tx(function () use ($sid, $pid) {
            if (input('is_preferred')) {
                DB::run('UPDATE supplier_products SET is_preferred = 0 WHERE product_id = ?', [$pid]);
            }
            DB::run('INSERT INTO supplier_products (supplier_id, product_id, supplier_sku, cost_price, lead_time_days, is_preferred) VALUES (?, ?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE supplier_sku = VALUES(supplier_sku), cost_price = VALUES(cost_price), lead_time_days = VALUES(lead_time_days), is_preferred = VALUES(is_preferred)',
                [$sid, $pid, input_str('supplier_sku', 60), (float)(input_dec('cost_price') ?? 0), input_int('lead_time_days'), input('is_preferred') ? 1 : 0]);
        });
        json_ok('Supplier linked to product.', ['reload' => true]);
    }

    public function link_delete(): void
    {
        Auth::require('suppliers.manage');
        DB::run('DELETE FROM supplier_products WHERE id = ?', [$this->id()]);
        json_ok('Link removed.', ['reload' => true]);
    }
}
