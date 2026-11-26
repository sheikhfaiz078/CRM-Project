<?php
declare(strict_types=1);

/** Global search across leads, customers, products, quotations, orders and invoices (permission-aware). */
final class SearchController extends Controller
{
    private function groups(string $q, int $limit): array
    {
        $like = '%' . str_replace(['%', '_'], ['\%', '\_'], $q) . '%';
        $digits = normalize_mobile($q);
        $mob = strlen($digits) >= 4 ? '%' . $digits . '%' : '__no_match__';
        $out = [];
        if (Auth::can('leads.view')) {
            [$s, $p] = Scope::leads('l');
            $rows = DB::all("SELECT l.id, l.lead_code, l.full_name, l.company_name, l.mobile, l.email, st.name status FROM leads l JOIN lead_statuses st ON st.id = l.status_id
                WHERE l.deleted_at IS NULL AND (l.full_name LIKE ? OR l.company_name LIKE ? OR l.email LIKE ? OR l.lead_code LIKE ? OR l.mobile_norm LIKE ? OR l.mobile LIKE ?)$s ORDER BY l.id DESC LIMIT $limit",
                array_merge([$like, $like, $like, $like, $mob, $like], $p));
            if ($rows) {
                $out[] = ['label' => 'Leads', 'icon' => 'fa-solid fa-user-plus', 'items' => array_map(fn($r) => ['title' => $r['full_name'] . ($r['company_name'] ? ' · ' . $r['company_name'] : ''), 'sub' => $r['lead_code'] . ' · ' . $r['mobile'] . ' · ' . $r['status'], 'url' => url('leads/view', ['id' => $r['id']])], $rows)];
            }
        }
        if (Auth::can('customers.view')) {
            [$s, $p] = Scope::customers('c');
            $rows = DB::all("SELECT c.id, c.customer_code, c.name, c.company_name, c.mobile FROM customers c
                WHERE c.deleted_at IS NULL AND (c.name LIKE ? OR c.company_name LIKE ? OR c.email LIKE ? OR c.customer_code LIKE ? OR c.mobile_norm LIKE ? OR c.mobile LIKE ? OR c.gstin LIKE ?)$s ORDER BY c.id DESC LIMIT $limit",
                array_merge([$like, $like, $like, $like, $mob, $like, $like], $p));
            if ($rows) {
                $out[] = ['label' => 'Customers', 'icon' => 'fa-solid fa-building-user', 'items' => array_map(fn($r) => ['title' => $r['name'] . ($r['company_name'] ? ' · ' . $r['company_name'] : ''), 'sub' => $r['customer_code'] . ' · ' . $r['mobile'], 'url' => url('customers/view', ['id' => $r['id']])], $rows)];
            }
        }
        if (Auth::can('products.view')) {
            $rows = DB::all("SELECT id, sku, name, brand, selling_price FROM products WHERE name LIKE ? OR sku LIKE ? OR brand LIKE ? ORDER BY name LIMIT $limit", [$like, $like, $like]);
            if ($rows) {
                $out[] = ['label' => 'Products', 'icon' => 'fa-solid fa-dumbbell', 'items' => array_map(fn($r) => ['title' => $r['name'], 'sub' => $r['sku'] . ($r['brand'] ? ' · ' . $r['brand'] : '') . ' · ' . inr($r['selling_price']), 'url' => url('products/view', ['id' => $r['id']])], $rows)];
            }
        }
        if (Auth::can('quotations.view')) {
            [$s, $p] = Scope::quotations('q');
            $rows = DB::all("SELECT q.id, q.quote_number, q.bill_name, q.grand_total, q.status FROM quotations q WHERE q.deleted_at IS NULL AND (q.quote_number LIKE ? OR q.bill_name LIKE ? OR q.bill_company LIKE ? OR q.bill_phone LIKE ?)$s ORDER BY q.id DESC LIMIT $limit", array_merge([$like, $like, $like, $like], $p));
            if ($rows) {
                $out[] = ['label' => 'Quotations', 'icon' => 'fa-solid fa-file-invoice', 'items' => array_map(fn($r) => ['title' => $r['quote_number'] . ' · ' . $r['bill_name'], 'sub' => inr($r['grand_total']) . ' · ' . (lists('quote_status')[$r['status']] ?? ''), 'url' => url('quotations/view', ['id' => $r['id']])], $rows)];
            }
        }
        if (Auth::can('orders.view')) {
            [$s, $p] = Scope::orders('o');
            $rows = DB::all("SELECT o.id, o.order_number, o.bill_name, o.grand_total, o.status FROM orders o WHERE (o.order_number LIKE ? OR o.bill_name LIKE ? OR o.bill_company LIKE ? OR o.bill_phone LIKE ?)$s ORDER BY o.id DESC LIMIT $limit", array_merge([$like, $like, $like, $like], $p));
            if ($rows) {
                $out[] = ['label' => 'Orders', 'icon' => 'fa-solid fa-box', 'items' => array_map(fn($r) => ['title' => $r['order_number'] . ' · ' . $r['bill_name'], 'sub' => inr($r['grand_total']) . ' · ' . (lists('order_status')[$r['status']] ?? ''), 'url' => url('orders/view', ['id' => $r['id']])], $rows)];
            }
        }
        if (Auth::can('invoices.view')) {
            [$s, $p] = Scope::orders('o');
            $rows = DB::all("SELECT i.id, i.invoice_number, i.bill_name, i.grand_total, i.status FROM invoices i JOIN orders o ON o.id = i.order_id WHERE (i.invoice_number LIKE ? OR i.bill_name LIKE ? OR i.bill_gstin LIKE ?)$s ORDER BY i.id DESC LIMIT $limit", array_merge([$like, $like, $like], $p));
            if ($rows) {
                $out[] = ['label' => 'Invoices', 'icon' => 'fa-solid fa-receipt', 'items' => array_map(fn($r) => ['title' => $r['invoice_number'] . ' · ' . $r['bill_name'], 'sub' => inr($r['grand_total']) . ' · ' . (lists('invoice_status')[$r['status']] ?? ''), 'url' => url('payments/invoice', ['id' => $r['id']])], $rows)];
            }
        }
        return $out;
    }

    public function index(): void
    {
        $q = trim((string)input('q', ''));
        if (mb_strlen($q) < 2) {
            json_response(['ok' => true, 'groups' => []]);
        }
        json_response(['ok' => true, 'groups' => $this->groups(mb_substr($q, 0, 80), 5)]);
    }

    public function all(): void
    {
        $q = trim((string)input('q', ''));
        $groups = mb_strlen($q) >= 2 ? $this->groups(mb_substr($q, 0, 80), 50) : [];
        $this->render('search/all', ['q' => $q, 'groups' => $groups], ['title' => 'Search', 'active' => '']);
    }
}
