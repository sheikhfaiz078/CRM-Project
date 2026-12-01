<?php
declare(strict_types=1);

/**
 * Product Pricing (Avon Fitness edition): pricing rules (customer, customer category, product,
 * category, quantity bands, promotions with dates) and a price check. Everyone who can see the
 * catalogue can see the rules and check prices; changing them needs pricing.manage. Minimum and
 * maximum selling prices are set on each product. Saved quotations keep their prices.
 */
final class PricingController extends Controller
{
    protected array $perm = ['products.view'];
    protected array $postOnly = ['save', 'delete', 'toggle'];

    public function index(): void
    {
        $w = ['1=1'];
        $p = [];
        $state = input_in('state', ['current', 'scheduled', 'ended', 'off'], '');
        $today = today();
        if ($state === 'current') {
            $w[] = 'r.is_active = 1 AND (r.starts_on IS NULL OR r.starts_on <= ?) AND (r.ends_on IS NULL OR r.ends_on >= ?)';
            array_push($p, $today, $today);
        } elseif ($state === 'scheduled') {
            $w[] = 'r.is_active = 1 AND r.starts_on > ?';
            $p[] = $today;
        } elseif ($state === 'ended') {
            $w[] = 'r.ends_on < ?';
            $p[] = $today;
        } elseif ($state === 'off') {
            $w[] = 'r.is_active = 0';
        }
        if ($pid = input_int('product_id')) {
            $w[] = 'r.product_id = ?';
            $p[] = $pid;
        }
        $from = 'FROM product_price_rules r LEFT JOIN products pr ON pr.id = r.product_id LEFT JOIN product_categories c ON c.id = r.category_id
            LEFT JOIN customers cu ON cu.id = r.customer_id LEFT JOIN users u ON u.id = r.created_by';
        $where = implode(' AND ', $w);
        $page = paginate("SELECT COUNT(*) $from WHERE $where",
            "SELECT r.*, pr.name product_name, pr.sku, c.name category_name, cu.name customer_name, cu.customer_code, u.name creator $from WHERE $where ORDER BY r.is_active DESC, r.id DESC",
            $p, 50);
        $product = $pid ? DB::row('SELECT id, name, sku FROM products WHERE id = ?', [$pid]) : null;
        $this->render('pricing/index', ['page' => $page, 'state' => $state, 'product' => $product, 'today' => $today],
            ['title' => 'Product pricing', 'active' => 'pricing']);
    }

    public function form(): void
    {
        Auth::require('pricing.manage');
        $rule = ['min_qty' => 1, 'is_active' => 1, 'is_promotion' => 0, 'discount_percent' => null, 'price' => null];
        if ($id = input_int('id')) {
            $rule = DB::row('SELECT * FROM product_price_rules WHERE id = ?', [$id]) ?? abort(404);
        }
        $product = !empty($rule['product_id']) ? DB::row('SELECT id, name, sku FROM products WHERE id = ?', [$rule['product_id']]) : null;
        $customer = !empty($rule['customer_id']) ? DB::row('SELECT id, name, customer_code FROM customers WHERE id = ?', [$rule['customer_id']]) : null;
        $categories = DB::pairs("SELECT c.id, IF(pc.name IS NULL, c.name, CONCAT(pc.name, ' / ', c.name)) FROM product_categories c LEFT JOIN product_categories pc ON pc.id = c.parent_id ORDER BY COALESCE(pc.name, c.name), pc.name IS NOT NULL, c.name");
        $this->modal('pricing/_form', ['rule' => $rule, 'product' => $product, 'customer' => $customer, 'categories' => $categories]);
    }

