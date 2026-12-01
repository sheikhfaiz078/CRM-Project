<?php
declare(strict_types=1);

/** Orders, invoices and payments: the financial workflow (always transactional). */
final class OrderService
{
    public const FLOW = ['received', 'advance_pending', 'advance_received', 'processing', 'packed', 'dispatched', 'in_transit', 'delivered', 'installation_pending', 'installation_completed', 'closed'];
    private const SNAPSHOT = ['bill_name', 'bill_company', 'bill_address', 'bill_state_code', 'bill_gstin', 'bill_phone', 'bill_email', 'ship_address', 'place_of_supply', 'supply_type',
        'subtotal', 'discount_total', 'charges_total', 'taxable_amount', 'cgst_amount', 'sgst_amount', 'igst_amount', 'tax_total', 'round_off', 'grand_total'];
    private const ITEM_COLS = ['item_type', 'product_id', 'name', 'description', 'sku', 'hsn_code', 'unit', 'qty', 'unit_price', 'discount_type', 'discount_value',
        'gross_amount', 'discount_amount', 'taxable_amount', 'gst_rate', 'cgst_amount', 'sgst_amount', 'igst_amount', 'line_total', 'sort_order'];

    /** Converts an APPROVED quotation into a sales order, preserving agreed prices and taxes. */
    public static function createFromQuotation(int $quoteId, array $opts = []): array
    {
        return DB::tx(function () use ($quoteId, $opts) {
            $q = DB::row('SELECT * FROM quotations WHERE id = ? AND deleted_at IS NULL FOR UPDATE', [$quoteId]);
            if (!$q) {
                throw new DomainException('Quotation not found.');
            }
            if ($q['status'] !== 'approved') {
                throw new DomainException('Only approved quotations can be converted into orders (current status: ' . (lists('quote_status')[$q['status']] ?? $q['status']) . ').');
            }
            if (DB::val('SELECT id FROM orders WHERE quotation_id = ?', [$quoteId])) {
                throw new DomainException('This quotation has already been converted.');
            }
            if ($q['valid_until'] < today() && empty($opts['allow_expired'])) {
                throw new DomainException('The quotation validity has ended. Revise the quotation or re-approve it with a new validity date.');
            }
            $customerId = $q['customer_id'] ? (int)$q['customer_id'] : null;
            if (!$customerId && $q['lead_id']) {
                $customerId = LeadService::convert((int)$q['lead_id']);
            }
            if (!$customerId) {
                throw new DomainException('The quotation has no customer or lead to bill.');
            }
            $leadId = $q['lead_id'] ? (int)$q['lead_id'] : (DB::val('SELECT lead_id FROM customers WHERE id = ?', [$customerId]) ?: null);
            $items = DB::all("SELECT * FROM quotation_items WHERE quotation_id = ? AND item_type <> 'optional' ORDER BY sort_order, id", [$quoteId]);
            if (!$items) {
                throw new DomainException('The quotation has no billable items.');
            }
            $installation = (int)DB::val("SELECT COUNT(*) FROM quotation_items qi JOIN products p ON p.id = qi.product_id WHERE qi.quotation_id = ? AND qi.item_type = 'product' AND p.installation_required = 1", [$quoteId]) > 0;

            $order = array_intersect_key($q, array_flip(self::SNAPSHOT));
            $order += [
                'order_number' => Numbering::next('order'),
                'quotation_id' => $quoteId,
                'customer_id' => $customerId,
                'lead_id' => $leadId,
                'order_date' => today(),
                'status' => !empty($opts['advance_required']) ? 'advance_pending' : 'received',
                'expected_delivery_date' => $opts['expected_delivery_date'] ?? null,
                'warehouse_id' => Inventory::defaultWarehouse(),
                'amount_paid' => 0,
                'balance_due' => $q['grand_total'],
                'installation_required' => $installation ? 1 : 0,
                'notes' => $opts['notes'] ?? null,
                'assigned_to' => $q['assigned_to'] ?: $q['created_by'],
                'created_by' => Auth::id(),
            ];
            $orderId = DB::insert('orders', $order);
            foreach ($items as $it) {
                $row = array_intersect_key($it, array_flip(self::ITEM_COLS));
                $row['order_id'] = $orderId;
                DB::insert('order_items', $row);
            }
            DB::insert('order_status_history', ['order_id' => $orderId, 'from_status' => null, 'to_status' => $order['status'], 'note' => 'Created from quotation ' . $q['quote_number'], 'user_id' => Auth::id()]);
            DB::update('quotations', ['status' => 'converted', 'converted_order_id' => $orderId], 'id = ?', [$quoteId]);
            if (!$q['customer_id']) {
                DB::update('quotations', ['customer_id' => $customerId], 'id = ?', [$quoteId]);
            }

            $warnings = [];
            if (setting('reserve_on_order', '1') === '1') {
                $warnings = Inventory::reserveOrder($orderId);
            }
            if ($leadId) {
                LeadService::advanceTo($leadId, 'order_confirmed', 'Order ' . $order['order_number'] . ' created');
                log_activity($leadId, $customerId, 'order', 'Order ' . $order['order_number'] . ' created from quotation ' . $q['quote_number'] . ' for ' . inr($q['grand_total']) . '.');
            } else {
                log_activity(null, $customerId, 'order', 'Order ' . $order['order_number'] . ' created from quotation ' . $q['quote_number'] . '.');
            }
            audit('create', 'order', $orderId, null, ['order_number' => $order['order_number'], 'grand_total' => $q['grand_total'], 'quotation' => $q['quote_number']]);
            $link = Notifier::link('orders/view', ['id' => $orderId]);
            Notifier::send(array_merge(Notifier::usersWith('orders.update_status'), Notifier::usersWith('invoices.create')), 'order_confirmed', 'Order confirmed: ' . $order['order_number'], $q['bill_name'] . ' · ' . inr($q['grand_total']), $link);
            return ['id' => $orderId, 'number' => $order['order_number'], 'warnings' => $warnings];
        });
    }

