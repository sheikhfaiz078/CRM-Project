<?php
declare(strict_types=1);

/**
 * Stock ledger. Every change goes through move(), which locks the stock row,
 * applies the movement, refuses negative physical stock unless the user is
 * authorised, and writes a stock_movements record.
 *
 * Fulfilment policy: stock is RESERVED when an order is confirmed (optional,
 * Settings → Inventory) and DEDUCTED when the order is dispatched.
 */
final class Inventory
{
    public static function defaultWarehouse(): int
    {
        $id = (int)setting('default_warehouse_id', '1');
        if (!DB::val('SELECT 1 FROM warehouses WHERE id = ? AND is_active = 1', [$id])) {
            $id = (int)DB::val('SELECT id FROM warehouses WHERE is_active = 1 ORDER BY is_default DESC, id LIMIT 1');
        }
        if (!$id) {
            throw new DomainException('No active warehouse exists. Add one under Inventory → Warehouses.');
        }
        return $id;
    }

    private static function lockRow(int $productId, int $warehouseId): array
    {
        DB::run('INSERT IGNORE INTO inventory (product_id, warehouse_id) VALUES (?, ?)', [$productId, $warehouseId]);
        return DB::row('SELECT * FROM inventory WHERE product_id = ? AND warehouse_id = ? FOR UPDATE', [$productId, $warehouseId]);
    }

    /**
     * @param array $ref keys: supplier_id, unit_cost, reference_type, reference_id, reference_no, note, allow_negative(bool)
     */
    public static function move(int $productId, int $warehouseId, string $type, int $qty, array $ref = []): array
    {
        if ($qty <= 0) {
            throw new DomainException('Quantity must be greater than zero.');
        }
        return DB::tx(function () use ($productId, $warehouseId, $type, $qty, $ref) {
            $row = self::lockRow($productId, $warehouseId);
            $on = (int)$row['qty_on_hand'];
            $res = (int)$row['qty_reserved'];
            $dmg = (int)$row['qty_damaged'];
            $sold = (int)$row['qty_sold'];
            switch ($type) {
                case 'opening':
                case 'purchase_in':
                case 'adjust_in':
                case 'transfer_in':
                    $on += $qty;
                    break;
                case 'return_in':
                    $on += $qty;
                    $sold = max(0, $sold - $qty);
                    break;
                case 'adjust_out':
                case 'transfer_out':
                    $on -= $qty;
                    break;
                case 'damage':
                    $on -= $qty;
                    $dmg += $qty;
                    break;
                case 'damage_writeoff':
                    if ($qty > $dmg) {
                        throw new DomainException('Only ' . $dmg . ' damaged unit(s) available to write off.');
                    }
                    $dmg -= $qty;
                    break;
                case 'damage_repair':
                    if ($qty > $dmg) {
                        throw new DomainException('Only ' . $dmg . ' damaged unit(s) recorded.');
                    }
                    $dmg -= $qty;
                    $on += $qty;
                    break;
                case 'reserve':
                    $res += $qty;
                    break;
                case 'unreserve':
                    $res = max(0, $res - $qty);
                    break;
                case 'dispatch':
                    $on -= $qty;
                    $res = max(0, $res - (int)($ref['release_reserved'] ?? 0));
                    $sold += $qty;
                    break;
                default:
                    throw new DomainException('Unknown stock movement type.');
            }
            if ($on < 0 && empty($ref['allow_negative'])) {
                $p = DB::row('SELECT name, sku FROM products WHERE id = ?', [$productId]);
                throw new DomainException('Not enough stock for ' . ($p['name'] ?? 'product') . ' (' . ($p['sku'] ?? '') . '): ' . (int)$row['qty_on_hand'] . ' on hand, ' . $qty . ' needed. A user with "Authorise negative stock" permission can override.');
            }
            DB::update('inventory', ['qty_on_hand' => $on, 'qty_reserved' => $res, 'qty_damaged' => $dmg, 'qty_sold' => $sold], 'id = ?', [$row['id']]);
            DB::insert('stock_movements', [
                'product_id' => $productId, 'warehouse_id' => $warehouseId, 'movement_type' => $type, 'qty' => $qty,
                'on_hand_after' => $on, 'reserved_after' => $res,
                'supplier_id' => $ref['supplier_id'] ?? null, 'unit_cost' => $ref['unit_cost'] ?? null,
                'reference_type' => $ref['reference_type'] ?? null, 'reference_id' => $ref['reference_id'] ?? null,
                'reference_no' => isset($ref['reference_no']) ? mb_substr((string)$ref['reference_no'], 0, 60) : null,
                'note' => isset($ref['note']) ? mb_substr((string)$ref['note'], 0, 255) : null,
                'user_id' => Auth::id(),
            ]);
            if (in_array($type, ['adjust_out', 'transfer_out', 'damage', 'dispatch', 'reserve'], true)) {
                self::checkLowStock($productId);
            }
            return ['on_hand' => $on, 'reserved' => $res, 'damaged' => $dmg];
        });
    }

    /** Product-level totals across warehouses. */
    public static function totals(int $productId): array
    {
        $r = DB::row('SELECT COALESCE(SUM(qty_on_hand),0) on_hand, COALESCE(SUM(qty_reserved),0) reserved, COALESCE(SUM(qty_damaged),0) damaged, COALESCE(SUM(qty_sold),0) sold FROM inventory WHERE product_id = ?', [$productId]);
        $r['available'] = (int)$r['on_hand'] - (int)$r['reserved'];
        return $r;
    }

