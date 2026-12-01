<?php
declare(strict_types=1);

final class ProductsController extends Controller
{
    protected array $perm = ['products.view'];
    protected array $postOnly = ['save', 'delete', 'image_delete', 'image_primary', 'category_save', 'category_delete', 'category_bulk_delete'];

    private const IMPORT_FIELDS = [
        'sku' => ['sku', 'product code', 'item code'], 'name' => ['name', 'product name', 'item name'], 'brand' => ['brand'],
        'category' => ['category'], 'subcategory' => ['subcategory', 'sub category', 'sub-category'], 'description' => ['description'],
        'specifications' => ['specifications', 'specs'], 'hsn_code' => ['hsn', 'hsn code', 'hsn/sac'], 'unit' => ['unit', 'uom'],
        'selling_price' => ['selling price', 'price', 'sale price'], 'mrp' => ['mrp'], 'dealer_price' => ['dealer price'], 'wholesale_price' => ['wholesale price'],
        'gst_rate' => ['gst', 'gst rate', 'gst %', 'tax rate'], 'min_stock' => ['minimum stock', 'min stock', 'reorder level'], 'status' => ['status'],
        'warranty_months' => ['warranty', 'warranty months', 'warranty period'], 'installation_required' => ['installation required', 'installation'],
        'delivery_info' => ['delivery', 'delivery info', 'delivery information'], 'opening_stock' => ['opening stock', 'stock', 'quantity', 'available quantity'],
        'weight_kg' => ['weight (kg)', 'weight kg', 'net weight (kg)', 'weight'],
        'image_url' => ['image url', 'image', 'image link', 'photo url', 'picture url'],
        'image_file' => ['image file', 'image path', 'image filename', 'local image'],
    ];

    public static function categoryTree(): array
    {
        $rows = DB::all('SELECT * FROM product_categories WHERE is_active = 1 ORDER BY parent_id IS NOT NULL, sort_order, name');
        $tree = [];
        foreach ($rows as $r) {
            if ($r['parent_id'] === null) {
                $tree[(int)$r['id']] = $r + ['children' => []];
            }
        }
        foreach ($rows as $r) {
            if ($r['parent_id'] !== null && isset($tree[(int)$r['parent_id']])) {
                $tree[(int)$r['parent_id']]['children'][(int)$r['id']] = $r;
            }
        }
        return $tree;
    }

