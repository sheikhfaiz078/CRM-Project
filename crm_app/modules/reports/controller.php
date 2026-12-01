<?php
declare(strict_types=1);

/**
 * Report catalogue. Each report = permission + columns + a query for the
 * selected date range. All figures come straight from MySQL.
 * Column types: text, int, money, pct, date.
 */
final class ReportsController extends Controller
{
    protected array $perm = ['reports.leads', 'reports.sales', 'reports.financial'];

    private function catalogue(): array
    {
        $won = "'order_confirmed','payment_pending','won'";
        $qual = "'requirement_collected','product_recommended','quotation_sent','negotiation','order_confirmed','payment_pending','won'";
        $pct = static fn(string $num, string $den) => "ROUND(100 * $num / NULLIF($den, 0), 1)";
        return [
            // ------------------------------------------------------------ leads
            'lead_daily' => ['leads', 'Daily lead report', 'Leads created per day and where they are now.', 'date',
                ['d' => ['Date', 'date'], 'total' => ['Leads', 'int'], 'new_l' => ['New', 'int'], 'contacted' => ['Contacted', 'int'], 'qualified' => ['Qualified', 'int'], 'converted' => ['Converted', 'int'], 'lost' => ['Lost', 'int']],
                "SELECT DATE(l.created_at) d, COUNT(*) total, SUM(s.slug='new') new_l, SUM(s.slug IN ('contact_attempted','contacted','interested')) contacted, SUM(s.slug IN ($qual)) qualified, SUM(s.slug IN ($won)) converted, SUM(s.is_lost) lost
                 FROM leads l JOIN lead_statuses s ON s.id = l.status_id WHERE l.deleted_at IS NULL AND l.created_at BETWEEN :from AND :to GROUP BY d ORDER BY d DESC", 'total'],
            'lead_monthly' => ['leads', 'Monthly lead report', 'Leads, conversions and losses by month.', 'month',
                ['m' => ['Month', 'text'], 'total' => ['Leads', 'int'], 'converted' => ['Converted', 'int'], 'lost' => ['Lost', 'int'], 'conv' => ['Conversion %', 'pct']],
                "SELECT DATE_FORMAT(l.created_at, '%Y-%m') m, COUNT(*) total, SUM(s.slug IN ($won)) converted, SUM(s.is_lost) lost, " . $pct("SUM(s.slug IN ($won))", 'COUNT(*)') . " conv
                 FROM leads l JOIN lead_statuses s ON s.id = l.status_id WHERE l.deleted_at IS NULL AND l.created_at BETWEEN :from AND :to GROUP BY m ORDER BY m DESC", 'total'],
            'lead_source' => ['leads', 'Source-wise lead report', 'Which sources bring leads that actually convert.', 'label',
                ['label' => ['Source', 'text'], 'total' => ['Leads', 'int'], 'qualified' => ['Qualified', 'int'], 'converted' => ['Converted', 'int'], 'lost' => ['Lost', 'int'], 'conv' => ['Conversion %', 'pct'], 'revenue' => ['Order value', 'money']],
                "SELECT COALESCE(src.name,'Unknown') label, COUNT(*) total, SUM(s.slug IN ($qual)) qualified, SUM(s.slug IN ($won)) converted, SUM(s.is_lost) lost, " . $pct("SUM(s.slug IN ($won))", 'COUNT(*)') . " conv,
                   (SELECT COALESCE(SUM(o.grand_total),0) FROM orders o JOIN leads l2 ON l2.id = o.lead_id WHERE o.status <> 'cancelled' AND l2.deleted_at IS NULL AND l2.created_at BETWEEN :from2 AND :to2 AND l2.source_id <=> l.source_id) revenue
                 FROM leads l JOIN lead_statuses s ON s.id = l.status_id LEFT JOIN lead_sources src ON src.id = l.source_id WHERE l.deleted_at IS NULL AND l.created_at BETWEEN :from AND :to GROUP BY l.source_id, label ORDER BY total DESC", 'total'],
            'lead_city' => ['leads', 'City-wise lead report', 'Lead volume and conversion by city.', 'label',
                ['label' => ['City', 'text'], 'total' => ['Leads', 'int'], 'converted' => ['Converted', 'int'], 'conv' => ['Conversion %', 'pct'], 'budget' => ['Estimated budget', 'money']],
                "SELECT COALESCE(NULLIF(l.city,''),'Not specified') label, COUNT(*) total, SUM(s.slug IN ($won)) converted, " . $pct("SUM(s.slug IN ($won))", 'COUNT(*)') . " conv, COALESCE(SUM(l.estimated_budget),0) budget
                 FROM leads l JOIN lead_statuses s ON s.id = l.status_id WHERE l.deleted_at IS NULL AND l.created_at BETWEEN :from AND :to GROUP BY label ORDER BY total DESC LIMIT 200", 'total'],
            'lead_campaign' => ['leads', 'Campaign-wise lead report', 'Leads, conversions and revenue per campaign, with spend.', 'label',
                ['label' => ['Campaign', 'text'], 'platform' => ['Platform', 'text'], 'total' => ['Leads', 'int'], 'qualified' => ['Qualified', 'int'], 'converted' => ['Converted', 'int'], 'spend' => ['Spend', 'money'], 'revenue' => ['Order value', 'money']],
                "SELECT COALESCE(c.name, NULLIF(l.campaign_name,''), 'No campaign') label, COALESCE(c.platform,'') platform, COUNT(*) total, SUM(s.slug IN ($qual)) qualified, SUM(s.slug IN ($won)) converted,
                   COALESCE((SELECT SUM(m.spend) FROM campaign_metrics m WHERE m.campaign_id = c.id AND m.metric_date BETWEEN :dfrom AND :dto),0) spend,
                   COALESCE((SELECT SUM(o.grand_total) FROM orders o JOIN leads l2 ON l2.id = o.lead_id WHERE o.status <> 'cancelled' AND l2.campaign_id = c.id AND l2.created_at BETWEEN :from2 AND :to2),0) revenue
                 FROM leads l JOIN lead_statuses s ON s.id = l.status_id LEFT JOIN campaigns c ON c.id = l.campaign_id WHERE l.deleted_at IS NULL AND l.created_at BETWEEN :from AND :to GROUP BY c.id, label, platform ORDER BY total DESC", 'total'],
            'lead_employee' => ['leads', 'Employee-wise lead report', 'Leads assigned to each person and their outcomes.', 'label',
                ['label' => ['Employee', 'text'], 'total' => ['Assigned', 'int'], 'open_l' => ['Open', 'int'], 'converted' => ['Converted', 'int'], 'lost' => ['Lost', 'int'], 'conv' => ['Conversion %', 'pct'], 'overdue' => ['Overdue follow-ups', 'int']],
                "SELECT COALESCE(u.name,'Unassigned') label, COUNT(*) total, SUM(s.is_won = 0 AND s.is_lost = 0) open_l, SUM(s.slug IN ($won)) converted, SUM(s.is_lost) lost, " . $pct("SUM(s.slug IN ($won))", 'COUNT(*)') . " conv,
                   (SELECT COUNT(*) FROM followups f WHERE f.status = 'pending' AND f.scheduled_at < NOW() AND f.assigned_to <=> l.assigned_to) overdue
                 FROM leads l JOIN lead_statuses s ON s.id = l.status_id LEFT JOIN users u ON u.id = l.assigned_to WHERE l.deleted_at IS NULL AND l.created_at BETWEEN :from AND :to GROUP BY l.assigned_to, label ORDER BY total DESC", 'total'],
            'lead_status' => ['leads', 'Lead status report', 'Current pipeline stage of leads created in the period.', 'label',
                ['label' => ['Status', 'text'], 'total' => ['Leads', 'int'], 'share' => ['Share %', 'pct'], 'budget' => ['Estimated budget', 'money']],
                "SELECT s.name label, COUNT(l.id) total, ROUND(100 * COUNT(l.id) / NULLIF((SELECT COUNT(*) FROM leads x WHERE x.deleted_at IS NULL AND x.created_at BETWEEN :from2 AND :to2),0),1) share, COALESCE(SUM(l.estimated_budget),0) budget
                 FROM lead_statuses s LEFT JOIN leads l ON l.status_id = s.id AND l.deleted_at IS NULL AND l.created_at BETWEEN :from AND :to GROUP BY s.id, label ORDER BY s.sort_order", 'total'],
            'lead_lost' => ['leads', 'Lost lead analysis', 'Why leads were lost, and how much potential business they represented.', 'label',
                ['label' => ['Lost reason', 'text'], 'total' => ['Leads', 'int'], 'share' => ['Share of lost %', 'pct'], 'budget' => ['Budget lost', 'money']],
                "SELECT COALESCE(lr.name,'No reason') label, COUNT(*) total, ROUND(100 * COUNT(*) / NULLIF((SELECT COUNT(*) FROM leads x JOIN lead_statuses xs ON xs.id = x.status_id AND xs.is_lost = 1 WHERE x.deleted_at IS NULL AND x.updated_at BETWEEN :from2 AND :to2),0),1) share, COALESCE(SUM(l.estimated_budget),0) budget
                 FROM leads l JOIN lead_statuses s ON s.id = l.status_id AND s.is_lost = 1 LEFT JOIN lost_reasons lr ON lr.id = l.lost_reason_id WHERE l.deleted_at IS NULL AND COALESCE(l.updated_at, l.created_at) BETWEEN :from AND :to GROUP BY label ORDER BY total DESC", 'total'],
            // ------------------------------------------------------------ sales
            'sales_daily' => ['sales', 'Daily sales', 'Orders booked and money collected per day.', 'date',
                ['d' => ['Date', 'date'], 'orders' => ['Orders', 'int'], 'value' => ['Order value', 'money'], 'collected' => ['Collected', 'money']],
                "SELECT d, SUM(orders) orders, SUM(value) value, SUM(collected) collected FROM (
                   SELECT o.order_date d, COUNT(*) orders, SUM(o.grand_total) value, 0 collected FROM orders o WHERE o.status <> 'cancelled' AND o.order_date BETWEEN :dfrom AND :dto GROUP BY o.order_date
                   UNION ALL SELECT p.payment_date, 0, 0, SUM(CASE WHEN p.payment_type='refund' THEN -p.amount ELSE p.amount END) FROM payments p WHERE p.status = 'received' AND p.payment_date BETWEEN :dfrom2 AND :dto2 GROUP BY p.payment_date
                 ) x GROUP BY d ORDER BY d DESC", 'value'],
            'sales_monthly' => ['sales', 'Monthly sales', 'Orders, taxable value and GST by month.', 'month',
                ['m' => ['Month', 'text'], 'orders' => ['Orders', 'int'], 'taxable' => ['Taxable value', 'money'], 'tax' => ['GST', 'money'], 'value' => ['Order value', 'money'], 'paid' => ['Received to date', 'money']],
                "SELECT DATE_FORMAT(o.order_date,'%Y-%m') m, COUNT(*) orders, SUM(o.taxable_amount) taxable, SUM(o.tax_total) tax, SUM(o.grand_total) value, SUM(o.amount_paid) paid
                 FROM orders o WHERE o.status <> 'cancelled' AND o.order_date BETWEEN :dfrom AND :dto GROUP BY m ORDER BY m DESC", 'value'],
            'sales_product' => ['sales', 'Product-wise sales', 'Quantities and taxable value per product ordered.', 'label',
                ['label' => ['Product', 'text'], 'sku' => ['SKU', 'text'], 'qty' => ['Qty', 'int'], 'orders' => ['Orders', 'int'], 'value' => ['Taxable value', 'money']],
                "SELECT oi.name label, COALESCE(oi.sku,'') sku, SUM(oi.qty) qty, COUNT(DISTINCT o.id) orders, SUM(oi.taxable_amount) value FROM order_items oi JOIN orders o ON o.id = oi.order_id
                 WHERE oi.item_type = 'product' AND o.status <> 'cancelled' AND o.order_date BETWEEN :dfrom AND :dto GROUP BY oi.product_id, label, sku ORDER BY value DESC LIMIT 500", 'value'],
            'sales_category' => ['sales', 'Category-wise sales', 'Sales split by product category.', 'label',
                ['label' => ['Category', 'text'], 'qty' => ['Qty', 'int'], 'value' => ['Taxable value', 'money'], 'share' => ['Share %', 'pct']],
                "SELECT COALESCE(pc.name,'Uncategorised / custom') label, SUM(oi.qty) qty, SUM(oi.taxable_amount) value,
                   ROUND(100 * SUM(oi.taxable_amount) / NULLIF((SELECT SUM(x.taxable_amount) FROM order_items x JOIN orders xo ON xo.id = x.order_id WHERE x.item_type='product' AND xo.status <> 'cancelled' AND xo.order_date BETWEEN :dfrom2 AND :dto2),0),1) share
                 FROM order_items oi JOIN orders o ON o.id = oi.order_id LEFT JOIN products p ON p.id = oi.product_id LEFT JOIN product_categories pc ON pc.id = p.category_id
                 WHERE oi.item_type = 'product' AND o.status <> 'cancelled' AND o.order_date BETWEEN :dfrom AND :dto GROUP BY label ORDER BY value DESC", 'value'],
            'sales_customer' => ['sales', 'Customer-wise sales', 'Order value, payments and balance per customer.', 'label',
                ['label' => ['Customer', 'text'], 'code' => ['Customer ID', 'text'], 'orders' => ['Orders', 'int'], 'value' => ['Order value', 'money'], 'paid' => ['Paid', 'money'], 'balance' => ['Outstanding', 'money']],
                "SELECT c.name label, c.customer_code code, COUNT(*) orders, SUM(o.grand_total) value, SUM(o.amount_paid) paid, SUM(o.balance_due) balance FROM orders o JOIN customers c ON c.id = o.customer_id
                 WHERE o.status <> 'cancelled' AND o.order_date BETWEEN :dfrom AND :dto GROUP BY c.id, label, code ORDER BY value DESC LIMIT 500", 'value'],
            'sales_employee' => ['sales', 'Employee-wise sales', 'Quotations and orders per sales owner.', 'label',
                ['label' => ['Employee', 'text'], 'quotes' => ['Quotations', 'int'], 'quote_value' => ['Quoted value', 'money'], 'orders' => ['Orders', 'int'], 'value' => ['Order value', 'money'], 'paid' => ['Collected', 'money']],
                "SELECT u.name label,
                   (SELECT COUNT(*) FROM quotations q WHERE q.deleted_at IS NULL AND q.assigned_to = u.id AND q.quote_date BETWEEN :dfrom AND :dto) quotes,
                   (SELECT COALESCE(SUM(q.grand_total),0) FROM quotations q WHERE q.deleted_at IS NULL AND q.assigned_to = u.id AND q.quote_date BETWEEN :dfrom2 AND :dto2) quote_value,
                   (SELECT COUNT(*) FROM orders o WHERE o.status <> 'cancelled' AND o.assigned_to = u.id AND o.order_date BETWEEN :dfrom3 AND :dto3) orders,
                   (SELECT COALESCE(SUM(o.grand_total),0) FROM orders o WHERE o.status <> 'cancelled' AND o.assigned_to = u.id AND o.order_date BETWEEN :dfrom4 AND :dto4) value,
                   (SELECT COALESCE(SUM(o.amount_paid),0) FROM orders o WHERE o.status <> 'cancelled' AND o.assigned_to = u.id AND o.order_date BETWEEN :dfrom5 AND :dto5) paid
                 FROM users u WHERE u.is_active = 1 HAVING quotes > 0 OR orders > 0 ORDER BY value DESC", 'value'],
            'quote_conversion' => ['sales', 'Quotation conversion report', 'How many quotations turn into orders, per owner.', 'label',
                ['label' => ['Owner', 'text'], 'total' => ['Quotations', 'int'], 'sent' => ['Sent / viewed', 'int'], 'approved' => ['Approved', 'int'], 'converted' => ['Converted', 'int'], 'rejected' => ['Rejected / expired', 'int'], 'conv' => ['Conversion %', 'pct'], 'value' => ['Converted value', 'money']],
                "SELECT COALESCE(u.name,'Unassigned') label, COUNT(*) total, SUM(q.status IN ('sent','viewed','negotiation','pending_approval')) sent, SUM(q.status = 'approved') approved, SUM(q.status = 'converted') converted,
                   SUM(q.status IN ('rejected','expired')) rejected, " . $pct("SUM(q.status = 'converted')", 'COUNT(*)') . " conv, SUM(CASE WHEN q.status = 'converted' THEN q.grand_total ELSE 0 END) value
                 FROM quotations q LEFT JOIN users u ON u.id = q.assigned_to WHERE q.deleted_at IS NULL AND q.quote_date BETWEEN :dfrom AND :dto GROUP BY q.assigned_to, label ORDER BY total DESC", 'total'],
            'revenue' => ['sales', 'Revenue report', 'Invoiced, collected and refunded by month.', 'month',
                ['m' => ['Month', 'text'], 'invoiced' => ['Invoiced', 'money'], 'collected' => ['Collected', 'money'], 'refunds' => ['Refunds', 'money'], 'net' => ['Net collected', 'money']],
                "SELECT m, SUM(invoiced) invoiced, SUM(collected) collected, SUM(refunds) refunds, SUM(collected) - SUM(refunds) net FROM (
                   SELECT DATE_FORMAT(i.invoice_date,'%Y-%m') m, SUM(i.grand_total) invoiced, 0 collected, 0 refunds FROM invoices i WHERE i.status <> 'cancelled' AND i.invoice_date BETWEEN :dfrom AND :dto GROUP BY m
                   UNION ALL SELECT DATE_FORMAT(p.payment_date,'%Y-%m'), 0, SUM(CASE WHEN p.payment_type <> 'refund' THEN p.amount ELSE 0 END), SUM(CASE WHEN p.payment_type = 'refund' THEN p.amount ELSE 0 END) FROM payments p WHERE p.status = 'received' AND p.payment_date BETWEEN :dfrom2 AND :dto2 GROUP BY 1
                 ) x GROUP BY m ORDER BY m DESC", 'net'],
            // -------------------------------------------------------- financial
            'fin_invoiced' => ['financial', 'Total invoiced', 'Every tax invoice issued in the period.', 'date',
                ['invoice_date' => ['Date', 'date'], 'invoice_number' => ['Invoice', 'text'], 'bill_name' => ['Customer', 'text'], 'bill_gstin' => ['GSTIN', 'text'], 'taxable_amount' => ['Taxable', 'money'], 'tax_total' => ['GST', 'money'], 'grand_total' => ['Total', 'money'], 'balance_due' => ['Balance', 'money'], 'status' => ['Status', 'text']],
                "SELECT i.invoice_date, i.invoice_number, i.bill_name, COALESCE(i.bill_gstin,'') bill_gstin, i.taxable_amount, i.tax_total, i.grand_total, i.balance_due, i.status FROM invoices i WHERE i.status <> 'cancelled' AND i.invoice_date BETWEEN :dfrom AND :dto ORDER BY i.invoice_date DESC, i.id DESC", 'grand_total'],
            'fin_collected' => ['financial', 'Total collected', 'Payments received by method (refunds shown separately).', 'label',
                ['label' => ['Method', 'text'], 'count' => ['Payments', 'int'], 'received' => ['Received', 'money'], 'refunds' => ['Refunds', 'money'], 'net' => ['Net', 'money']],
                "SELECT p.method label, COUNT(*) count, SUM(CASE WHEN p.payment_type <> 'refund' THEN p.amount ELSE 0 END) received, SUM(CASE WHEN p.payment_type = 'refund' THEN p.amount ELSE 0 END) refunds,
                   SUM(CASE WHEN p.payment_type = 'refund' THEN -p.amount ELSE p.amount END) net FROM payments p WHERE p.status = 'received' AND p.payment_date BETWEEN :dfrom AND :dto GROUP BY p.method ORDER BY net DESC", 'net'],
            'fin_outstanding' => ['financial', 'Outstanding payments', 'Open balances on all orders (not limited by date).', 'label',
                ['label' => ['Customer', 'text'], 'order_number' => ['Order', 'text'], 'order_date' => ['Order date', 'date'], 'grand_total' => ['Total', 'money'], 'amount_paid' => ['Paid', 'money'], 'balance_due' => ['Balance', 'money'], 'due' => ['Invoice due', 'date']],
                "SELECT o.bill_name label, o.order_number, o.order_date, o.grand_total, o.amount_paid, o.balance_due, (SELECT i.due_date FROM invoices i WHERE i.order_id = o.id AND i.status <> 'cancelled' LIMIT 1) due
                 FROM orders o WHERE o.status <> 'cancelled' AND o.balance_due > 0 ORDER BY o.balance_due DESC", 'balance_due'],
            'fin_overdue' => ['financial', 'Overdue invoices', 'Invoices past their due date with a balance.', 'label',
                ['label' => ['Customer', 'text'], 'invoice_number' => ['Invoice', 'text'], 'due_date' => ['Due date', 'date'], 'days' => ['Days overdue', 'int'], 'grand_total' => ['Total', 'money'], 'balance_due' => ['Balance', 'money']],
                "SELECT i.bill_name label, i.invoice_number, i.due_date, DATEDIFF(CURDATE(), i.due_date) days, i.grand_total, i.balance_due FROM invoices i
                 WHERE i.status IN ('pending','partially_paid','overdue') AND i.due_date < CURDATE() AND i.balance_due > 0 ORDER BY days DESC", 'balance_due'],
            'fin_gst' => ['financial', 'GST summary', 'Output tax on invoices by month and rate (for GSTR-1 / 3B preparation).', 'month',
                ['m' => ['Month', 'text'], 'rate' => ['GST rate %', 'pct'], 'taxable' => ['Taxable value', 'money'], 'cgst' => ['CGST', 'money'], 'sgst' => ['SGST', 'money'], 'igst' => ['IGST', 'money'], 'tax' => ['Total tax', 'money']],
                "SELECT DATE_FORMAT(i.invoice_date,'%Y-%m') m, ii.gst_rate rate, SUM(ii.taxable_amount) taxable, SUM(ii.cgst_amount) cgst, SUM(ii.sgst_amount) sgst, SUM(ii.igst_amount) igst, SUM(ii.cgst_amount + ii.sgst_amount + ii.igst_amount) tax
                 FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id WHERE i.status <> 'cancelled' AND i.invoice_date BETWEEN :dfrom AND :dto GROUP BY m, rate ORDER BY m DESC, rate", 'tax'],
            'fin_notes' => ['financial', 'Credit and debit notes', 'Notes issued against tax invoices in the period, for GSTR-1 table 9B (cancelled notes excluded).', 'label',
                ['label' => ['Note', 'text'], 'kind' => ['Type', 'text'], 'note_date' => ['Date', 'date'], 'invoice_number' => ['Invoice', 'text'], 'customer' => ['Customer', 'text'], 'gstin' => ['GSTIN', 'text'],
                 'rate' => ['GST rate %', 'pct'], 'taxable' => ['Taxable value', 'money'], 'cgst' => ['CGST', 'money'], 'sgst' => ['SGST', 'money'], 'igst' => ['IGST', 'money'], 'total' => ['Note value', 'money']],
                "SELECT n.note_number label, IF(n.note_type = 'credit', 'Credit', 'Debit') kind, n.note_date, i.invoice_number, i.bill_name customer, COALESCE(i.bill_gstin, 'Unregistered') gstin,
                        n.gst_rate rate, IF(n.note_type = 'credit', -n.taxable_amount, n.taxable_amount) taxable, IF(n.note_type = 'credit', -n.cgst_amount, n.cgst_amount) cgst,
                        IF(n.note_type = 'credit', -n.sgst_amount, n.sgst_amount) sgst, IF(n.note_type = 'credit', -n.igst_amount, n.igst_amount) igst, IF(n.note_type = 'credit', -n.total, n.total) total
                 FROM invoice_notes n JOIN invoices i ON i.id = n.invoice_id WHERE n.status = 'issued' AND n.note_date BETWEEN :dfrom AND :dto ORDER BY n.note_date, n.note_number", 'total'],
            'fin_hsn' => ['financial', 'HSN-wise summary', 'Quantities and tax per HSN/SAC code (GSTR-1 table 12).', 'label',
                ['label' => ['HSN / SAC', 'text'], 'unit' => ['UQC', 'text'], 'qty' => ['Qty', 'int'], 'taxable' => ['Taxable value', 'money'], 'cgst' => ['CGST', 'money'], 'sgst' => ['SGST', 'money'], 'igst' => ['IGST', 'money']],
                "SELECT COALESCE(NULLIF(ii.hsn_code,''),'Not set') label, ii.unit, SUM(ii.qty) qty, SUM(ii.taxable_amount) taxable, SUM(ii.cgst_amount) cgst, SUM(ii.sgst_amount) sgst, SUM(ii.igst_amount) igst
                 FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id WHERE i.status <> 'cancelled' AND i.invoice_date BETWEEN :dfrom AND :dto GROUP BY label, ii.unit ORDER BY taxable DESC", 'taxable'],
        ];
    }

    private const GROUP_PERM = ['leads' => 'reports.leads', 'sales' => 'reports.sales', 'financial' => 'reports.financial'];
    private const GROUP_LABEL = ['leads' => 'Lead reports', 'sales' => 'Sales reports', 'financial' => 'Financial reports'];

    public function index(): void
    {
        $groups = [];
        foreach ($this->catalogue() as $key => $r) {
            if (Auth::can(self::GROUP_PERM[$r[0]])) {
                $groups[$r[0]][$key] = $r;
            }
        }
        $this->render('reports/index', ['groups' => $groups, 'labels' => self::GROUP_LABEL], ['title' => 'Reports & Analytics', 'active' => 'reports']);
    }

    /** Converts the :named placeholders used in the catalogue into positional parameters. */
    private function execute(string $sql, string $from, string $to): array
    {
        $values = [];
        $sql = preg_replace_callback('/:(from|to|dfrom|dto)(\d?)/', function ($m) use (&$values, $from, $to) {
            $values[] = match ($m[1]) {
                'from' => $from . ' 00:00:00',
                'to' => $to . ' 23:59:59',
                'dfrom' => $from,
                'dto' => $to,
            };
            return '?';
        }, $sql);
        return DB::all($sql, $values);
    }

    public function run(): void
    {
        $key = (string)input('report', '');
        $cat = $this->catalogue();
        if (!isset($cat[$key])) {
            abort(404, 'Unknown report.');
        }
        [$group, $title, $desc, $chartBy, $cols, $sql, $chartCol] = $cat[$key];
        Auth::require(self::GROUP_PERM[$group]);
        require_once APP_ROOT . '/modules/dashboard/controller.php';
        [$from, $to, $rangeKey] = DashboardController::range();
        $rows = $this->execute($sql, $from, $to);
        $totals = [];
        foreach ($cols as $c => [$label, $type]) {
            if (in_array($type, ['int', 'money'], true) && !in_array($c, ['days'], true)) {
                $totals[$c] = array_sum(array_map(fn($r) => (float)($r[$c] ?? 0), $rows));
            }
        }
        $format = input('format');
        if (in_array($format, ['csv', 'xlsx'], true)) {
            audit('export', 'report', null, null, ['report' => $key, 'from' => $from, 'to' => $to]);
            $out = array_map(fn($r) => array_map(fn($c) => $r[$c] ?? '', array_keys($cols)), $rows);
            Spreadsheet::download('report-' . $key . '-' . $from . '-to-' . $to, array_map(fn($c) => $c[0], array_values($cols)), $out, $format);
        }
        $this->render('reports/run', compact('key', 'group', 'title', 'desc', 'cols', 'rows', 'totals', 'from', 'to', 'rangeKey', 'chartBy', 'chartCol'), ['title' => $title, 'active' => 'reports', 'charts' => true]);
    }
}