    /** Moves an order along its workflow. Dispatch deducts stock. */
    public static function changeStatus(int $orderId, string $to, string $note = '', bool $forceNegative = false): void
    {
        if (!isset(lists('order_status')[$to]) || $to === 'cancelled') {
            throw new DomainException('Use the Cancel order action to cancel an order.');
        }
        DB::tx(function () use ($orderId, $to, $note, $forceNegative) {
            $o = DB::row('SELECT * FROM orders WHERE id = ? FOR UPDATE', [$orderId]);
            if (!$o) {
                throw new DomainException('Order not found.');
            }
            if ($o['status'] === $to) {
                return;
            }
            if ($o['status'] === 'cancelled') {
                throw new DomainException('Cancelled orders cannot be updated.');
            }
            if ($o['status'] === 'closed' && !Auth::isSuperAdmin()) {
                throw new DomainException('Closed orders can only be reopened by a Super Admin.');
            }
            $fromIdx = array_search($o['status'], self::FLOW, true);
            $toIdx = array_search($to, self::FLOW, true);
            if ($toIdx < $fromIdx && trim($note) === '') {
                throw new DomainException('Moving an order backwards needs a note explaining why.');
            }
            if ($to === 'closed' && (float)$o['balance_due'] > 0.009) {
                throw new DomainException('This order still has ' . inr($o['balance_due']) . ' outstanding. Record the payment before closing it.');
            }
            if (in_array($to, ['installation_pending', 'installation_completed'], true) && !(int)$o['installation_required']) {
                DB::update('orders', ['installation_required' => 1], 'id = ?', [$orderId]);
            }
            $dispatchIdx = array_search('dispatched', self::FLOW, true);
            if ($toIdx >= $dispatchIdx && !in_array($o['stock_state'], ['deducted', 'returned'], true)) {
                Inventory::dispatchOrder($orderId, $forceNegative);
            }
            DB::update('orders', ['status' => $to], 'id = ?', [$orderId]);
            DB::insert('order_status_history', ['order_id' => $orderId, 'from_status' => $o['status'], 'to_status' => $to, 'note' => $note !== '' ? mb_substr($note, 0, 255) : null, 'user_id' => Auth::id()]);
            if ($to === 'installation_pending' && !DB::val('SELECT 1 FROM installations WHERE order_id = ?', [$orderId])) {
                DB::insert('installations', ['order_id' => $orderId, 'customer_id' => $o['customer_id'], 'site_address' => $o['ship_address'], 'status' => 'pending', 'created_by' => Auth::id()]);
            }
            log_activity($o['lead_id'] ? (int)$o['lead_id'] : null, (int)$o['customer_id'], 'order', 'Order ' . $o['order_number'] . ' moved to ' . lists('order_status')[$to] . ($note ? ' – ' . $note : '') . '.');
        });
        WaAutomation::fire('order_status_changed', ['order_id' => $orderId]);
    }