    public function index(): void
    {
        $w = ['1=1'];
        $p = [];
        if ($q = input_str('q', 100)) {
            $like = '%' . str_replace(['%', '_'], ['\%', '\_'], $q) . '%';
            $w[] = '(p.name LIKE ? OR p.sku LIKE ? OR p.brand LIKE ? OR p.hsn_code LIKE ?)';
            array_push($p, $like, $like, $like, $like);
        }
        if ($c = input_int('category_id')) {
            $w[] = '(p.category_id = ? OR p.subcategory_id = ?)';
            array_push($p, $c, $c);
        }
        if ($s = input_in('status', array_keys(lists('product_status')))) {
            $w[] = 'p.status = ?';
            $p[] = $s;
        } elseif (!input('status')) {
            $w[] = "p.status <> 'discontinued'";
        }
        if ($b = input_str('brand', 80)) {
            $w[] = 'p.brand = ?';
            $p[] = $b;
        }
        $stockJoin = 'LEFT JOIN (SELECT product_id, SUM(qty_on_hand) on_hand, SUM(qty_reserved) reserved FROM inventory GROUP BY product_id) st ON st.product_id = p.id';
        if (input('stock') === 'low') {
            $w[] = 'p.min_stock > 0 AND COALESCE(st.on_hand,0) - COALESCE(st.reserved,0) <= p.min_stock';
        } elseif (input('stock') === 'out') {
            $w[] = 'COALESCE(st.on_hand,0) - COALESCE(st.reserved,0) <= 0';
        }
        $where = implode(' AND ', $w);
        $from = "FROM products p $stockJoin LEFT JOIN product_categories c ON c.id = p.category_id LEFT JOIN product_categories sc ON sc.id = p.subcategory_id";
        $page = paginate("SELECT COUNT(*) $from WHERE $where",
            "SELECT p.*, c.name category, sc.name subcategory, COALESCE(st.on_hand,0) on_hand, COALESCE(st.reserved,0) reserved,
                (SELECT file_path FROM product_images i WHERE i.product_id = p.id ORDER BY i.is_primary DESC, i.sort_order, i.id LIMIT 1) image
             $from WHERE $where ORDER BY " . (['name' => 'p.name', 'price' => 'p.selling_price', 'stock' => 'on_hand', 'new' => 'p.id'][input('sort', 'name')] ?? 'p.name') . (input('dir') === 'desc' ? ' DESC' : ' ASC'), $p, 30);
        $this->render('products/index', ['page' => $page, 'tree' => self::categoryTree(), 'brands' => DB::col('SELECT DISTINCT brand FROM products WHERE brand IS NOT NULL AND brand <> "" ORDER BY brand')], ['title' => 'Products & Equipment', 'active' => 'products']);
    }

    public function create(): void
    {
        Auth::require('products.manage');
        $this->form(['gst_rate' => 18, 'unit' => 'Nos', 'status' => 'active', 'category_id' => input_int('category_id')], []);
    }

    public function edit(): void
    {
        Auth::require('products.manage');
        $p = DB::row('SELECT * FROM products WHERE id = ?', [$this->id()]) ?? abort(404);
        $this->form($p, DB::all('SELECT * FROM product_images WHERE product_id = ? ORDER BY is_primary DESC, sort_order, id', [$p['id']]));
    }

    private function form(array $p, array $images): void
    {
        $this->render('products/form', [
            'p' => $p, 'images' => $images, 'tree' => self::categoryTree(),
            'warehouses' => DB::pairs('SELECT id, name FROM warehouses WHERE is_active = 1 ORDER BY is_default DESC, name'),
            'suppliers' => DB::pairs('SELECT id, name FROM suppliers WHERE is_active = 1 ORDER BY name'),
        ], ['title' => empty($p['id']) ? 'New product' : 'Edit ' . $p['sku'], 'active' => 'products']);
    }

    private static function clean(array $in): array
    {
        $num = static function ($v): ?float {
            $v = str_replace([',', ' ', '₹', '%'], '', (string)($v ?? ''));
            return $v === '' ? null : (is_numeric($v) ? round((float)$v, 2) : -1.0);
        };
        $d = [
            'sku' => strtoupper(trim(mb_substr((string)($in['sku'] ?? ''), 0, 60))),
            'name' => trim(mb_substr((string)($in['name'] ?? ''), 0, 200)),
            'brand' => trim(mb_substr((string)($in['brand'] ?? ''), 0, 80)) ?: null,
            'category_id' => !empty($in['category_id']) ? (int)$in['category_id'] : null,
            'subcategory_id' => !empty($in['subcategory_id']) ? (int)$in['subcategory_id'] : null,
            'description' => trim((string)($in['description'] ?? '')) ?: null,
            'specifications' => trim((string)($in['specifications'] ?? '')) ?: null,
            'hsn_code' => trim(mb_substr((string)($in['hsn_code'] ?? ''), 0, 12)) ?: null,
            'unit' => trim(mb_substr((string)($in['unit'] ?? 'Nos'), 0, 20)) ?: 'Nos',
            'selling_price' => $num($in['selling_price'] ?? null) ?? 0.0,
            'mrp' => $num($in['mrp'] ?? null) ?? 0.0,
            'dealer_price' => $num($in['dealer_price'] ?? null) ?? 0.0,
            'wholesale_price' => $num($in['wholesale_price'] ?? null) ?? 0.0,
            'gst_rate' => $num($in['gst_rate'] ?? null) ?? 18.0,
            'min_stock' => max(0, (int)($in['min_stock'] ?? 0)),
            'status' => in_array($in['status'] ?? '', ['active', 'inactive', 'discontinued'], true) ? $in['status'] : 'active',
            'warranty_months' => max(0, (int)($in['warranty_months'] ?? 0)),
            'installation_required' => !empty($in['installation_required']) && !in_array(strtolower((string)$in['installation_required']), ['0', 'no', 'n', 'false'], true) ? 1 : 0,
            'delivery_info' => trim(mb_substr((string)($in['delivery_info'] ?? ''), 0, 255)) ?: null,
            'weight_kg' => $num($in['weight_kg'] ?? null),
        ];
        $v = new Validator();
        $v->required('sku', $d['sku'], 'SKU')->required('name', $d['name'], 'Product name');
        foreach (['selling_price' => 'Selling price', 'mrp' => 'MRP', 'dealer_price' => 'Dealer price', 'wholesale_price' => 'Wholesale price'] as $f => $label) {
            if ($d[$f] < 0) {
                $v->add($f, $label . ' must be a positive number.');
            }
        }
        if (!in_array((float)$d['gst_rate'], array_map('floatval', Gst::RATES), true)) {
            $v->add('gst_rate', 'GST rate must be one of 0, 0.25, 3, 5, 12, 18 or 28%.');
        }
        if ($d['mrp'] > 0 && $d['selling_price'] > $d['mrp']) {
            $v->add('selling_price', 'Selling price is higher than MRP.');
        }
        if ($d['sku'] !== '' && !preg_match('/^[A-Z0-9][A-Z0-9\-_\/.]*$/', $d['sku'])) {
            $v->add('sku', 'SKU may contain letters, numbers, - _ / and . only.');
        }
        if ($d['subcategory_id'] && !$d['category_id']) {
            $d['category_id'] = DB::val('SELECT parent_id FROM product_categories WHERE id = ?', [$d['subcategory_id']]) ?: null;
        }
        return [$d, $v->errors];
    }

    public function save(): void
    {
        Auth::require('products.manage');
        $id = input_int('id');
        [$d, $errors] = self::clean($_POST);
        // Minimum and maximum selling prices: only for people who manage pricing.
        if (Auth::can('pricing.manage') && array_key_exists('min_selling_price', $_POST)) {
            foreach (['min_selling_price' => 'Minimum selling price', 'max_selling_price' => 'Maximum selling price'] as $f => $label) {
                $raw = str_replace([',', ' ', '₹'], '', (string)($_POST[$f] ?? ''));
                $d[$f] = $raw === '' ? null : (is_numeric($raw) && (float)$raw >= 0 ? round((float)$raw, 2) : -1.0);
                if ($d[$f] !== null && $d[$f] < 0) {
                    $errors[$f] = $label . ' must be a positive number or empty.';
                }
            }
            if (!$errors && $d['min_selling_price'] !== null && $d['min_selling_price'] > $d['selling_price']) {
                $errors['min_selling_price'] = 'The minimum cannot be higher than the selling price.';
            }
            if (!$errors && $d['max_selling_price'] !== null && $d['max_selling_price'] < $d['selling_price']) {
                $errors['max_selling_price'] = 'The maximum cannot be lower than the selling price.';
            }
        }
        if (!$errors && DB::val('SELECT id FROM products WHERE sku = ?' . ($id ? ' AND id <> ?' : ''), $id ? [$d['sku'], $id] : [$d['sku']])) {
            $errors['sku'] = 'This SKU is already used by another product.';
        }
        if ($errors) {
            json_fail('Please correct the highlighted fields.', $errors);
        }
        $files = $this->uploadedImages();
        $id = DB::tx(function () use ($id, $d, $files) {
            if ($id) {
                $old = DB::row('SELECT * FROM products WHERE id = ?', [$id]) ?? abort(404);
                [$o, $n] = diff_values($old, $d);
                DB::update('products', $d, 'id = ?', [$id]);
                $priceFields = ['selling_price', 'mrp', 'dealer_price', 'wholesale_price', 'gst_rate', 'min_selling_price', 'max_selling_price'];
                if (array_intersect(array_keys($n), $priceFields)) {
                    audit('price_change', 'product', $id, array_intersect_key($o, array_flip($priceFields)), array_intersect_key($n, array_flip($priceFields)));
                }
            } else {
                $d['created_by'] = Auth::id();
                $id = DB::insert('products', $d);
                $open = (int)input_int('opening_stock');
                if ($open > 0) {
                    Inventory::move($id, (int)(input_int('warehouse_id') ?: Inventory::defaultWarehouse()), 'opening', $open, ['note' => 'Opening stock on product creation', 'reference_type' => 'product', 'reference_id' => $id]);
                }
                if ($sup = input_int('supplier_id')) {
                    DB::run('INSERT IGNORE INTO supplier_products (supplier_id, product_id, cost_price, is_preferred) VALUES (?, ?, ?, 1)', [$sup, $id, (float)(input_dec('cost_price') ?? 0)]);
                }
            }
            $hasPrimary = (bool)DB::val('SELECT 1 FROM product_images WHERE product_id = ? AND is_primary = 1', [$id]);
            foreach ($files as $i => $path) {
                DB::insert('product_images', ['product_id' => $id, 'file_path' => $path, 'is_primary' => !$hasPrimary && $i === 0 ? 1 : 0, 'sort_order' => $i]);
            }
            return $id;
        });
        flash('success', 'Product saved' . ($files ? ' with ' . count($files) . ' image(s)' : '') . '.');
        json_ok('', ['redirect' => url('products/view', ['id' => $id])]);
    }

    /** Validates and stores uploaded product images; returns relative paths. */
    private function uploadedImages(): array
    {
        $out = [];
        $f = $_FILES['images'] ?? null;
        if (!$f || !is_array($f['name'])) {
            return $out;
        }
        foreach ($f['name'] as $i => $name) {
            if (($f['error'][$i] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) {
                continue;
            }
            try {
                $out[] = Uploader::image(['name' => $name, 'type' => $f['type'][$i], 'tmp_name' => $f['tmp_name'][$i], 'error' => $f['error'][$i], 'size' => $f['size'][$i]], 'uploads/products');
            } catch (DomainException $e) {
                foreach ($out as $p) {
                    Uploader::deletePublic($p);
                }
                json_fail('Image “' . $name . '”: ' . $e->getMessage(), ['images' => $e->getMessage()]);
            }
            if (count($out) >= 10) {
                break;
            }
        }
        return $out;
    }

    public function view(): void
    {
        $p = DB::row('SELECT p.*, c.name category, sc.name subcategory FROM products p LEFT JOIN product_categories c ON c.id = p.category_id LEFT JOIN product_categories sc ON sc.id = p.subcategory_id WHERE p.id = ?', [$this->id()]) ?? abort(404);
        $id = (int)$p['id'];
        $this->render('products/view', [
            'p' => $p,
            'images' => DB::all('SELECT * FROM product_images WHERE product_id = ? ORDER BY is_primary DESC, sort_order, id', [$id]),
            'stock' => DB::all('SELECT i.*, w.name warehouse FROM inventory i JOIN warehouses w ON w.id = i.warehouse_id WHERE i.product_id = ? ORDER BY w.is_default DESC, w.name', [$id]),
            'totals' => Inventory::totals($id),
            'suppliers' => DB::all('SELECT sp.*, s.name supplier, s.phone FROM supplier_products sp JOIN suppliers s ON s.id = sp.supplier_id WHERE sp.product_id = ? ORDER BY sp.is_preferred DESC, s.name', [$id]),
            'sales' => DB::row("SELECT COUNT(DISTINCT o.id) orders, COALESCE(SUM(oi.qty),0) qty, COALESCE(SUM(oi.taxable_amount),0) value FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.product_id = ? AND o.status <> 'cancelled'", [$id]),
            'quoted' => (int)DB::val('SELECT COUNT(DISTINCT quotation_id) FROM quotation_items WHERE product_id = ?', [$id]),
        ], ['title' => $p['name'], 'active' => 'products']);
    }

    public function delete(): void
    {
        Auth::require('products.manage');
        $p = DB::row('SELECT * FROM products WHERE id = ?', [$this->id()]) ?? json_fail('Product not found.');
        $used = DB::val('SELECT 1 FROM quotation_items WHERE product_id = ? UNION SELECT 1 FROM order_items WHERE product_id = ? UNION SELECT 1 FROM stock_movements WHERE product_id = ? LIMIT 1', [$p['id'], $p['id'], $p['id']]);
        if ($used) {
            DB::update('products', ['status' => 'discontinued'], 'id = ?', [$p['id']]);
            audit('discontinue', 'product', (int)$p['id'], ['status' => $p['status']], ['status' => 'discontinued']);
            json_ok('This product is used in quotations, orders or stock history, so it was marked Discontinued instead of deleted.', ['reload' => true]);
        }
        foreach (DB::col('SELECT file_path FROM product_images WHERE product_id = ?', [$p['id']]) as $img) {
            Uploader::deletePublic($img);
        }
        DB::run('DELETE FROM products WHERE id = ?', [$p['id']]);
        audit('delete', 'product', (int)$p['id'], ['sku' => $p['sku'], 'name' => $p['name']], null);
        flash('success', 'Product deleted.');
        json_ok('', ['redirect' => url('products')]);
    }

    public function image_delete(): void
    {
        Auth::require('products.manage');
        $img = DB::row('SELECT * FROM product_images WHERE id = ?', [$this->id()]) ?? json_fail('Image not found.');
        DB::run('DELETE FROM product_images WHERE id = ?', [$img['id']]);
        Uploader::deletePublic($img['file_path']);
        if ((int)$img['is_primary']) {
            DB::run('UPDATE product_images SET is_primary = 1 WHERE product_id = ? ORDER BY sort_order, id LIMIT 1', [$img['product_id']]);
        }
        json_ok('Image removed.', ['reload' => true]);
    }

    public function image_primary(): void
    {
        Auth::require('products.manage');
        $img = DB::row('SELECT * FROM product_images WHERE id = ?', [$this->id()]) ?? json_fail('Image not found.');
        DB::run('UPDATE product_images SET is_primary = (id = ?) WHERE product_id = ?', [$img['id'], $img['product_id']]);
        json_ok('Main image updated.', ['reload' => true]);
    }

    // ----------------------------------------------------------- categories
    public function categories(): void
    {
        $rows = DB::all('SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id OR p.subcategory_id = c.id) products FROM product_categories c ORDER BY c.parent_id IS NOT NULL, c.sort_order, c.name');
        $this->render('products/categories', ['rows' => $rows, 'parents' => DB::pairs('SELECT id, name FROM product_categories WHERE parent_id IS NULL ORDER BY sort_order, name')], ['title' => 'Product categories', 'active' => 'products']);
    }

    public function category_save(): void
    {
        Auth::require('products.manage');
        $name = input_str('name', 100);
        if (!$name) {
            json_fail('Enter a category name.', ['name' => 'Required']);
        }
        $parent = input_int('parent_id') ?: null;
        $id = input_int('id');
        if ($id && $parent === $id) {
            json_fail('A category cannot be its own parent.');
        }
        if ($parent && DB::val('SELECT parent_id FROM product_categories WHERE id = ?', [$parent])) {
            json_fail('Only two levels are supported: category and subcategory.');
        }
        $slug = slugify(($parent ? DB::val('SELECT slug FROM product_categories WHERE id = ?', [$parent]) . '-' : '') . $name);
        $data = ['name' => $name, 'parent_id' => $parent, 'description' => input_str('description', 255), 'sort_order' => (int)input_int('sort_order'), 'is_active' => input('is_active', '1') ? 1 : 0];
        if ($id) {
            DB::update('product_categories', $data, 'id = ?', [$id]);
        } else {
            $base = $slug;
            for ($i = 2; DB::val('SELECT 1 FROM product_categories WHERE slug = ?', [$slug]); $i++) {
                $slug = $base . '-' . $i;
            }
            DB::insert('product_categories', $data + ['slug' => $slug]);
        }
        json_ok('Category saved.', ['reload' => true]);
    }

    public function category_delete(): void
    {
        Auth::require('products.manage');
        $id = $this->id();
        if (DB::val('SELECT 1 FROM products WHERE category_id = ? OR subcategory_id = ? LIMIT 1', [$id, $id])) {
            json_fail('This category has products. Move them first or mark the category inactive.');
        }
        if (DB::val('SELECT 1 FROM product_categories WHERE parent_id = ? LIMIT 1', [$id])) {
            json_fail('Delete or move its subcategories first.');
        }
        DB::run('DELETE FROM product_categories WHERE id = ?', [$id]);
        json_ok('Category deleted.', ['reload' => true]);
    }

    /**
     * Deletes several categories at once: the ticked ones (ids) or every category without products (mode=empty).
     * Categories that still have products, or keep a subcategory that is not being deleted, are skipped and named.
     */
    public function category_bulk_delete(): void
    {
        Auth::require('products.manage');
        $all = DB::all('SELECT c.id, c.parent_id, c.name, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id OR p.subcategory_id = c.id) products FROM product_categories c');
        $byId = $children = [];
        foreach ($all as $c) {
            $byId[(int)$c['id']] = $c;
            if ($c['parent_id'] !== null) {
                $children[(int)$c['parent_id']][] = (int)$c['id'];
            }
        }
        if (input('mode') === 'empty') {
            $want = array_keys(array_filter($byId, fn($c) => (int)$c['products'] === 0));
            if (!$want) {
                json_fail('Every category has products, so there is nothing to delete.');
            }
        } else {
            $want = array_values(array_filter(input_ids('ids'), fn($id) => isset($byId[$id])));
            if (!$want) {
                json_fail('Select at least one category.');
            }
        }
        $subs = $parents = $skipped = [];
        foreach ($want as $id) {
            $c = $byId[$id];
            if ((int)$c['products'] > 0) {
                $skipped[] = $c['name'] . ' (' . (int)$c['products'] . ' products)';
            } elseif ($c['parent_id'] !== null) {
                $subs[$id] = $c['name'];
            }
        }
        foreach ($want as $id) {
            $c = $byId[$id];
            if ($c['parent_id'] !== null || (int)$c['products'] > 0) {
                continue;
            }
            if (array_diff($children[$id] ?? [], array_keys($subs))) {
                $skipped[] = $c['name'] . ' (keeps subcategories)';
                continue;
            }
            $parents[$id] = $c['name'];
        }
        $deleted = 0;
        if ($subs || $parents) {
            $deleted = DB::tx(function () use ($subs, $parents) {
                $n = 0;
                // Subcategories first: the parent link is ON DELETE RESTRICT. The NOT EXISTS re-check guards against a product added meanwhile.
                foreach ([array_keys($subs), array_keys($parents)] as $ids) {
                    if ($ids) {
                        $p = [];
                        $in = DB::in($ids, $p);
                        $n += DB::run("DELETE FROM product_categories WHERE id IN ($in) AND NOT EXISTS (SELECT 1 FROM products p WHERE p.category_id = product_categories.id OR p.subcategory_id = product_categories.id)", $p)->rowCount();
                    }
                }
                return $n;
            });
            audit('bulk_delete', 'product_categories', null, null, ['deleted' => $deleted, 'names' => array_values($parents + $subs)]);
        }
        $list = static fn(array $names) => implode(', ', array_slice($names, 0, 6)) . (count($names) > 6 ? ' and ' . (count($names) - 6) . ' more' : '');
        if (!$deleted) {
            json_fail('Nothing was deleted. Still in use: ' . $list($skipped) . '. Move those products first, or mark the category inactive.');
        }
        $msg = 'Deleted ' . $deleted . ' ' . ($deleted === 1 ? 'category' : 'categories') . '.';
        if ($skipped) {
            $msg .= ' Kept ' . count($skipped) . ' that are still in use: ' . $list($skipped) . '.';
        }
        json_ok($msg, ['reload' => true, 'toast' => $skipped ? 'warning' : 'success']);
    }

    // ------------------------------------------------------- import/export
    public function import(): void
    {
        Auth::require('products.import');
        if (!is_post()) {
            $this->render('products/import', ['warehouses' => DB::pairs('SELECT id, name FROM warehouses WHERE is_active = 1')], ['title' => 'Import products', 'active' => 'products']);
            return;
        }
        $file = $_FILES['file'] ?? null;
        if (!$file || ($file['error'] ?? 1) !== UPLOAD_ERR_OK) {
            json_fail('Choose a CSV or Excel (.xlsx) file.');
        }
        try {
            $rows = Spreadsheet::read($file['tmp_name'], (string)$file['name']);
        } catch (DomainException $e) {
            json_fail($e->getMessage());
        }
        if (count($rows) < 2) {
            json_fail('The file has no data rows.');
        }
        $map = Spreadsheet::mapHeaders(array_shift($rows), self::IMPORT_FIELDS);
        if (!isset($map['sku'], $map['name'])) {
            json_fail('The header row must include "SKU" and "Product Name".');
        }
        $update = input('existing') === 'update';
        $wh = (int)(input_int('warehouse_id') ?: Inventory::defaultWarehouse());
        $cats = [];
        foreach (DB::all('SELECT id, parent_id, LOWER(name) n FROM product_categories') as $c) {
            $cats[($c['parent_id'] ?? 0) . ':' . $c['n']] = (int)$c['id'];
        }
        $created = $updated = $skipped = 0;
        $errors = [];
        $started = microtime(true);
        @set_time_limit(300);
        $limit = (int)ini_get('max_execution_time');
        // Image downloads are slow; stop early enough to finish the response. Re-running the import fetches the rest.
        $imageBudget = $limit === 0 || $limit >= 300 ? 240.0 : max(8.0, $limit - 12.0);
        $fetchImages = (bool)input('fetch_images') && (isset($map['image_url']) || isset($map['image_file']));
        $setStock = $update && (bool)input('set_stock') && isset($map['opening_stock']);
        if ($setStock && !Auth::can('inventory.adjust')) {
            json_fail('Setting stock from an import needs the “Adjust stock” permission.');
        }
        $img = ['linked' => 0, 'downloaded' => 0, 'failed' => 0, 'pending' => 0, 'missing_local' => 0];
        $stockSet = 0;
        foreach ($rows as $i => $r) {
            $line = $i + 2;
            $in = [];
            foreach ($map as $f => $col) {
                $in[$f] = isset($r[$col]) ? trim((string)$r[$col]) : null;
            }
            if (($in['sku'] ?? '') === '' && ($in['name'] ?? '') === '') {
                continue;
            }
            if (!empty($in['category'])) {
                $key = '0:' . strtolower($in['category']);
                if (!isset($cats[$key])) {
                    $cats[$key] = DB::insert('product_categories', ['name' => mb_substr($in['category'], 0, 100), 'slug' => slugify($in['category']) . '-' . substr(bin2hex(random_bytes(2)), 0, 4)]);
                }
                $in['category_id'] = $cats[$key];
                if (!empty($in['subcategory'])) {
                    $sk = $in['category_id'] . ':' . strtolower($in['subcategory']);
                    if (!isset($cats[$sk])) {
                        $cats[$sk] = DB::insert('product_categories', ['parent_id' => $in['category_id'], 'name' => mb_substr($in['subcategory'], 0, 100), 'slug' => slugify($in['category'] . '-' . $in['subcategory']) . '-' . substr(bin2hex(random_bytes(2)), 0, 4)]);
                    }
                    $in['subcategory_id'] = $cats[$sk];
                }
            }
            if (isset($in['status'])) {
                $in['status'] = strtolower($in['status']);
            }
            [$d, $errs] = self::clean($in);
            if ($errs) {
                $errors[] = 'Row ' . $line . ': ' . implode(' ', $errs);
                $skipped++;
                continue;
            }
            $existing = DB::val('SELECT id FROM products WHERE sku = ?', [$d['sku']]);
            try {
                if ($existing) {
                    if (!$update) {
                        $skipped++;
                        $errors[] = 'Row ' . $line . ': SKU ' . $d['sku'] . ' already exists (skipped).';
                        continue;
                    }
                    DB::update('products', $d, 'id = ?', [$existing]);
                    $pid = (int)$existing;
                    $updated++;
                } else {
                    $pid = DB::insert('products', $d + ['created_by' => Auth::id()]);
                    $open = self::wholeNumber($in['opening_stock'] ?? null) ?? 0;
                    if ($open > 0) {
                        Inventory::move($pid, $wh, 'opening', $open, ['note' => 'Opening stock (import)']);
                    }
                    $created++;
                }
            } catch (Throwable $e) {
                $skipped++;
                $errors[] = 'Row ' . $line . ': could not be saved.';
                app_log('error', 'Product import row ' . $line . ': ' . $e->getMessage());
                continue;
            }
            if ($existing && $setStock) {
                $target = self::wholeNumber($in['opening_stock'] ?? null);
                if ($target === null) {
                    if (($in['opening_stock'] ?? '') !== '') {
                        $errors[] = 'Row ' . $line . ': Opening Stock must be a whole number – stock not changed.';
                    }
                } else {
                    try {
                        $now = (int)DB::val('SELECT qty_on_hand FROM inventory WHERE product_id = ? AND warehouse_id = ?', [$pid, $wh]);
                        if ($target !== $now) {
                            Inventory::move($pid, $wh, $target > $now ? 'adjust_in' : 'adjust_out', abs($target - $now), ['note' => 'Stock set to ' . $target . ' by product import']);
                            $stockSet++;
                        }
                    } catch (Throwable $e) {
                        $errors[] = 'Row ' . $line . ': stock not changed – ' . rtrim($e instanceof DomainException ? $e->getMessage() : 'stock update failed', '.') . '.';
                        app_log('error', 'Product import stock row ' . $line . ': ' . $e->getMessage());
                    }
                }
            }
            if (!$fetchImages || DB::val('SELECT 1 FROM product_images WHERE product_id = ? LIMIT 1', [$pid])) {
                continue;
            }
            // 1) "Image File": a picture already on this server (e.g. an image pack extracted into public_html/uploads/products/).
            $file = (string)($in['image_file'] ?? '');
            $url = (string)($in['image_url'] ?? '');
            if ($file !== '') {
                $path = Uploader::existingPublicImage($file);
                if ($path !== null) {
                    DB::insert('product_images', ['product_id' => $pid, 'file_path' => $path, 'is_primary' => 1, 'sort_order' => 0]);
                    $img['linked']++;
                    continue;
                }
                if ($url === '') {
                    $img['failed']++;
                    $errors[] = 'Row ' . $line . ': image file ' . $file . ' was not found on the server (or is not a JPG, PNG, WEBP or GIF).';
                    continue;
                }
                $img['missing_local']++;
            }
            // 2) "Image URL": download, check and re-encode.
            if ($url === '') {
                continue;
            }
            if (microtime(true) - $started > $imageBudget) {
                $img['pending']++;
                continue;
            }
            try {
                $path = Uploader::imageFromUrl($url, 'uploads/products');
                DB::insert('product_images', ['product_id' => $pid, 'file_path' => $path, 'is_primary' => 1, 'sort_order' => 0]);
                $img['downloaded']++;
            } catch (Throwable $e) {
                $img['failed']++;
                if (count($errors) < 200) {
                    $errors[] = 'Row ' . $line . ': image not imported – ' . rtrim($e instanceof DomainException ? $e->getMessage() : 'download failed', '.') . '.';
                }
            }
        }
        audit('import', 'products', null, null, compact('created', 'updated', 'skipped') + ['images' => $img, 'stock_set' => $stockSet]);
        $msg = "Import finished: $created created, $updated updated, $skipped skipped.";
        if ($setStock) {
            $msg .= ' Stock changed on ' . $stockSet . ' products.';
        }
        if ($fetchImages) {
            $msg .= ' Images: ' . ($img['linked'] + $img['downloaded']) . ' added' . ($img['failed'] ? ', ' . $img['failed'] . ' failed' : '') . '.';
            if ($img['missing_local']) {
                $msg .= ' ' . $img['missing_local'] . ' image files were not on the server, so the Image URL was used instead.';
            }
            if ($img['pending']) {
                $msg .= ' ' . $img['pending'] . ' images are still waiting (time limit reached) – import the same file again with “Update the product” selected to fetch the rest.';
            }
        }
        json_response(['ok' => true, 'message' => $msg, 'summary' => ['created' => $created, 'skipped' => $skipped, 'flagged' => $updated, 'images' => $img['linked'] + $img['downloaded'], 'images_pending' => $img['pending'], 'stock_set' => $setStock ? $stockSet : null], 'errors' => array_slice($errors, 0, 200)]);
    }

    /** "50", "50.0" or 50 gives 50; blank, negative or fractional values give null. */
    private static function wholeNumber(mixed $v): ?int
    {
        $v = trim((string)$v);
        if ($v === '' || !is_numeric($v) || (float)$v < 0 || (float)$v != floor((float)$v)) {
            return null;
        }
        return (int)$v;
    }

    public function template(): void
    {
        Auth::require('products.import');
        Spreadsheet::download('product-import-template',
            ['SKU', 'Product Name', 'Brand', 'Category', 'Subcategory', 'Description', 'Specifications', 'HSN Code', 'Unit', 'Selling Price', 'MRP', 'Dealer Price', 'Wholesale Price', 'GST Rate', 'Minimum Stock', 'Status', 'Warranty Months', 'Installation Required', 'Delivery Info', 'Opening Stock', 'Weight (kg)', 'Image URL'],
            [['TM-C900', 'Commercial Treadmill C900', 'IvoryFit', 'Cardio Equipment', 'Commercial Treadmills', '4 HP AC motor, 22" running area', "Motor: 4 HP AC\nSpeed: 1-20 km/h\nMax user: 180 kg", '95069110', 'Nos', '245000', '289000', '210000', '198000', '18', '2', 'active', '24', 'Yes', 'Delivered in 2-3 weeks', '5', '165', 'https://www.example.com/images/tm-c900.jpg']],
            input('format') === 'xlsx' ? 'xlsx' : 'csv');
    }

    public function export(): void
    {
        Auth::require('products.import');
        $cost = Auth::can('products.view_cost');
        $rows = DB::run('SELECT p.sku, p.name, p.brand, c.name category, sc.name subcategory, p.description, p.specifications, p.hsn_code, p.unit, p.selling_price, p.mrp, '
            . ($cost ? 'p.dealer_price, p.wholesale_price, ' : '') . 'p.gst_rate, p.min_stock, p.status, p.warranty_months, IF(p.installation_required, "Yes", "No"), p.delivery_info,
            (SELECT COALESCE(SUM(qty_on_hand),0) FROM inventory WHERE product_id = p.id) stock, p.weight_kg,
            (SELECT i.file_path FROM product_images i WHERE i.product_id = p.id ORDER BY i.is_primary DESC, i.sort_order, i.id LIMIT 1) image
            FROM products p LEFT JOIN product_categories c ON c.id = p.category_id LEFT JOIN product_categories sc ON sc.id = p.subcategory_id ORDER BY p.name');
        $h = ['SKU', 'Product Name', 'Brand', 'Category', 'Subcategory', 'Description', 'Specifications', 'HSN Code', 'Unit', 'Selling Price', 'MRP'];
        if ($cost) {
            array_push($h, 'Dealer Price', 'Wholesale Price');
        }
        array_push($h, 'GST Rate', 'Minimum Stock', 'Status', 'Warranty Months', 'Installation Required', 'Delivery Info', 'Stock On Hand', 'Weight (kg)', 'Image URL');
        $root = rtrim((string)config('app_url', ''), '/');
        $gen = (function () use ($rows, $root) {
            while ($r = $rows->fetch(PDO::FETCH_NUM)) {
                $last = count($r) - 1;
                $r[$last] = $r[$last] ? $root . '/' . ltrim((string)$r[$last], '/') : '';
                yield $r;
            }
        })();
        Spreadsheet::download('products', $h, $gen, input('format') === 'xlsx' ? 'xlsx' : 'csv');
    }

    /** JSON for the quotation builder product picker. */
    public function lookup(): void
    {
        $q = '%' . str_replace(['%', '_'], ['\%', '\_'], (string)input('q', '')) . '%';
        $rows = DB::all("SELECT p.id, p.sku, p.name, p.brand, p.description, p.hsn_code, p.unit, p.selling_price, p.dealer_price, p.wholesale_price, p.gst_rate, p.installation_required,
                (SELECT COALESCE(SUM(qty_on_hand - qty_reserved),0) FROM inventory WHERE product_id = p.id) available
            FROM products p WHERE p.status = 'active' AND (p.name LIKE ? OR p.sku LIKE ? OR p.brand LIKE ?) ORDER BY p.name LIMIT 25", [$q, $q, $q]);
        $cost = Auth::can('products.view_cost');
        json_response(['ok' => true, 'items' => array_map(fn($r) => [
            'value' => $r['id'], 'text' => $r['name'], 'sub' => $r['sku'] . ($r['brand'] ? ' · ' . $r['brand'] : '') . ' · ' . inr($r['selling_price']) . ' · ' . (int)$r['available'] . ' available',
            'sku' => $r['sku'], 'name' => $r['name'], 'description' => (string)$r['description'], 'hsn' => (string)$r['hsn_code'], 'unit' => $r['unit'],
            'price' => (float)$r['selling_price'], 'dealer_price' => $cost ? (float)$r['dealer_price'] : null, 'wholesale_price' => $cost ? (float)$r['wholesale_price'] : null,
            'gst' => (float)$r['gst_rate'], 'available' => (int)$r['available'],
        ], $rows)]);
    }
}