    public function save(): void
    {
        Auth::require('pricing.manage');
        $v = new Validator();
        $name = input_str('name', 120);
        $v->required('name', $name, 'Rule name');
        $scope = input_in('scope', ['all', 'product', 'category'], 'all');
        $audience = input_in('audience', ['everyone', 'category', 'customer'], 'everyone');
        $kind = input_in('kind', ['discount', 'price'], 'discount');
        $amount = input_dec('amount');
        $minQty = input_dec('min_qty') ?? 1.0;
        $maxQty = input_dec('max_qty');
        $data = [
            'name' => $name,
            'product_id' => $scope === 'product' ? input_int('product_id') : null,
            'category_id' => $scope === 'category' ? input_int('category_id') : null,
            'customer_id' => $audience === 'customer' ? input_int('customer_id') : null,
            'customer_category' => $audience === 'category' ? input_in('customer_category', array_keys(lists('customer_category'))) : null,
            'min_qty' => $minQty,
            'max_qty' => $maxQty,
            'price' => $kind === 'price' ? $amount : null,
            'discount_percent' => $kind === 'discount' ? $amount : null,
            'is_promotion' => input('is_promotion') ? 1 : 0,
            'starts_on' => input_date('starts_on'),
            'ends_on' => input_date('ends_on'),
            'is_active' => input('is_active') ? 1 : 0,
        ];
        if ($scope === 'product' && !$data['product_id']) {
            $v->add('product_id', 'Choose the product.');
        }
        if ($scope === 'category' && !$data['category_id']) {
            $v->add('category_id', 'Choose the category.');
        }
        if ($audience === 'customer' && !$data['customer_id']) {
            $v->add('customer_id', 'Choose the customer.');
        }
        if ($audience === 'category' && !$data['customer_category']) {
            $v->add('customer_category', 'Choose the customer category.');
        }
        if ($amount === null || $amount < 0) {
            $v->add('amount', $kind === 'price' ? 'Enter the unit price.' : 'Enter the discount percentage.');
        } elseif ($kind === 'discount' && ($amount <= 0 || $amount > 100)) {
            $v->add('amount', 'The discount must be more than 0 and at most 100%.');
        }
        if ($minQty <= 0) {
            $v->add('min_qty', 'The quantity must be more than 0.');
        }
        if ($maxQty !== null && $maxQty < $minQty) {
            $v->add('max_qty', 'Must be at least the starting quantity.');
        }
        if ($data['starts_on'] && $data['ends_on'] && $data['ends_on'] < $data['starts_on']) {
            $v->add('ends_on', 'Must be on or after the start date.');
        }
        $v->failIfErrors();

        if ($id = input_int('id')) {
            $old = DB::row('SELECT * FROM product_price_rules WHERE id = ?', [$id]) ?? json_fail('Rule not found.');
            DB::update('product_price_rules', $data, 'id = ?', [$id]);
            audit('update', 'price_rule', $id, $old, $data);
            json_ok('Pricing rule saved.', ['reload' => true]);
        }
        $data['created_by'] = Auth::id();
        $id = DB::insert('product_price_rules', $data);
        audit('create', 'price_rule', $id, null, $data);
        json_ok('Pricing rule added.', ['reload' => true]);
    }

    public function toggle(): void
    {
        Auth::require('pricing.manage');
        $r = DB::row('SELECT * FROM product_price_rules WHERE id = ?', [$this->id()]) ?? json_fail('Rule not found.');
        DB::update('product_price_rules', ['is_active' => $r['is_active'] ? 0 : 1], 'id = ?', [$r['id']]);
        audit('update', 'price_rule', (int)$r['id'], ['is_active' => $r['is_active']], ['is_active' => $r['is_active'] ? 0 : 1]);
        json_ok($r['is_active'] ? 'Rule switched off. Quotations already made keep their prices.' : 'Rule switched on.', ['reload' => true]);
    }

    public function delete(): void
    {
        Auth::require('pricing.manage');
        $r = DB::row('SELECT * FROM product_price_rules WHERE id = ?', [$this->id()]) ?? json_fail('Rule not found.');
        DB::run('DELETE FROM product_price_rules WHERE id = ?', [$r['id']]);
        audit('delete', 'price_rule', (int)$r['id'], $r, null);
        json_ok('Pricing rule deleted. Quotations already made keep their prices.', ['reload' => true]);
    }

    /** JSON: the price a new quotation gets for a product, customer and quantity. */
    public function check(): void
    {
        $productId = input_int('product_id') ?: json_fail('Choose a product.');
        $qty = max(0.001, (float)(input_dec('qty') ?? 1));
        $buyer = Pricing::buyer(input_int('customer_id'), null);
        if (!$buyer && ($cat = input_in('customer_category', array_keys(lists('customer_category'))))) {
            $buyer = ['customer_id' => null, 'category' => $cat];
        }
        json_response(['ok' => true] + $this->attempt(fn() => Pricing::resolve($productId, $buyer, $qty, input_date('date'))));
    }
}
