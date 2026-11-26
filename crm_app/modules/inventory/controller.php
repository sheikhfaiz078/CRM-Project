<?php
declare(strict_types=1);

final class InventoryController extends Controller
{
    protected array $perm = ['inventory.view'];
    protected array $postOnly = ['adjust', 'warehouse_save', 'bin_save'];

    private const ADJUST_TYPES = [
        'purchase_in' => 'Purchase / goods received', 'adjust_in' => 'Adjustment (+) – found / correction', 'adjust_out' => 'Adjustment (−) – lost / correction',
        'damage' => 'Mark as damaged', 'damage_repair' => 'Damaged unit repaired → back to stock', 'damage_writeoff' => 'Write off damaged units',
        'transfer' => 'Transfer to another warehouse', 'opening' => 'Opening stock',
    ];

    public function index(): void
    {
        $tab = input_in('tab', ['products', 'suppliers'], 'products');
        $wh = input_int('warehouse_id');
        if ($tab === 'suppliers') {
            $rows = DB::all("SELECT s.id, s.name, COUNT(DISTINCT sm.product_id) products, COALESCE(SUM(sm.qty),0) units, COALESCE(SUM(sm.qty * sm.unit_cost),0) value, MAX(sm.created_at) last_purchase,
                    (SELECT COUNT(*) FROM supplier_products sp WHERE sp.supplier_id = s.id) linked
                FROM suppliers s LEFT JOIN stock_movements sm ON sm.supplier_id = s.id AND sm.movement_type = 'purchase_in'" . ($wh ? ' AND sm.warehouse_id = ' . (int)$wh : '') . '
                GROUP BY s.id ORDER BY units DESC, s.name');
            $this->render('inventory/index', ['tab' => $tab, 'rows' => $rows, 'page' => null, 'warehouses' => DB::pairs('SELECT id, name FROM warehouses ORDER BY is_default DESC, name'), 'totals' => $this->totals($wh)], ['title' => 'Inventory', 'active' => 'inventory']);
            return;
        }
        $w = "p.status <> 'discontinued'";
        $p = [];
        $invJoin = $wh ? 'LEFT JOIN inventory i ON i.product_id = p.id AND i.warehouse_id = ' . (int)$wh : 'LEFT JOIN inventory i ON i.product_id = p.id';
        if ($q = input_str('q', 100)) {
            $like = '%' . str_replace(['%', '_'], ['\%', '\_'], $q) . '%';
            $w .= ' AND (p.name LIKE ? OR p.sku LIKE ? OR p.brand LIKE ?)';
            array_push($p, $like, $like, $like);
        }
        if ($c = input_int('category_id')) {
            $w .= ' AND (p.category_id = ? OR p.subcategory_id = ?)';
            array_push($p, $c, $c);
        }
        $having = '';
        if (input('stock') === 'low') {
            $having = ' HAVING p.min_stock > 0 AND available <= p.min_stock';
        } elseif (input('stock') === 'out') {
            $having = ' HAVING available <= 0';
        } elseif (input('stock') === 'damaged') {
            $having = ' HAVING damaged > 0';
        }
        $base = "SELECT p.id, p.sku, p.name, p.brand, p.min_stock, p.unit, COALESCE(SUM(i.qty_on_hand),0) on_hand, COALESCE(SUM(i.qty_reserved),0) reserved,
                COALESCE(SUM(i.qty_on_hand),0) - COALESCE(SUM(i.qty_reserved),0) available, COALESCE(SUM(i.qty_damaged),0) damaged, COALESCE(SUM(i.qty_sold),0) sold,
                GROUP_CONCAT(DISTINCT NULLIF(i.bin_location,'') SEPARATOR ', ') bins
            FROM products p $invJoin WHERE $w GROUP BY p.id$having";
        $page = paginate("SELECT COUNT(*) FROM ($base) x", "$base ORDER BY " . (['available' => 'available', 'name' => 'p.name', 'sold' => 'sold'][input('sort', 'name')] ?? 'p.name') . (input('dir') === 'desc' ? ' DESC' : ' ASC'), $p, 50);
        $this->render('inventory/index', [
            'tab' => $tab, 'page' => $page, 'rows' => null,
            'warehouses' => DB::pairs('SELECT id, name FROM warehouses ORDER BY is_default DESC, name'),
            'categories' => DB::pairs('SELECT id, name FROM product_categories WHERE parent_id IS NULL ORDER BY sort_order'),
            'totals' => $this->totals($wh),
        ], ['title' => 'Inventory', 'active' => 'inventory']);
    }

    private function totals(?int $wh): array
    {
        $cond = $wh ? ' WHERE i.warehouse_id = ' . (int)$wh : '';
        $t = DB::row("SELECT COALESCE(SUM(i.qty_on_hand),0) on_hand, COALESCE(SUM(i.qty_reserved),0) reserved, COALESCE(SUM(i.qty_damaged),0) damaged, COALESCE(SUM(i.qty_on_hand * p.selling_price),0) value FROM inventory i JOIN products p ON p.id = i.product_id$cond");
        $t['low'] = (int)DB::val("SELECT COUNT(*) FROM (SELECT p.id, p.min_stock, COALESCE(SUM(i.qty_on_hand - i.qty_reserved),0) a FROM products p LEFT JOIN inventory i ON i.product_id = p.id WHERE p.status = 'active' AND p.min_stock > 0 GROUP BY p.id HAVING a <= p.min_stock) x");
        return $t;
    }

    public function product(): void
    {
        redirect(url('products/view', ['id' => $this->id()]));
    }

    public function movements(): void
    {
        $w = '1=1';
        $p = [];
        foreach (['product_id' => 'sm.product_id', 'warehouse_id' => 'sm.warehouse_id', 'supplier_id' => 'sm.supplier_id'] as $k => $col) {
            if ($v = input_int($k)) {
                $w .= " AND $col = ?";
                $p[] = $v;
            }
        }
        if ($t = input_in('type', array_keys(lists('movement_type')))) {
            $w .= ' AND sm.movement_type = ?';
            $p[] = $t;
        }
        if ($d = input_date('from')) { $w .= ' AND sm.created_at >= ?'; $p[] = $d . ' 00:00:00'; }
        if ($d = input_date('to')) { $w .= ' AND sm.created_at <= ?'; $p[] = $d . ' 23:59:59'; }
        $from = 'FROM stock_movements sm JOIN products p ON p.id = sm.product_id JOIN warehouses w ON w.id = sm.warehouse_id LEFT JOIN suppliers s ON s.id = sm.supplier_id LEFT JOIN users u ON u.id = sm.user_id';
        $page = paginate("SELECT COUNT(*) $from WHERE $w", "SELECT sm.*, p.name product, p.sku, w.name warehouse, s.name supplier, u.name user_name $from WHERE $w ORDER BY sm.id DESC", $p, 50);
        if (input('export')) {
            $rows = DB::all("SELECT sm.created_at, p.sku, p.name, w.name, sm.movement_type, sm.qty, sm.on_hand_after, sm.reserved_after, s.name, sm.unit_cost, sm.reference_no, sm.note, u.name $from WHERE $w ORDER BY sm.id DESC LIMIT 50000", $p);
            Spreadsheet::download('stock-movements', ['Date', 'SKU', 'Product', 'Warehouse', 'Type', 'Qty', 'On hand after', 'Reserved after', 'Supplier', 'Unit cost', 'Reference', 'Note', 'User'], array_map('array_values', $rows), input('export') === 'xlsx' ? 'xlsx' : 'csv');
        }
        $product = ($pid = input_int('product_id')) ? DB::row('SELECT id, name, sku FROM products WHERE id = ?', [$pid]) : null;
        $this->render('inventory/movements', [
            'page' => $page, 'product' => $product,
            'warehouses' => DB::pairs('SELECT id, name FROM warehouses ORDER BY name'), 'suppliers' => DB::pairs('SELECT id, name FROM suppliers ORDER BY name'),
        ], ['title' => 'Stock movements', 'active' => 'inventory']);
    }

    public function adjust_form(): void
    {
        Auth::require('inventory.adjust');
        $product = ($pid = input_int('product_id')) ? DB::row('SELECT id, name, sku FROM products WHERE id = ?', [$pid]) : null;
        $this->modal('inventory/_adjust', [
            'product' => $product, 'types' => self::ADJUST_TYPES,
            'warehouses' => DB::pairs('SELECT id, name FROM warehouses WHERE is_active = 1 ORDER BY is_default DESC, name'),
            'suppliers' => DB::pairs('SELECT id, name FROM suppliers WHERE is_active = 1 ORDER BY name'),
            'stock' => $product ? DB::all('SELECT w.name, i.qty_on_hand, i.qty_reserved, i.qty_damaged FROM inventory i JOIN warehouses w ON w.id = i.warehouse_id WHERE i.product_id = ?', [$product['id']]) : [],
            'canNegative' => Auth::can('inventory.allow_negative'),
        ]);
    }

    public function adjust(): void
    {
        Auth::require('inventory.adjust');
        $v = new Validator();
        $pid = input_int('product_id');
        $wh = input_int('warehouse_id');
        $type = input_in('movement_type', array_keys(self::ADJUST_TYPES));
        $qty = input_int('qty');
        $v->required('product_id', $pid, 'Product')->required('warehouse_id', $wh, 'Warehouse')->required('movement_type', $type, 'Movement type')->required('qty', $qty, 'Quantity');
        if ($qty !== null && $qty <= 0) {
            $v->add('qty', 'Quantity must be a positive whole number.');
        }
        $note = input_str('note', 255);
        if (in_array($type, ['adjust_in', 'adjust_out', 'damage', 'damage_writeoff'], true) && !$note) {
            $v->add('note', 'Explain the reason for this adjustment (it is audited).');
        }
        $to = input_int('to_warehouse_id');
        if ($type === 'transfer' && (!$to || $to === $wh)) {
            $v->add('to_warehouse_id', 'Choose a different destination warehouse.');
        }
        if ($type === 'purchase_in' && !input_int('supplier_id')) {
            $v->add('supplier_id', 'Choose the supplier for this purchase.');
        }
        $v->failIfErrors();
        if (!DB::val('SELECT 1 FROM products WHERE id = ?', [$pid])) {
            json_fail('Product not found.');
        }
        $allowNeg = input('allow_negative') && Auth::can('inventory.allow_negative');
        $ref = ['supplier_id' => input_int('supplier_id'), 'unit_cost' => input_dec('unit_cost'), 'reference_no' => input_str('reference_no', 60), 'note' => $note, 'allow_negative' => $allowNeg, 'reference_type' => 'manual'];
        $res = $this->attempt(function () use ($pid, $wh, $type, $qty, $to, $ref) {
            return DB::tx(function () use ($pid, $wh, $type, $qty, $to, $ref) {
                if ($type === 'transfer') {
                    $r = Inventory::move($pid, $wh, 'transfer_out', $qty, $ref + ['note' => trim('Transfer to ' . DB::val('SELECT name FROM warehouses WHERE id = ?', [$to]) . '. ' . ($ref['note'] ?? ''))]);
                    Inventory::move($pid, $to, 'transfer_in', $qty, $ref + ['note' => trim('Transfer from ' . DB::val('SELECT name FROM warehouses WHERE id = ?', [$wh]) . '. ' . ($ref['note'] ?? ''))]);
                    return $r;
                }
                if ($type === 'purchase_in' && $ref['supplier_id']) {
                    DB::run('INSERT INTO supplier_products (supplier_id, product_id, cost_price) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE cost_price = IF(VALUES(cost_price) > 0, VALUES(cost_price), cost_price)', [$ref['supplier_id'], $pid, (float)($ref['unit_cost'] ?? 0)]);
                }
                return Inventory::move($pid, $wh, $type, $qty, $ref);
            });
        });
        audit('stock_' . $type, 'product', $pid, null, ['warehouse_id' => $wh, 'qty' => $qty, 'to_warehouse_id' => $to, 'reference' => $ref['reference_no'], 'note' => $note, 'negative_authorised' => $allowNeg]);
        json_ok('Stock updated: ' . $res['on_hand'] . ' on hand, ' . $res['reserved'] . ' reserved.', ['reload' => true]);
    }

    public function bin_save(): void
    {
        Auth::require('inventory.adjust');
        DB::run('INSERT INTO inventory (product_id, warehouse_id, bin_location) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE bin_location = VALUES(bin_location)', [input_int('product_id'), input_int('warehouse_id'), input_str('bin_location', 60)]);
        json_ok('Location saved.', ['reload' => true]);
    }

    // ---------------------------------------------------------- warehouses
    public function warehouses(): void
    {
        $rows = DB::all('SELECT w.*, (SELECT COALESCE(SUM(qty_on_hand),0) FROM inventory i WHERE i.warehouse_id = w.id) units, (SELECT COUNT(*) FROM inventory i WHERE i.warehouse_id = w.id AND i.qty_on_hand > 0) products FROM warehouses w ORDER BY w.is_default DESC, w.name');
        $this->render('inventory/warehouses', ['rows' => $rows], ['title' => 'Warehouses', 'active' => 'inventory']);
    }

    public function warehouse_save(): void
    {
        Auth::require('inventory.warehouses');
        $v = new Validator();
        $name = input_str('name', 100);
        $code = strtoupper((string)input_str('code', 20));
        $v->required('name', $name, 'Name')->required('code', $code, 'Code')->failIfErrors();
        $id = input_int('id');
        if (DB::val('SELECT id FROM warehouses WHERE code = ?' . ($id ? ' AND id <> ?' : ''), $id ? [$code, $id] : [$code])) {
            json_fail('This code is already used.', ['code' => 'Already used']);
        }
        $data = ['name' => $name, 'code' => $code, 'address' => input_str('address', 1000), 'city' => input_str('city', 80), 'state' => input_str('state', 80), 'is_active' => input('is_active') ? 1 : 0];
        DB::tx(function () use ($id, $data) {
            if (input('is_default')) {
                DB::run('UPDATE warehouses SET is_default = 0');
                $data['is_default'] = 1;
                $data['is_active'] = 1;
            }
            if ($id) {
                DB::update('warehouses', $data, 'id = ?', [$id]);
            } else {
                $id = DB::insert('warehouses', $data);
            }
            if (!empty($data['is_default'])) {
                setting_set('default_warehouse_id', (string)$id);
            }
        });
        json_ok('Warehouse saved.', ['reload' => true]);
    }
}