    public static function cancel(int $orderId, string $reason, bool $returnStock): void
    {
        DB::tx(function () use ($orderId, $reason, $returnStock) {
            $o = DB::row('SELECT * FROM orders WHERE id = ? FOR UPDATE', [$orderId]);
            if (!$o || $o['status'] === 'cancelled') {
                throw new DomainException('Order not found or already cancelled.');
            }
            if (in_array($o['status'], ['closed'], true)) {
                throw new DomainException('Closed orders cannot be cancelled.');
            }
            if ((float)$o['amount_paid'] > 0.009) {
                throw new DomainException('This order has ' . inr($o['amount_paid']) . ' received. Record a refund (Payments) before cancelling so the accounts stay correct.');
            }
            if ($o['stock_state'] === 'reserved') {
                Inventory::releaseOrder($orderId, 'Order cancelled: ' . $reason);
            } elseif ($o['stock_state'] === 'deducted') {
                if ($returnStock) {
                    if (!Auth::can('inventory.adjust')) {
                        throw new DomainException('Returning dispatched stock requires the "Adjust stock" permission.');
                    }
                    Inventory::returnOrder($orderId, 'Order cancelled: ' . $reason);
                }
            }
            DB::update('orders', ['status' => 'cancelled', 'cancelled_reason' => mb_substr($reason, 0, 255), 'cancelled_at' => now(), 'cancelled_by' => Auth::id()], 'id = ?', [$orderId]);
            DB::run("UPDATE invoices SET status = 'cancelled', cancelled_reason = ?, cancelled_at = NOW() WHERE order_id = ? AND status <> 'cancelled'", ['Order cancelled: ' . mb_substr($reason, 0, 200), $orderId]);
            DB::insert('order_status_history', ['order_id' => $orderId, 'from_status' => $o['status'], 'to_status' => 'cancelled', 'note' => mb_substr($reason, 0, 255), 'user_id' => Auth::id()]);
            audit('cancel', 'order', $orderId, ['status' => $o['status'], 'stock_state' => $o['stock_state']], ['status' => 'cancelled', 'reason' => $reason, 'stock_returned' => $returnStock]);
            log_activity($o['lead_id'] ? (int)$o['lead_id'] : null, (int)$o['customer_id'], 'order', 'Order ' . $o['order_number'] . ' cancelled – ' . $reason . '.');
        });
    }

    /** Creates the tax invoice for an order (one active invoice per order). */
    public static function createInvoice(int $orderId, ?string $invoiceDate = null, ?string $dueDate = null, ?string $notes = null): int
    {
        return DB::tx(function () use ($orderId, $invoiceDate, $dueDate, $notes) {
            $o = DB::row('SELECT * FROM orders WHERE id = ? FOR UPDATE', [$orderId]);
            if (!$o || $o['status'] === 'cancelled') {
                throw new DomainException('Invoices cannot be generated for cancelled orders.');
            }
            if (DB::val("SELECT id FROM invoices WHERE order_id = ? AND status <> 'cancelled'", [$orderId])) {
                throw new DomainException('This order already has an active invoice.');
            }
            $date = $invoiceDate ?: today();
            $inv = array_intersect_key($o, array_flip(self::SNAPSHOT));
            $inv += [
                'invoice_number' => Numbering::next('invoice', $date),
                'order_id' => $orderId,
                'customer_id' => $o['customer_id'],
                'invoice_date' => $date,
                'due_date' => $dueDate ?: date('Y-m-d', strtotime($date . ' +' . (int)setting('invoice_due_days', '15') . ' days')),
                'status' => 'pending',
                'terms' => setting('invoice_terms', ''),
                'notes' => $notes,
                'created_by' => Auth::id(),
            ];
            $invoiceId = DB::insert('invoices', $inv);
            foreach (DB::all('SELECT * FROM order_items WHERE order_id = ? ORDER BY sort_order, id', [$orderId]) as $it) {
                $row = array_intersect_key($it, array_flip(self::ITEM_COLS));
                $row['invoice_id'] = $invoiceId;
                DB::insert('invoice_items', $row);
            }
            DB::run("UPDATE payments SET invoice_id = ? WHERE order_id = ? AND status = 'received'", [$invoiceId, $orderId]);
            self::recalc($orderId);
            audit('create', 'invoice', $invoiceId, null, ['invoice_number' => $inv['invoice_number'], 'grand_total' => $o['grand_total'], 'order' => $o['order_number']]);
            log_activity($o['lead_id'] ? (int)$o['lead_id'] : null, (int)$o['customer_id'], 'invoice', 'Invoice ' . $inv['invoice_number'] . ' generated for ' . inr($o['grand_total']) . '.');
            return $invoiceId;
        });
    }

