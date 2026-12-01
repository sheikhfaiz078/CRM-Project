<?php
declare(strict_types=1);

/**
 * Product pricing (Avon Fitness edition). The best applicable price wins and rules never stack:
 * a rule applies when its product (or category / subcategory), customer (or customer category),
 * quantity band and dates all match, and it gives either a fixed unit price or a discount on the
 * list (selling) price. Products may have a minimum and maximum selling price; a quotation line
 * whose net unit price (after line and overall discounts, before GST) is outside them needs
 * approval by someone with quotations.approve. Saved quotations keep their prices.
 */
final class Pricing
{
    /** Buyer details that rules can match: the customer, or the customer a lead converted to. */
    public static function buyer(?int $customerId, ?int $leadId): ?array
    {
        if ($customerId) {
            $c = DB::row('SELECT id, customer_category FROM customers WHERE id = ?', [$customerId]);
            return $c ? ['customer_id' => (int)$c['id'], 'category' => $c['customer_category']] : null;
        }
        if ($leadId) {
            $l = DB::row('SELECT customer_id, customer_category FROM leads WHERE id = ?', [$leadId]);
            if (!$l) {
                return null;
            }
            if ($l['customer_id']) {
                return self::buyer((int)$l['customer_id'], null);
            }
            return ['customer_id' => null, 'category' => $l['customer_category']];
        }
        return null;
    }

    /**
     * The price to quote for one product.
     *
     * @return array{list: float, price: float, discount_percent: float, rule: ?array, reason: string, min: ?float, max: ?float}
     */
    public static function resolve(int $productId, ?array $buyer, float $qty, ?string $date = null): array
    {
        $p = DB::row('SELECT id, category_id, subcategory_id, selling_price, min_selling_price, max_selling_price FROM products WHERE id = ?', [$productId]);
        if (!$p) {
            throw new DomainException('Product not found.');
        }
        $date ??= today();
        $list = (float)$p['selling_price'];
        $categories = array_values(array_filter([(int)$p['category_id'], (int)$p['subcategory_id']]));
        $params = [$productId];
        $catSql = '0';
        if ($categories) {
            $catSql = 'r.category_id IN (' . DB::in($categories, $params) . ')';
        }
        $buyerSql = '(r.customer_id IS NULL AND r.customer_category IS NULL)';
        if ($buyer) {
            if (!empty($buyer['customer_id'])) {
                $buyerSql .= ' OR r.customer_id = ?';
                $params[] = (int)$buyer['customer_id'];
            }
            if (!empty($buyer['category'])) {
                $buyerSql .= ' OR (r.customer_id IS NULL AND r.customer_category = ?)';
                $params[] = (string)$buyer['category'];
            }
        }
        array_push($params, $qty, $qty, $date, $date);
        $rules = DB::all("SELECT r.* FROM product_price_rules r
            WHERE r.is_active = 1
              AND (r.product_id = ? OR (r.product_id IS NULL AND ($catSql)) OR (r.product_id IS NULL AND r.category_id IS NULL))
              AND ($buyerSql)
              AND r.min_qty <= ? AND (r.max_qty IS NULL OR r.max_qty >= ?)
              AND (r.starts_on IS NULL OR r.starts_on <= ?) AND (r.ends_on IS NULL OR r.ends_on >= ?)", $params);

        $best = null;
        foreach ($rules as $r) {
            $price = $r['price'] !== null ? (float)$r['price'] : round($list * (100 - (float)$r['discount_percent']) / 100, 2);
            // Ties go to the more specific rule: customer over category, product over product category.
            $score = ($r['customer_id'] ? 8 : ($r['customer_category'] ? 4 : 0)) + ($r['product_id'] ? 2 : ($r['category_id'] ? 1 : 0));
            if ($best === null || $price < $best['price'] || ($price == $best['price'] && $score > $best['score'])) {
                $best = ['rule' => $r, 'price' => $price, 'score' => $score];
            }
        }
        $use = $best !== null && $best['price'] < $list ? $best : null;
        $price = $use ? $use['price'] : $list;
        return [
            'list' => $list,
            'price' => $price,
            'discount_percent' => $list > 0 ? round(($list - $price) * 100 / $list, 2) : 0.0,
            'rule' => $use ? ['id' => (int)$use['rule']['id'], 'name' => $use['rule']['name'], 'is_promotion' => (bool)$use['rule']['is_promotion']] : null,
            'reason' => $use ? ($use['rule']['is_promotion'] ? 'Promotion: ' : 'Price rule: ') . $use['rule']['name'] : 'List price',
            'min' => $p['min_selling_price'] !== null ? (float)$p['min_selling_price'] : null,
            'max' => $p['max_selling_price'] !== null ? (float)$p['max_selling_price'] : null,
        ];
    }

    /**
     * Lines whose net unit price (after line and overall discounts, before GST) is outside the
     * product's minimum or maximum selling price. Keyed by line index.
     *
     * @param array $lines calculated lines from Gst::calculate()
     * @return array<int, array{product_id: int, name: string, net: float, min: ?float, max: ?float, problem: string}>
     */
    public static function exceptions(array $lines): array
    {
        $ids = array_values(array_unique(array_filter(array_map(fn($l) => ($l['item_type'] ?? '') !== 'charge' ? (int)($l['product_id'] ?? 0) : 0, $lines))));
        if (!$ids) {
            return [];
        }
        $params = [];
        $limits = [];
        foreach (DB::all('SELECT id, min_selling_price, max_selling_price FROM products WHERE id IN (' . DB::in($ids, $params) . ')', $params) as $r) {
            $limits[(int)$r['id']] = [$r['min_selling_price'] !== null ? (float)$r['min_selling_price'] : null, $r['max_selling_price'] !== null ? (float)$r['max_selling_price'] : null];
        }
        $out = [];
        foreach ($lines as $i => $l) {
            $pid = (int)($l['product_id'] ?? 0);
            $qty = (float)($l['qty'] ?? 0);
            if (!$pid || $qty <= 0 || ($l['item_type'] ?? '') === 'charge' || !isset($limits[$pid])) {
                continue;
            }
            [$min, $max] = $limits[$pid];
            $net = round((float)$l['taxable_amount'] / $qty, 2);
            if ($min !== null && $net < $min) {
                $out[$i] = ['product_id' => $pid, 'name' => (string)$l['name'], 'net' => $net, 'min' => $min, 'max' => $max, 'problem' => 'below_minimum'];
            } elseif ($max !== null && $net > $max) {
                $out[$i] = ['product_id' => $pid, 'name' => (string)$l['name'], 'net' => $net, 'min' => $min, 'max' => $max, 'problem' => 'above_maximum'];
            }
        }
        return $out;
    }

    /** One sentence per exception, for notifications and the builder. */
    public static function describe(array $e): string
    {
        return $e['problem'] === 'below_minimum'
            ? $e['name'] . ': net ' . inr($e['net']) . ' is below the minimum ' . inr((float)$e['min'])
            : $e['name'] . ': net ' . inr($e['net']) . ' is above the maximum ' . inr((float)$e['max']);
    }
}
