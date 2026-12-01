<?php
declare(strict_types=1);

final class DashboardController extends Controller
{
    protected array $perm = ['dashboard.view'];

    public const RANGES = ['today' => 'Today', 'yesterday' => 'Yesterday', 'last7' => 'Last 7 days', 'last30' => 'Last 30 days', 'this_month' => 'This month', 'last_month' => 'Last month', 'custom' => 'Custom range'];

    /** @return array{0:string,1:string,2:string} [from, to, key] */
    public static function range(): array
    {
        $key = input_in('range', array_keys(self::RANGES), 'last30');
        $t = today();
        switch ($key) {
            case 'today': return [$t, $t, $key];
            case 'yesterday': $y = date('Y-m-d', strtotime('-1 day')); return [$y, $y, $key];
            case 'last7': return [date('Y-m-d', strtotime('-6 days')), $t, $key];
            case 'this_month': return [date('Y-m-01'), $t, $key];
            case 'last_month': return [date('Y-m-01', strtotime('first day of last month')), date('Y-m-t', strtotime('last day of last month')), $key];
            case 'custom':
                $from = input_date('from') ?? date('Y-m-d', strtotime('-29 days'));
                $to = input_date('to') ?? $t;
                if ($from > $to) {
                    [$from, $to] = [$to, $from];
                }
                return [$from, $to, $key];
            default: return [date('Y-m-d', strtotime('-29 days')), $t, 'last30'];
        }
    }