    public static function cancelInvoice(int $invoiceId, string $reason): void
    {
        DB::tx(function () use ($invoiceId, $reason) {
            $inv = DB::row('SELECT * FROM invoices WHERE id = ? FOR UPDATE', [$invoiceId]);
            if (!$inv || $inv['status'] === 'cancelled') {
                throw new DomainException('Invoice not found or already cancelled.');
            }
            DB::update('invoices', ['status' => 'cancelled', 'cancelled_reason' => mb_substr($reason, 0, 255), 'cancelled_at' => now()], 'id = ?', [$invoiceId]);
            DB::run('UPDATE payments SET invoice_id = NULL WHERE invoice_id = ?', [$invoiceId]);
            audit('cancel', 'invoice', $invoiceId, ['status' => $inv['status']], ['status' => 'cancelled', 'reason' => $reason]);
        });
    }

    /** Records a payment against an order. Amounts are validated server-side. */
    public static function recordPayment(int $orderId, array $d): array
    {
        return DB::tx(function () use ($orderId, $d) {
            $o = DB::row('SELECT * FROM orders WHERE id = ? FOR UPDATE', [$orderId]);
            if (!$o) {
                throw new DomainException('Order not found.');
            }
            $amount = round((float)$d['amount'], 2);
            if ($amount <= 0) {
                throw new DomainException('Payment amount must be greater than zero.');
            }
            $isRefund = ($d['payment_type'] ?? '') === 'refund';
            if ($o['status'] === 'cancelled' && !$isRefund) {
                throw new DomainException('Cancelled orders can only receive refunds.');
            }
            if ($isRefund && $amount > (float)$o['amount_paid'] + 0.001) {
                throw new DomainException('Refund cannot exceed the amount received (' . inr($o['amount_paid']) . ').');
            }
            if (!$isRefund && $amount > (float)$o['balance_due'] + 0.001) {
                throw new DomainException('Amount exceeds the outstanding balance of ' . inr($o['balance_due']) . '.');
            }
            $type = $isRefund ? 'refund' : (abs($amount - (float)$o['balance_due']) < 0.01 ? 'full' : ((float)$o['amount_paid'] <= 0 && !DB::val("SELECT 1 FROM invoices WHERE order_id = ? AND status <> 'cancelled'", [$orderId]) ? 'advance' : 'partial'));
            if (!empty($d['payment_type']) && in_array($d['payment_type'], ['advance', 'partial', 'full'], true) && !$isRefund) {
                $type = $d['payment_type'];
            }
            $invoiceId = DB::val("SELECT id FROM invoices WHERE order_id = ? AND status <> 'cancelled' LIMIT 1", [$orderId]) ?: null;
            $receipt = Numbering::next('receipt', $d['payment_date']);
            $pid = DB::insert('payments', [
                'receipt_number' => $receipt,
                'order_id' => $orderId,
                'invoice_id' => $invoiceId,
                'customer_id' => $o['customer_id'],
                'payment_date' => $d['payment_date'],
                'amount' => $amount,
                'payment_type' => $type,
                'method' => $d['method'],
                'reference_no' => $d['reference_no'] ?? null,
                'bank_name' => $d['bank_name'] ?? null,
                'notes' => $d['notes'] ?? null,
                'recorded_by' => Auth::id(),
            ]);
            self::recalc($orderId);
            if (!$isRefund && in_array($o['status'], ['received', 'advance_pending'], true)) {
                DB::update('orders', ['status' => 'advance_received'], 'id = ?', [$orderId]);
                DB::insert('order_status_history', ['order_id' => $orderId, 'from_status' => $o['status'], 'to_status' => 'advance_received', 'note' => 'Automatic: payment ' . $receipt . ' recorded', 'user_id' => Auth::id()]);
            }
            audit('create', 'payment', $pid, null, ['receipt' => $receipt, 'order' => $o['order_number'], 'amount' => $amount, 'type' => $type, 'method' => $d['method']]);
            log_activity($o['lead_id'] ? (int)$o['lead_id'] : null, (int)$o['customer_id'], 'payment', ($isRefund ? 'Refund of ' : 'Payment of ') . inr($amount) . ' (' . (lists('payment_method')[$d['method']] ?? $d['method']) . ') recorded against ' . $o['order_number'] . ' – receipt ' . $receipt . '.');
            Notifier::send(array_values(array_filter([(int)$o['assigned_to']])), 'payment_received', ($isRefund ? 'Refund recorded: ' : 'Payment received: ') . inr($amount), $o['order_number'] . ' · ' . $o['bill_name'], Notifier::link('orders/view', ['id' => $orderId]));
            return ['id' => $pid, 'receipt' => $receipt];
        });
    }

