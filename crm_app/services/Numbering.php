<?php
declare(strict_types=1);

/** Atomic, gap-tolerant document numbering (per financial year where required). */
final class Numbering
{
    private const MAP = [
        // type        => [setting key, default prefix, pad, per-financial-year, table, column]
        'lead'      => ['lead_prefix', 'LD-', 6, false, 'leads', 'lead_code'],
        'customer'  => ['customer_prefix', 'CUS-', 5, false, 'customers', 'customer_code'],
        'quotation' => ['quote_prefix', 'QT/', 4, true, 'quotations', 'quote_number'],
        'order'     => ['order_prefix', 'SO/', 4, true, 'orders', 'order_number'],
        'invoice'   => ['invoice_prefix', 'INV/', 4, true, 'invoices', 'invoice_number'],
        'proforma'  => ['proforma_prefix', 'PI/', 4, true, 'proforma_invoices', 'proforma_number'],
        'credit_note' => ['credit_note_prefix', 'CN/', 4, true, 'invoice_notes', 'note_number'],
        'debit_note'  => ['debit_note_prefix', 'DN/', 4, true, 'invoice_notes', 'note_number'],
        'receipt'   => ['receipt_prefix', 'RCPT/', 4, true, 'payments', 'receipt_number'],
        'service'   => ['service_prefix', 'SR-', 5, false, 'service_requests', 'request_number'],
        'employee'  => ['employee_prefix', 'EMP-', 3, false, 'users', 'employee_code'],
    ];

    public static function next(string $type, ?string $date = null): string
    {
        [$key, $default, $pad, $perFy, $table, $col] = self::MAP[$type];
        $prefix = (string)setting($key, $default);
        $fy = $perFy ? fy_label($date) : '';
        $seqKey = $type . ($perFy ? ':' . $fy : '');
        for ($i = 0; $i < 50; $i++) {
            $st = DB::run('INSERT INTO number_sequences (seq_key, next_value) VALUES (?, 1) ON DUPLICATE KEY UPDATE next_value = LAST_INSERT_ID(next_value + 1)', [$seqKey]);
            $n = $st->rowCount() === 1 ? 1 : (int)DB::pdo()->lastInsertId();
            $code = $prefix . ($perFy ? $fy . '/' : '') . str_pad((string)$n, $pad, '0', STR_PAD_LEFT);
            if (!DB::val('SELECT 1 FROM `' . $table . '` WHERE `' . $col . '` = ? LIMIT 1', [$code])) {
                return $code;
            }
        }
        throw new RuntimeException('Could not allocate a unique ' . $type . ' number. Check the numbering prefix in Settings.');
    }
}
