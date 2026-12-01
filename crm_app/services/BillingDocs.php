<?php
declare(strict_types=1);

/**
 * Proforma invoices and GST credit / debit notes (Avon Fitness edition).
 *
 * A proforma invoice is a frozen copy of an order's lines and totals, sent before the tax invoice
 * (typically to collect an advance); it is not a tax invoice and does not change any balance.
 * A credit note reduces, and a debit note increases, what is owed on an issued tax invoice. Tax is
 * worked out at the chosen GST rate with the invoice's supply type (CGST+SGST or IGST). Credit
 * notes can never exceed the invoice total less earlier credit notes. Notes are cancelled, never
 * deleted, so the numbering and the audit trail stay complete.
 */
final class BillingDocs
{
    private const SNAPSHOT = ['bill_name', 'bill_company', 'bill_address', 'bill_state_code', 'bill_gstin', 'bill_phone', 'bill_email', 'ship_address', 'place_of_supply', 'supply_type',
        'subtotal', 'discount_total', 'charges_total', 'taxable_amount', 'cgst_amount', 'sgst_amount', 'igst_amount', 'tax_total', 'round_off', 'grand_total'];
    private const ITEM_COLS = ['item_type', 'product_id', 'name', 'description', 'sku', 'hsn_code', 'unit', 'qty', 'unit_price', 'discount_type', 'discount_value',
        'gross_amount', 'discount_amount', 'taxable_amount', 'gst_rate', 'cgst_amount', 'sgst_amount', 'igst_amount', 'line_total', 'sort_order'];

    public static function createProforma(int $orderId, string $date, ?string $validUntil, ?string $notes): int
    {
        return DB::tx(function () use ($orderId, $date, $validUntil, $notes) {
            $o = DB::row('SELECT * FROM orders WHERE id = ? FOR UPDATE', [$orderId]);
            if (!$o || $o['status'] === 'cancelled') {
                throw new DomainException('A proforma invoice cannot be made for a cancelled order.');
            }
            $items = array_map(fn($it) => array_intersect_key($it, array_flip(self::ITEM_COLS)),
                DB::all('SELECT * FROM order_items WHERE order_id = ? ORDER BY sort_order, id', [$orderId]));
            $row = array_intersect_key($o, array_flip(self::SNAPSHOT)) + [
                'proforma_number' => Numbering::next('proforma', $date),
                'order_id' => $orderId,
                'customer_id' => $o['customer_id'],
                'proforma_date' => $date,
                'valid_until' => $validUntil,
                'items_json' => json_encode($items, JSON_UNESCAPED_UNICODE),
                'notes' => $notes,
                'created_by' => Auth::id(),
            ];
            $id = DB::insert('proforma_invoices', $row);
            audit('create', 'proforma', $id, null, ['proforma_number' => $row['proforma_number'], 'grand_total' => $o['grand_total'], 'order' => $o['order_number']]);
            log_activity($o['lead_id'] ? (int)$o['lead_id'] : null, (int)$o['customer_id'], 'invoice', 'Proforma invoice ' . $row['proforma_number'] . ' issued for ' . inr($o['grand_total']) . '.');
            return $id;
        });
    }

    public static function cancelProforma(int $id, string $reason): void
    {
        $pi = DB::row('SELECT * FROM proforma_invoices WHERE id = ?', [$id]) ?? throw new DomainException('Proforma invoice not found.');
        if ($pi['status'] === 'cancelled') {
            throw new DomainException('This proforma invoice is already cancelled.');
        }
        DB::update('proforma_invoices', ['status' => 'cancelled', 'cancelled_reason' => $reason], 'id = ?', [$id]);
        audit('cancel', 'proforma', $id, ['status' => 'issued'], ['status' => 'cancelled', 'reason' => $reason]);
    }

