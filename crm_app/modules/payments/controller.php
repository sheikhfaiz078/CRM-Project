<?php
declare(strict_types=1);

/** Payments, receipts, tax invoices and outstanding balances. */
final class PaymentsController extends Controller
{
    protected array $perm = ['payments.view', 'invoices.view'];
    protected array $postOnly = ['save', 'void', 'invoice_create', 'invoice_cancel', 'proforma_create', 'proforma_cancel', 'note_create', 'note_cancel'];

    private function summary(): array
    {
        [$s, $p] = Scope::orders('o');
        $month = date('Y-m-01');
        return [
            'collected_month' => (float)DB::val("SELECT COALESCE(SUM(CASE WHEN py.payment_type='refund' THEN -py.amount ELSE py.amount END),0) FROM payments py JOIN orders o ON o.id = py.order_id WHERE py.status = 'received' AND py.payment_date >= ?" . $s, array_merge([$month], $p)),
            'outstanding' => (float)DB::val("SELECT COALESCE(SUM(o.balance_due),0) FROM orders o WHERE o.status <> 'cancelled'" . $s, $p),
            'invoiced_unpaid' => (float)DB::val("SELECT COALESCE(SUM(i.balance_due),0) FROM invoices i JOIN orders o ON o.id = i.order_id WHERE i.status IN ('pending','partially_paid','overdue')" . $s, $p),
            'overdue' => DB::row("SELECT COUNT(*) n, COALESCE(SUM(i.balance_due),0) amt FROM invoices i JOIN orders o ON o.id = i.order_id WHERE i.status IN ('pending','partially_paid','overdue') AND i.due_date < CURDATE()" . $s, $p),
        ];
    }

    public function index(): void
    {
        $tab = input_in('tab', ['payments', 'invoices'], Auth::can('payments.view') ? 'payments' : 'invoices');
        [$s, $p] = Scope::orders('o');
        if ($tab === 'invoices') {
            Auth::require('invoices.view');
            $w = '1=1' . $s;
            if ($st = input_in('status', array_keys(lists('invoice_status')))) {
                $w .= $st === 'overdue' ? " AND i.status IN ('pending','partially_paid','overdue') AND i.due_date < CURDATE()" : ' AND i.status = ?';
                if ($st !== 'overdue') {
                    $p[] = $st;
                }
            }
            if ($q = input_str('q', 100)) {
                $like = '%' . str_replace(['%', '_'], ['\%', '\_'], $q) . '%';
                $w .= ' AND (i.invoice_number LIKE ? OR i.bill_name LIKE ? OR o.order_number LIKE ? OR i.bill_gstin LIKE ?)';
                array_push($p, $like, $like, $like, $like);
            }
            if ($d = input_date('from')) { $w .= ' AND i.invoice_date >= ?'; $p[] = $d; }
            if ($d = input_date('to')) { $w .= ' AND i.invoice_date <= ?'; $p[] = $d; }
            $from = 'FROM invoices i JOIN orders o ON o.id = i.order_id';
            $page = paginate("SELECT COUNT(*) $from WHERE $w", "SELECT i.*, o.order_number $from WHERE $w ORDER BY i.id DESC", $p);
        } else {
            Auth::require('payments.view');
            $w = '1=1' . $s;
            if ($m = input_in('method', array_keys(lists('payment_method')))) { $w .= ' AND py.method = ?'; $p[] = $m; }
            if ($t = input_in('type', array_keys(lists('payment_type')))) { $w .= ' AND py.payment_type = ?'; $p[] = $t; }
            if (input('void') !== '1') { $w .= " AND py.status = 'received'"; }
            if ($q = input_str('q', 100)) {
                $like = '%' . str_replace(['%', '_'], ['\%', '\_'], $q) . '%';
                $w .= ' AND (py.receipt_number LIKE ? OR py.reference_no LIKE ? OR o.order_number LIKE ? OR o.bill_name LIKE ?)';
                array_push($p, $like, $like, $like, $like);
            }
            if ($d = input_date('from')) { $w .= ' AND py.payment_date >= ?'; $p[] = $d; }
            if ($d = input_date('to')) { $w .= ' AND py.payment_date <= ?'; $p[] = $d; }
            $from = 'FROM payments py JOIN orders o ON o.id = py.order_id LEFT JOIN invoices i ON i.id = py.invoice_id LEFT JOIN users u ON u.id = py.recorded_by';
            $page = paginate("SELECT COUNT(*) $from WHERE $w", "SELECT py.*, o.order_number, o.bill_name, i.invoice_number, u.name recorder $from WHERE $w ORDER BY py.payment_date DESC, py.id DESC", $p);
        }
        $this->render('payments/index', ['tab' => $tab, 'page' => $page, 'sum' => $this->summary()], ['title' => 'Payments', 'active' => 'payments']);
    }