    public static function voidPayment(int $paymentId, string $reason): void
    {
        DB::tx(function () use ($paymentId, $reason) {
            $p = DB::row('SELECT * FROM payments WHERE id = ? FOR UPDATE', [$paymentId]);
            if (!$p || $p['status'] === 'void') {
                throw new DomainException('Payment not found or already void.');
            }
            DB::update('payments', ['status' => 'void', 'void_reason' => mb_substr($reason, 0, 255), 'voided_by' => Auth::id(), 'voided_at' => now()], 'id = ?', [$paymentId]);
            self::recalc((int)$p['order_id']);
            audit('void', 'payment', $paymentId, ['status' => 'received', 'amount' => $p['amount'], 'receipt' => $p['receipt_number']], ['status' => 'void', 'reason' => $reason]);
        });
    }

    /** Re-derives paid/balance for the order and its invoice from the payments ledger. */
    public static function recalc(int $orderId): void
    {
        $o = DB::row('SELECT * FROM orders WHERE id = ?', [$orderId]);
        if (!$o) {
            return;
        }
        $sums = DB::row("SELECT COALESCE(SUM(CASE WHEN payment_type <> 'refund' THEN amount ELSE 0 END),0) received,
                                COALESCE(SUM(CASE WHEN payment_type = 'refund' THEN amount ELSE 0 END),0) refunded
                         FROM payments WHERE order_id = ? AND status = 'received'", [$orderId]);
        $paid = round((float)$sums['received'] - (float)$sums['refunded'], 2);
        // Issued debit notes add to what is owed; credit notes reduce it (only on active invoices).
        $adjust = (float)DB::val("SELECT COALESCE(SUM(CASE WHEN n.note_type = 'debit' THEN n.total ELSE -n.total END), 0)
            FROM invoice_notes n JOIN invoices i ON i.id = n.invoice_id WHERE n.order_id = ? AND n.status = 'issued' AND i.status <> 'cancelled'", [$orderId]);
        $balance = $o['status'] === 'cancelled' ? 0.0 : round((float)$o['grand_total'] + $adjust - $paid, 2);
        DB::update('orders', ['amount_paid' => $paid, 'balance_due' => max(0, $balance)], 'id = ?', [$orderId]);

        $inv = DB::row("SELECT * FROM invoices WHERE order_id = ? AND status <> 'cancelled' LIMIT 1", [$orderId]);
        if ($inv) {
            $total = round((float)$inv['grand_total'] + $adjust, 2);
            $bal = round($total - $paid, 2);
            if ((float)$sums['refunded'] > 0 && $paid <= 0.009) {
                $status = 'refunded';
            } elseif ($bal <= 0.009) {
                $status = 'paid';
            } elseif ($inv['due_date'] && $inv['due_date'] < today()) {
                $status = 'overdue';
            } elseif ($paid > 0.009) {
                $status = 'partially_paid';
            } else {
                $status = 'pending';
            }
            DB::update('invoices', ['amount_paid' => $paid, 'balance_due' => max(0, $bal), 'status' => $status], 'id = ?', [$inv['id']]);
        }

        if ($o['lead_id'] && $o['status'] !== 'cancelled') {
            if ($balance <= 0.009 && $paid > 0) {
                LeadService::advanceTo((int)$o['lead_id'], 'won', 'Order ' . $o['order_number'] . ' fully paid');
            } elseif ($inv && $balance > 0.009) {
                LeadService::advanceTo((int)$o['lead_id'], 'payment_pending', 'Invoice raised, payment pending');
            }
        }
    }
}