    /** @return array{0: float, 1: float, 2: float, 3: float} cgst, sgst, igst, total for a taxable value */
    public static function tax(float $taxable, float $rate, string $supplyType): array
    {
        $paise = (int)round($taxable * 100);
        $cgst = $sgst = $igst = 0;
        if ($supplyType === 'intra') {
            $cgst = (int)round($paise * $rate / 200);
            $sgst = $cgst;
        } else {
            $igst = (int)round($paise * $rate / 100);
        }
        return [$cgst / 100, $sgst / 100, $igst / 100, ($paise + $cgst + $sgst + $igst) / 100];
    }

    public static function createNote(int $invoiceId, string $type, string $date, string $reason, float $taxable, float $rate): int
    {
        if (!in_array($type, ['credit', 'debit'], true)) {
            throw new DomainException('Unknown note type.');
        }
        if (!in_array($rate, array_map('floatval', Gst::RATES), true)) {
            throw new DomainException('Choose a valid GST rate.');
        }
        if ($taxable <= 0) {
            throw new DomainException('Enter the taxable amount (before GST).');
        }
        return DB::tx(function () use ($invoiceId, $type, $date, $reason, $taxable, $rate) {
            $inv = DB::row('SELECT * FROM invoices WHERE id = ? FOR UPDATE', [$invoiceId]);
            if (!$inv || $inv['status'] === 'cancelled') {
                throw new DomainException('Notes can only be issued against an active tax invoice.');
            }
            if ($date < $inv['invoice_date']) {
                throw new DomainException('The note date cannot be before the invoice date.');
            }
            [$cgst, $sgst, $igst, $total] = self::tax($taxable, $rate, $inv['supply_type']);
            if ($type === 'credit') {
                $credited = (float)DB::val("SELECT COALESCE(SUM(total), 0) FROM invoice_notes WHERE invoice_id = ? AND note_type = 'credit' AND status = 'issued'", [$invoiceId]);
                if ($total > round((float)$inv['grand_total'] - $credited, 2) + 0.009) {
                    throw new DomainException('The credit note (' . inr($total) . ') is more than what is left on the invoice after earlier credit notes (' . inr((float)$inv['grand_total'] - $credited) . ').');
                }
            }
            $row = [
                'note_number' => Numbering::next($type === 'credit' ? 'credit_note' : 'debit_note', $date),
                'note_type' => $type, 'invoice_id' => $invoiceId, 'order_id' => $inv['order_id'], 'customer_id' => $inv['customer_id'],
                'note_date' => $date, 'reason' => $reason, 'gst_rate' => $rate, 'taxable_amount' => round($taxable, 2),
                'cgst_amount' => $cgst, 'sgst_amount' => $sgst, 'igst_amount' => $igst, 'total' => $total, 'created_by' => Auth::id(),
            ];
            $id = DB::insert('invoice_notes', $row);
            OrderService::recalc((int)$inv['order_id']);
            audit('create', $type . '_note', $id, null, ['note_number' => $row['note_number'], 'invoice' => $inv['invoice_number'], 'total' => $total, 'reason' => $reason]);
            log_activity(null, (int)$inv['customer_id'], 'invoice', ($type === 'credit' ? 'Credit note ' : 'Debit note ') . $row['note_number'] . ' for ' . inr($total) . ' against ' . $inv['invoice_number'] . ': ' . $reason . '.');
            return $id;
        });
    }

    public static function cancelNote(int $id, string $reason): void
    {
        DB::tx(function () use ($id, $reason) {
            $n = DB::row('SELECT * FROM invoice_notes WHERE id = ? FOR UPDATE', [$id]) ?? throw new DomainException('Note not found.');
            if ($n['status'] === 'cancelled') {
                throw new DomainException('This note is already cancelled.');
            }
            DB::update('invoice_notes', ['status' => 'cancelled', 'cancelled_reason' => $reason], 'id = ?', [$id]);
            OrderService::recalc((int)$n['order_id']);
            audit('cancel', $n['note_type'] . '_note', $id, ['status' => 'issued'], ['status' => 'cancelled', 'reason' => $reason]);
        });
    }
}