    public static function checkLowStock(int $productId): void
    {
        $p = DB::row('SELECT id, name, sku, min_stock FROM products WHERE id = ?', [$productId]);
        if (!$p || (int)$p['min_stock'] <= 0) {
            return;
        }
        $t = self::totals($productId);
        if ($t['available'] <= (int)$p['min_stock']) {
            Notifier::send(Notifier::usersWith('inventory.adjust'), 'low_inventory', 'Low stock: ' . $p['name'], $p['sku'] . ' – ' . $t['available'] . ' available (minimum ' . $p['min_stock'] . ')', Notifier::link('inventory/product', ['id' => $productId]), 'low:' . $productId . ':' . date('Y-m-d'));
        }
    }

    private static function orderLines(int $orderId): array
    {
        return DB::all("SELECT oi.product_id, CAST(ROUND(SUM(oi.qty)) AS SIGNED) qty FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ? AND oi.item_type = 'product' AND oi.product_id IS NOT NULL GROUP BY oi.product_id", [$orderId]);
    }

    /** Reserves order stock. Returns shortage warnings (reservation is still recorded). */
    public static function reserveOrder(int $orderId): array
    {
        $o = DB::row('SELECT id, order_number, warehouse_id, stock_state FROM orders WHERE id = ?', [$orderId]);
        if (!$o || $o['stock_state'] !== 'none') {
            return [];
        }
        $wh = (int)($o['warehouse_id'] ?: self::defaultWarehouse());
        $warnings = [];
        foreach (self::orderLines($orderId) as $l) {
            $row = self::lockRow((int)$l['product_id'], $wh);
            $available = (int)$row['qty_on_hand'] - (int)$row['qty_reserved'];
            if ($available < (int)$l['qty']) {
                $name = DB::val('SELECT name FROM products WHERE id = ?', [$l['product_id']]);
                $warnings[] = $name . ': ' . max(0, $available) . ' available, ' . $l['qty'] . ' ordered (to be procured)';
            }
            self::move((int)$l['product_id'], $wh, 'reserve', (int)$l['qty'], ['reference_type' => 'order', 'reference_id' => $orderId, 'reference_no' => $o['order_number']]);
        }
        DB::update('orders', ['stock_state' => 'reserved', 'warehouse_id' => $wh], 'id = ?', [$orderId]);
        return $warnings;
    }

    public static function releaseOrder(int $orderId, string $note = 'Order cancelled'): void
    {
        $o = DB::row('SELECT id, order_number, warehouse_id, stock_state FROM orders WHERE id = ?', [$orderId]);
        if (!$o || $o['stock_state'] !== 'reserved') {
            return;
        }
        foreach (self::orderLines($orderId) as $l) {
            self::move((int)$l['product_id'], (int)$o['warehouse_id'], 'unreserve', (int)$l['qty'], ['reference_type' => 'order', 'reference_id' => $orderId, 'reference_no' => $o['order_number'], 'note' => $note]);
        }
        DB::update('orders', ['stock_state' => 'released'], 'id = ?', [$orderId]);
    }

    /** Deducts stock at dispatch. Throws if stock is short and the user is not authorised. */
    public static function dispatchOrder(int $orderId, bool $forceNegative = false): void
    {
        $o = DB::row('SELECT id, order_number, warehouse_id, stock_state FROM orders WHERE id = ?', [$orderId]);
        if (!$o || in_array($o['stock_state'], ['deducted', 'returned'], true)) {
            return;
        }
        $wh = (int)($o['warehouse_id'] ?: self::defaultWarehouse());
        $allow = $forceNegative && Auth::can('inventory.allow_negative');
        $reserved = $o['stock_state'] === 'reserved';
        foreach (self::orderLines($orderId) as $l) {
            self::move((int)$l['product_id'], $wh, 'dispatch', (int)$l['qty'], [
                'reference_type' => 'order', 'reference_id' => $orderId, 'reference_no' => $o['order_number'],
                'release_reserved' => $reserved ? (int)$l['qty'] : 0, 'allow_negative' => $allow, 'note' => $allow ? 'Dispatched with authorised negative stock' : null,
            ]);
        }
        DB::update('orders', ['stock_state' => 'deducted', 'warehouse_id' => $wh], 'id = ?', [$orderId]);
    }

    /** Authorised stock reversal for a cancelled order that had already been dispatched. */
    public static function returnOrder(int $orderId, string $note): void
    {
        $o = DB::row('SELECT id, order_number, warehouse_id, stock_state FROM orders WHERE id = ?', [$orderId]);
        if (!$o || $o['stock_state'] !== 'deducted') {
            return;
        }
        foreach (self::orderLines($orderId) as $l) {
            self::move((int)$l['product_id'], (int)$o['warehouse_id'], 'return_in', (int)$l['qty'], ['reference_type' => 'order', 'reference_id' => $orderId, 'reference_no' => $o['order_number'], 'note' => $note]);
        }
        DB::update('orders', ['stock_state' => 'returned'], 'id = ?', [$orderId]);
    }
}