    public function index(): void
    {
        [$from, $to, $key] = self::range();
        $kpi = RoleDashboard::kind() === 'executive' && input('view') !== 'full' ? [] : $this->kpis($from, $to);
        [$fs, $fp] = Scope::followups('f');
        $followups = DB::all("SELECT f.*, l.full_name lead_name, l.mobile lead_mobile, c.name customer_name, c.mobile customer_mobile, u.name assignee
            FROM followups f LEFT JOIN leads l ON l.id = f.lead_id LEFT JOIN customers c ON c.id = f.customer_id LEFT JOIN users u ON u.id = f.assigned_to
            WHERE f.status = 'pending' AND f.scheduled_at < DATE_ADD(CURDATE(), INTERVAL 1 DAY)" . $fs . ' ORDER BY f.scheduled_at LIMIT 8', $fp);
        $overdueCount = (int)DB::val("SELECT COUNT(*) FROM followups f WHERE f.status = 'pending' AND f.scheduled_at < NOW()" . $fs, $fp);
        [$ts, $tp] = Scope::tasks('t');
        $tasks = DB::all("SELECT t.*, u.name assignee FROM tasks t LEFT JOIN users u ON u.id = t.assigned_to WHERE t.status IN ('open','in_progress')" . $ts . ' ORDER BY t.due_at IS NULL, t.due_at LIMIT 6', $tp);
        [$ls, $lp] = Scope::leads('l');
        $activity = DB::all('SELECT a.*, u.name user_name, l.full_name lead_name, l.id lead_id FROM lead_activities a JOIN leads l ON l.id = a.lead_id LEFT JOIN users u ON u.id = a.user_id WHERE l.deleted_at IS NULL' . $ls . ' ORDER BY a.id DESC LIMIT 10', $lp);
        $orders = [];
        if (Auth::can('orders.view')) {
            [$os, $op] = Scope::orders('o');
            $orders = DB::all('SELECT o.id, o.order_number, o.bill_name, o.grand_total, o.balance_due, o.status, o.order_date FROM orders o WHERE 1=1' . $os . ' ORDER BY o.id DESC LIMIT 6', $op);
        }
        $quotes = [];
        if (Auth::can('quotations.view')) {
            [$qs, $qp] = Scope::quotations('q');
            $quotes = DB::all('SELECT q.id, q.quote_number, q.bill_name, q.grand_total, q.status, q.updated_at, q.created_at FROM quotations q WHERE q.deleted_at IS NULL' . $qs . ' ORDER BY COALESCE(q.updated_at, q.created_at) DESC LIMIT 6', $qp);
        }
        $kind = RoleDashboard::kind();
        if ($kind === 'executive' && input('view') !== 'full') {
            $focus = RoleDashboard::data('executive');
            $this->render('dashboard/executive', compact('focus', 'followups'), ['title' => 'Dashboard', 'active' => 'dashboard']);
            return;
        }
        $focus = $kind && $kind !== 'executive' ? RoleDashboard::data($kind) : null;
        $this->render('dashboard/index', compact('from', 'to', 'key', 'kpi', 'followups', 'overdueCount', 'tasks', 'activity', 'orders', 'quotes', 'focus'), [
            'title' => 'Dashboard', 'active' => 'dashboard', 'charts' => true, 'scripts' => ['dashboard.js'],
        ]);
    }

    private function kpis(string $from, string $to): array
    {
        [$ls, $lp] = Scope::leads('l');
        $range = [$from . ' 00:00:00', $to . ' 23:59:59'];
        $leads = DB::row("SELECT COUNT(*) total,
              SUM(s.slug = 'new') new_leads,
              SUM(s.slug IN ('contact_attempted','contacted')) contacted,
              SUM(s.slug = 'interested') interested,
              SUM(s.slug IN ('requirement_collected','product_recommended','quotation_sent','negotiation')) qualified,
              SUM(s.slug IN ('order_confirmed','payment_pending','won')) converted,
              SUM(s.slug = 'lost') lost
            FROM leads l JOIN lead_statuses s ON s.id = l.status_id
            WHERE l.deleted_at IS NULL AND l.created_at BETWEEN ? AND ?" . $ls, array_merge($range, $lp));
        [$cs, $cp] = Scope::customers('c');
        $customers = (int)DB::val('SELECT COUNT(*) FROM customers c WHERE c.deleted_at IS NULL' . $cs, $cp);
        $newCustomers = (int)DB::val('SELECT COUNT(*) FROM customers c WHERE c.deleted_at IS NULL AND c.created_at BETWEEN ? AND ?' . $cs, array_merge($range, $cp));
        [$qs, $qp] = Scope::quotations('q');
        $q = DB::row("SELECT COUNT(*) total FROM quotations q WHERE q.deleted_at IS NULL AND q.quote_date BETWEEN ? AND ?" . $qs, array_merge([$from, $to], $qp));
        $qPending = (int)DB::val("SELECT COUNT(*) FROM quotations q WHERE q.deleted_at IS NULL AND q.status IN ('draft','sent','viewed','negotiation','pending_approval','approved')" . $qs, $qp);
        [$os, $op] = Scope::orders('o');
        $o = DB::row("SELECT COUNT(*) orders, COALESCE(SUM(o.grand_total),0) revenue FROM orders o WHERE o.status <> 'cancelled' AND o.order_date BETWEEN ? AND ?" . $os, array_merge([$from, $to], $op));
        $out = DB::row("SELECT COUNT(*) pending, COALESCE(SUM(o.balance_due),0) outstanding FROM orders o WHERE o.status <> 'cancelled' AND o.balance_due > 0" . $os, $op);
        $collected = (float)DB::val("SELECT COALESCE(SUM(CASE WHEN p.payment_type = 'refund' THEN -p.amount ELSE p.amount END),0) FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.status = 'received' AND p.payment_date BETWEEN ? AND ?" . $os, array_merge([$from, $to], $op));
        return [
            'leads' => array_map('intval', $leads),
            'customers' => $customers, 'new_customers' => $newCustomers,
            'quotations' => (int)$q['total'], 'quotations_pending' => $qPending,
            'orders' => (int)$o['orders'], 'revenue' => (float)$o['revenue'], 'collected' => $collected,
            'payments_pending' => (int)$out['pending'], 'outstanding' => (float)$out['outstanding'],
        ];
    }

    /** JSON for all dashboard charts (live from MySQL). */
    public function data(): void
    {
        [$from, $to] = self::range();
        $range = [$from . ' 00:00:00', $to . ' 23:59:59'];
        $days = (int)((strtotime($to) - strtotime($from)) / 86400) + 1;
        $byMonth = $days > 92;
        $fmt = $byMonth ? '%Y-%m' : '%Y-%m-%d';
        $labels = [];
        if ($byMonth) {
            for ($t = strtotime(date('Y-m-01', strtotime($from))); $t <= strtotime($to); $t = strtotime('+1 month', $t)) {
                $labels[date('Y-m', $t)] = date('M Y', $t);
            }
        } else {
            for ($t = strtotime($from); $t <= strtotime($to); $t += 86400) {
                $labels[date('Y-m-d', $t)] = date('d M', $t);
            }
        }
        $fill = static function (array $rows) use ($labels): array {
            $out = [];
            foreach (array_keys($labels) as $k) {
                $out[] = (float)($rows[$k] ?? 0);
            }
            return $out;
        };
        [$ls, $lp] = Scope::leads('l');
        $leadTrend = DB::pairs("SELECT DATE_FORMAT(l.created_at, '$fmt') k, COUNT(*) FROM leads l WHERE l.deleted_at IS NULL AND l.created_at BETWEEN ? AND ?" . $ls . ' GROUP BY k', array_merge($range, $lp));
        $convTrend = DB::pairs("SELECT DATE_FORMAT(l.converted_at, '$fmt') k, COUNT(*) FROM leads l WHERE l.deleted_at IS NULL AND l.converted_at BETWEEN ? AND ?" . $ls . ' GROUP BY k', array_merge($range, $lp));
        $lostTrend = DB::pairs("SELECT DATE_FORMAT(a.created_at, '$fmt') k, COUNT(DISTINCT a.lead_id) FROM lead_activities a JOIN leads l ON l.id = a.lead_id JOIN lead_statuses s ON s.id = a.new_status_id AND s.is_lost = 1 WHERE a.activity_type = 'status_change' AND a.created_at BETWEEN ? AND ?" . $ls . ' GROUP BY k', array_merge($range, $lp));

        [$os, $op] = Scope::orders('o');
        $months = [];
        for ($i = 11; $i >= 0; $i--) {
            $months[date('Y-m', strtotime(date('Y-m-01') . " -$i months"))] = date('M y', strtotime(date('Y-m-01') . " -$i months"));
        }
        $start12 = array_key_first($months) . '-01';
        $rev = DB::pairs("SELECT DATE_FORMAT(o.order_date, '%Y-%m') k, SUM(o.grand_total) FROM orders o WHERE o.status <> 'cancelled' AND o.order_date >= ?" . $os . ' GROUP BY k', array_merge([$start12], $op));
        $col = DB::pairs("SELECT DATE_FORMAT(p.payment_date, '%Y-%m') k, SUM(CASE WHEN p.payment_type='refund' THEN -p.amount ELSE p.amount END) FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.status = 'received' AND p.payment_date >= ?" . $os . ' GROUP BY k', array_merge([$start12], $op));
        $inv = DB::pairs("SELECT DATE_FORMAT(i.invoice_date, '%Y-%m') k, SUM(i.grand_total) FROM invoices i JOIN orders o ON o.id = i.order_id WHERE i.status <> 'cancelled' AND i.invoice_date >= ?" . $os . ' GROUP BY k', array_merge([$start12], $op));
        $mFill = static function (array $rows) use ($months): array {
            $o = [];
            foreach (array_keys($months) as $k) {
                $o[] = round((float)($rows[$k] ?? 0), 2);
            }
            return $o;
        };

        $execSql = "SELECT u.name,
              (SELECT COUNT(*) FROM leads l WHERE l.assigned_to = u.id AND l.deleted_at IS NULL AND l.created_at BETWEEN ? AND ?) leads,
              (SELECT COUNT(*) FROM orders o WHERE o.assigned_to = u.id AND o.status <> 'cancelled' AND o.order_date BETWEEN ? AND ?) orders,
              (SELECT COALESCE(SUM(o.grand_total),0) FROM orders o WHERE o.assigned_to = u.id AND o.status <> 'cancelled' AND o.order_date BETWEEN ? AND ?) revenue
            FROM users u JOIN roles r ON r.id = u.role_id WHERE u.is_active = 1 AND r.slug IN ('sales_executive','sales_manager')";
        $execP = [$range[0], $range[1], $from, $to, $from, $to];
        if (!Auth::can('leads.view_all')) {
            $execSql .= ' AND u.id = ?';
            $execP[] = Auth::id();
        }
        $execs = DB::all($execSql . ' ORDER BY revenue DESC, leads DESC LIMIT 10', $execP);

        $sources = DB::all('SELECT COALESCE(s.name, "Unknown") label, COUNT(*) n FROM leads l LEFT JOIN lead_sources s ON s.id = l.source_id WHERE l.deleted_at IS NULL AND l.created_at BETWEEN ? AND ?' . $ls . ' GROUP BY label ORDER BY n DESC LIMIT 10', array_merge($range, $lp));
        $campaigns = DB::all("SELECT c.name label,
              (SELECT COUNT(*) FROM leads l WHERE l.campaign_id = c.id AND l.deleted_at IS NULL AND l.created_at BETWEEN ? AND ?) leads,
              (SELECT COALESCE(SUM(m.spend),0) FROM campaign_metrics m WHERE m.campaign_id = c.id AND m.metric_date BETWEEN ? AND ?) spend
            FROM campaigns c HAVING leads > 0 OR spend > 0 ORDER BY leads DESC LIMIT 8", [$range[0], $range[1], $from, $to]);
        $categories = DB::all("SELECT COALESCE(pc.name, 'Uncategorised') label, SUM(oi.taxable_amount) total FROM order_items oi
            JOIN orders o ON o.id = oi.order_id LEFT JOIN products p ON p.id = oi.product_id LEFT JOIN product_categories pc ON pc.id = p.category_id
            WHERE oi.item_type = 'product' AND o.status <> 'cancelled' AND o.order_date BETWEEN ? AND ?" . $os . ' GROUP BY label ORDER BY total DESC', array_merge([$from, $to], $op));
        $statuses = DB::pairs('SELECT o.status, COUNT(*) FROM orders o WHERE o.order_date BETWEEN ? AND ?' . $os . ' GROUP BY o.status', array_merge([$from, $to], $op));
        $statusLabels = [];
        $statusData = [];
        foreach (lists('order_status') as $k => $label) {
            if (!empty($statuses[$k])) {
                $statusLabels[] = $label;
                $statusData[] = (int)$statuses[$k];
            }
        }

        json_response([
            'ok' => true,
            'leadTrend' => ['labels' => array_values($labels), 'leads' => $fill($leadTrend), 'converted' => $fill($convTrend), 'lost' => $fill($lostTrend)],
            'revenue' => ['labels' => array_values($months), 'booked' => $mFill($rev), 'collected' => $mFill($col), 'invoiced' => $mFill($inv)],
            'execs' => ['labels' => array_column($execs, 'name'), 'leads' => array_map('intval', array_column($execs, 'leads')), 'orders' => array_map('intval', array_column($execs, 'orders')), 'revenue' => array_map('floatval', array_column($execs, 'revenue'))],
            'sources' => ['labels' => array_column($sources, 'label'), 'data' => array_map('intval', array_column($sources, 'n'))],
            'campaigns' => ['labels' => array_column($campaigns, 'label'), 'leads' => array_map('intval', array_column($campaigns, 'leads')), 'spend' => array_map('floatval', array_column($campaigns, 'spend'))],
            'categories' => ['labels' => array_column($categories, 'label'), 'data' => array_map('floatval', array_column($categories, 'total'))],
            'orderStatus' => ['labels' => $statusLabels, 'data' => $statusData],
        ]);
    }
}