    public function outstanding(): void
    {
        [$s, $p] = Scope::orders('o');
        $rows = DB::all("SELECT o.id, o.order_number, o.order_date, o.bill_name, o.bill_phone, o.customer_id, o.grand_total, o.amount_paid, o.balance_due, o.status,
                i.id invoice_id, i.invoice_number, i.due_date, DATEDIFF(CURDATE(), COALESCE(i.due_date, o.order_date)) age, u.name owner
            FROM orders o LEFT JOIN invoices i ON i.order_id = o.id AND i.status <> 'cancelled' LEFT JOIN users u ON u.id = o.assigned_to
            WHERE o.status <> 'cancelled' AND o.balance_due > 0" . $s . ' ORDER BY age DESC LIMIT 500', $p);
        $buckets = ['Not due' => 0, '0–30 days' => 0, '31–60 days' => 0, '61–90 days' => 0, '90+ days' => 0];
        foreach ($rows as $r) {
            $age = $r['invoice_id'] ? (int)$r['age'] : -1;
            $key = $age < 0 ? 'Not due' : ($age <= 30 ? '0–30 days' : ($age <= 60 ? '31–60 days' : ($age <= 90 ? '61–90 days' : '90+ days')));
            $buckets[$key] += (float)$r['balance_due'];
        }
        $this->render('payments/outstanding', ['rows' => $rows, 'buckets' => $buckets, 'sum' => $this->summary()], ['title' => 'Outstanding payments', 'active' => 'payments']);
    }

    // ------------------------------------------------------------ payments
    public function form(): void
    {
        Auth::require('payments.record');
        $o = Scope::order((int)input_int('order_id'));
        $this->modal('payments/_form', ['o' => $o, 'canRefund' => Auth::can('payments.void') && (float)$o['amount_paid'] > 0]);
    }

    public function save(): void
    {
        Auth::require('payments.record');
        $o = Scope::order((int)input_int('order_id'));
        $type = input_in('payment_type', ['auto', 'advance', 'partial', 'full', 'refund'], 'auto');
        if ($type === 'refund') {
            Auth::require('payments.void');
        }
        $v = new Validator();
        $amount = input_dec('amount');
        $date = input_date('payment_date');
        $method = input_in('method', array_keys(lists('payment_method')));
        $v->required('amount', $amount, 'Amount')->required('payment_date', $date, 'Payment date')->required('method', $method, 'Payment method');
        if ($amount !== null && $amount <= 0) {
            $v->add('amount', 'Amount must be greater than zero.');
        }
        if ($date && $date > today()) {
            $v->add('payment_date', 'Payment date cannot be in the future.');
        }
        if (in_array($method, ['neft', 'rtgs', 'imps', 'upi', 'bank_transfer', 'cheque', 'gateway'], true) && !input_str('reference_no', 100)) {
            $v->add('reference_no', 'Enter the UTR / transaction / cheque reference.');
        }
        $v->failIfErrors();
        $res = $this->attempt(fn() => OrderService::recordPayment((int)$o['id'], [
            'amount' => $amount, 'payment_date' => $date, 'method' => $method, 'payment_type' => $type === 'auto' ? null : $type,
            'reference_no' => input_str('reference_no', 100), 'bank_name' => input_str('bank_name', 100), 'notes' => input_str('notes', 255),
        ]));
        json_ok(($type === 'refund' ? 'Refund' : 'Payment') . ' recorded. Receipt ' . $res['receipt'] . '.', ['reload' => true]);
    }

    public function void(): void
    {
        Auth::require('payments.void');
        $pay = DB::row('SELECT * FROM payments WHERE id = ?', [$this->id()]) ?? json_fail('Payment not found.');
        Scope::order((int)$pay['order_id']);
        $reason = input_str('reason', 255);
        if (!$reason) {
            json_fail('A reason is required to void a payment.');
        }
        $this->attempt(fn() => OrderService::voidPayment((int)$pay['id'], $reason));
        json_ok('Payment ' . $pay['receipt_number'] . ' voided. Balances recalculated.', ['reload' => true]);
    }

    public function receipt(): void
    {
        $pay = DB::row('SELECT py.*, o.order_number, o.bill_name, o.bill_company, o.bill_address, o.bill_gstin, o.grand_total, o.amount_paid order_paid, o.balance_due, i.invoice_number, u.name recorder
            FROM payments py JOIN orders o ON o.id = py.order_id LEFT JOIN invoices i ON i.id = py.invoice_id LEFT JOIN users u ON u.id = py.recorded_by WHERE py.id = ?', [$this->id()]) ?? abort(404);
        Scope::order((int)$pay['order_id']);
        $this->document('payments/receipt', ['p' => $pay, 'title' => 'Receipt ' . $pay['receipt_number'], 'filename' => 'Receipt-' . $pay['receipt_number']]);
    }

    // ------------------------------------------------------------ invoices
    public function invoice_form(): void
    {
        Auth::require('invoices.create');
        $o = Scope::order((int)input_int('order_id'));
        $this->modal('payments/_invoice_form', ['o' => $o]);
    }

    public function invoice_create(): void
    {
        Auth::require('invoices.create');
        $o = Scope::order((int)input_int('order_id'));
        $date = input_date('invoice_date') ?? today();
        $due = input_date('due_date');
        if ($due && $due < $date) {
            json_fail('Due date must be on or after the invoice date.', ['due_date' => 'Invalid']);
        }
        $iid = $this->attempt(fn() => OrderService::createInvoice((int)$o['id'], $date, $due, input_str('notes', 2000)));
        flash('success', 'Tax invoice generated.');
        json_ok('', ['redirect' => url('payments/invoice', ['id' => $iid])]);
    }

    private function findInvoice(int $id): array
    {
        $inv = DB::row('SELECT i.*, o.order_number, o.status order_status FROM invoices i JOIN orders o ON o.id = i.order_id WHERE i.id = ?', [$id]) ?? abort(404);
        Scope::order((int)$inv['order_id']);
        return $inv;
    }

    public function invoice(): void
    {
        Auth::require('invoices.view');
        $inv = $this->findInvoice($this->id());
        $this->render('payments/invoice', [
            'inv' => $inv,
            'items' => DB::all('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY sort_order, id', [$inv['id']]),
            'payments' => DB::all("SELECT * FROM payments WHERE order_id = ? ORDER BY payment_date, id", [$inv['order_id']]),
            'notes' => DB::all('SELECT * FROM invoice_notes WHERE invoice_id = ? ORDER BY id', [$inv['id']]),
        ], ['title' => $inv['invoice_number'], 'active' => 'payments']);
    }

    public function invoice_pdf(): void
    {
        Auth::require('invoices.view');
        $inv = $this->findInvoice($this->id());
        $items = DB::all('SELECT ii.*, p.warranty_months FROM invoice_items ii LEFT JOIN products p ON p.id = ii.product_id WHERE ii.invoice_id = ? ORDER BY ii.sort_order, ii.id', [$inv['id']]);
        $this->document('payments/invoice_document', ['inv' => $inv, 'items' => $items, 'title' => 'Tax invoice ' . $inv['invoice_number'], 'filename' => 'Invoice-' . str_replace('/', '-', $inv['invoice_number'])]);
    }

    public function invoice_cancel(): void
    {
        Auth::require('invoices.cancel');
        $inv = $this->findInvoice($this->id());
        $reason = input_str('reason', 255);
        if (!$reason) {
            json_fail('Give a reason for cancelling the invoice.');
        }
        $this->attempt(fn() => OrderService::cancelInvoice((int)$inv['id'], $reason));
        OrderService::recalc((int)$inv['order_id']);
        json_ok('Invoice cancelled. Payments stay linked to the order; you can issue a corrected invoice.', ['reload' => true]);
    }
    // ------------------------------------------------------------ proforma invoices
    public function proforma_form(): void
    {
        Auth::require('invoices.create');
        $o = Scope::order((int)input_int('order_id'));
        $this->modal('payments/_proforma_form', ['o' => $o]);
    }

    public function proforma_create(): void
    {
        Auth::require('invoices.create');
        $o = Scope::order((int)input_int('order_id'));
        $date = input_date('proforma_date') ?? today();
        $valid = input_date('valid_until');
        if ($valid && $valid < $date) {
            json_fail('Valid until must be on or after the proforma date.', ['valid_until' => 'Invalid']);
        }
        $id = $this->attempt(fn() => BillingDocs::createProforma((int)$o['id'], $date, $valid, input_str('notes', 2000)));
        json_ok('Proforma invoice issued.', ['redirect' => url('payments/proforma', ['id' => $id])]);
    }

    public function proforma(): void
    {
        Auth::require('invoices.view');
        $pi = DB::row('SELECT p.*, o.order_number FROM proforma_invoices p JOIN orders o ON o.id = p.order_id WHERE p.id = ?', [$this->id()]) ?? abort(404);
        Scope::order((int)$pi['order_id']);
        $this->document('payments/proforma_document', ['pi' => $pi, 'items' => json_decode((string)$pi['items_json'], true) ?: [],
            'title' => 'Proforma invoice ' . $pi['proforma_number'], 'filename' => 'Proforma-' . str_replace('/', '-', $pi['proforma_number'])]);
    }

    public function proforma_cancel(): void
    {
        Auth::require('invoices.cancel');
        $pi = DB::row('SELECT * FROM proforma_invoices WHERE id = ?', [$this->id()]) ?? json_fail('Proforma invoice not found.');
        Scope::order((int)$pi['order_id']);
        $reason = input_str('reason', 255) ?: json_fail('Give a reason for cancelling the proforma invoice.');
        $this->attempt(fn() => BillingDocs::cancelProforma((int)$pi['id'], $reason));
        json_ok('Proforma invoice cancelled.', ['reload' => true]);
    }

    // --------------------------------------------------------- credit / debit notes
    public function note_form(): void
    {
        Auth::require('invoices.create');
        $inv = $this->findInvoice((int)input_int('invoice_id'));
        $type = input_in('type', ['credit', 'debit'], 'credit');
        $rate = (float)(DB::val('SELECT gst_rate FROM invoice_items WHERE invoice_id = ? ORDER BY taxable_amount DESC LIMIT 1', [$inv['id']]) ?? 18);
        $this->modal('payments/_note_form', ['inv' => $inv, 'type' => $type, 'rate' => $rate]);
    }

    public function note_create(): void
    {
        Auth::require('invoices.create');
        $inv = $this->findInvoice((int)input_int('invoice_id'));
        $type = input_in('type', ['credit', 'debit'], 'credit');
        $reason = input_str('reason', 255);
        if (!$reason) {
            json_fail('Give the reason for the note.', ['reason' => 'Required']);
        }
        $id = $this->attempt(fn() => BillingDocs::createNote((int)$inv['id'], $type, input_date('note_date') ?? today(), $reason,
            (float)(input_dec('taxable_amount') ?? 0), (float)(input_dec('gst_rate') ?? -1)));
        json_ok(($type === 'credit' ? 'Credit' : 'Debit') . ' note issued.', ['redirect' => url('payments/invoice', ['id' => $inv['id']]), 'open' => url('payments/note', ['id' => $id])]);
    }

    public function note(): void
    {
        Auth::require('invoices.view');
        $n = DB::row('SELECT n.*, i.invoice_number, i.invoice_date, i.bill_name, i.bill_company, i.bill_address, i.bill_state_code, i.bill_gstin, i.bill_phone, i.bill_email,
            i.place_of_supply, i.supply_type FROM invoice_notes n JOIN invoices i ON i.id = n.invoice_id WHERE n.id = ?', [$this->id()]) ?? abort(404);
        Scope::order((int)$n['order_id']);
        $this->document('payments/note_document', ['n' => $n, 'title' => ($n['note_type'] === 'credit' ? 'Credit note ' : 'Debit note ') . $n['note_number'],
            'filename' => ($n['note_type'] === 'credit' ? 'Credit-note-' : 'Debit-note-') . str_replace('/', '-', $n['note_number'])]);
    }

    public function note_cancel(): void
    {
        Auth::require('invoices.cancel');
        $n = DB::row('SELECT * FROM invoice_notes WHERE id = ?', [$this->id()]) ?? json_fail('Note not found.');
        Scope::order((int)$n['order_id']);
        $reason = input_str('reason', 255) ?: json_fail('Give a reason for cancelling the note.');
        $this->attempt(fn() => BillingDocs::cancelNote((int)$n['id'], $reason));
        json_ok('Note cancelled. The invoice balance has been updated.', ['reload' => true]);
    }
}
