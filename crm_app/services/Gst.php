<?php
declare(strict_types=1);

/**
 * Server-side, authoritative GST calculator.
 *
 * Rules implemented
 *  - Prices are exclusive of GST.
 *  - Discounts reduce the taxable value (line discount first, then the overall
 *    discount allocated pro-rata across product lines).
 *  - Intra-state supply (place of supply == company state): CGST + SGST, each
 *    half the rate. Inter-state or export: IGST at the full rate.
 *  - Additional charges (installation, transport, custom) are taxable at the
 *    rate entered on the charge line (default from Settings, normally 18%).
 *  - Optional items are calculated for display but excluded from all totals.
 *  - All arithmetic is done in paise (integers) to avoid floating point drift.
 */
final class Gst
{
    public const RATES = [0, 0.25, 3, 5, 12, 18, 28];

    public static function supplyType(?string $placeOfSupply): string
    {
        $company = str_pad((string)setting('company_state_code', '27'), 2, '0', STR_PAD_LEFT);
        $pos = str_pad((string)$placeOfSupply, 2, '0', STR_PAD_LEFT);
        return ($pos !== '' && $pos === $company) ? 'intra' : 'inter';
    }

    /**
     * @param array<int,array> $items raw lines
     * @return array{items: array<int,array>, totals: array<string,float>, errors: array<int,string>}
     */
    public static function calculate(array $items, string $supplyType, string $odType = 'amount', float $odValue = 0.0, bool $roundOff = true): array
    {
        $errors = [];
        $lines = [];
        foreach (array_values($items) as $i => $it) {
            $type = in_array($it['item_type'] ?? 'product', ['product', 'charge', 'optional'], true) ? $it['item_type'] : 'product';
            $qty = round((float)($it['qty'] ?? 0), 2);
            $price = round((float)($it['unit_price'] ?? 0), 2);
            $rate = round((float)($it['gst_rate'] ?? 0), 2);
            $name = trim((string)($it['name'] ?? ''));
            if ($name === '') {
                $errors[$i] = 'Line ' . ($i + 1) . ': item name is required.';
            }
            if ($qty <= 0) {
                $errors[$i] = 'Line ' . ($i + 1) . ': quantity must be greater than zero.';
            }
            if ($price < 0) {
                $errors[$i] = 'Line ' . ($i + 1) . ': price cannot be negative.';
            }
            if ($rate < 0 || $rate > 28) {
                $errors[$i] = 'Line ' . ($i + 1) . ': GST rate must be between 0 and 28%.';
            }
            $dType = ($it['discount_type'] ?? 'percent') === 'amount' ? 'amount' : 'percent';
            $dVal = max(0.0, round((float)($it['discount_value'] ?? 0), 2));
            if ($type === 'charge') {
                $dVal = 0.0;
            }
            if ($dType === 'percent' && $dVal > 100) {
                $errors[$i] = 'Line ' . ($i + 1) . ': discount cannot exceed 100%.';
                $dVal = 100.0;
            }
            $gross = (int)round($qty * $price * 100);
            $disc = $dType === 'percent' ? (int)round($gross * $dVal / 100) : min((int)round($dVal * 100), $gross);
            $lines[$i] = array_merge($it, [
                'item_type' => $type, 'qty' => $qty, 'unit_price' => $price, 'gst_rate' => $rate,
                'discount_type' => $dType, 'discount_value' => $dVal, 'name' => $name,
                '_gross' => $gross, '_disc' => $disc, '_net' => $gross - $disc, '_alloc' => 0,
            ]);
        }

        // Overall discount, allocated pro-rata to product lines only.
        $base = 0;
        foreach ($lines as $l) {
            if ($l['item_type'] === 'product') {
                $base += $l['_net'];
            }
        }
        $odValue = max(0.0, round($odValue, 2));
        $od = 0;
        if ($base > 0 && $odValue > 0) {
            $od = $odType === 'percent' ? (int)round($base * min($odValue, 100) / 100) : min((int)round($odValue * 100), $base);
            $remaining = $od;
            $productIdx = array_keys(array_filter($lines, fn($l) => $l['item_type'] === 'product' && $l['_net'] > 0));
            foreach ($productIdx as $n => $idx) {
                $share = ($n === count($productIdx) - 1) ? $remaining : (int)round($od * $lines[$idx]['_net'] / $base);
                $share = min($share, $lines[$idx]['_net'], $remaining);
                $lines[$idx]['_alloc'] = $share;
                $remaining -= $share;
            }
        }

        $t = ['subtotal' => 0, 'discount_total' => 0, 'charges_total' => 0, 'taxable_amount' => 0, 'cgst_amount' => 0, 'sgst_amount' => 0, 'igst_amount' => 0];
        $out = [];
        foreach ($lines as $l) {
            $taxable = $l['_net'] - $l['_alloc'];
            $cgst = $sgst = $igst = 0;
            if ($supplyType === 'intra') {
                $cgst = (int)round($taxable * $l['gst_rate'] / 200);
                $sgst = $cgst;
            } else {
                $igst = (int)round($taxable * $l['gst_rate'] / 100);
            }
            $row = $l;
            unset($row['_gross'], $row['_disc'], $row['_net'], $row['_alloc']);
            $row['gross_amount'] = $l['_gross'] / 100;
            $row['discount_amount'] = ($l['_disc'] + $l['_alloc']) / 100;
            $row['taxable_amount'] = $taxable / 100;
            $row['cgst_amount'] = $cgst / 100;
            $row['sgst_amount'] = $sgst / 100;
            $row['igst_amount'] = $igst / 100;
            $row['line_total'] = ($taxable + $cgst + $sgst + $igst) / 100;
            $out[] = $row;

            if ($l['item_type'] === 'optional') {
                continue;
            }
            if ($l['item_type'] === 'product') {
                $t['subtotal'] += $l['_gross'];
                $t['discount_total'] += $l['_disc'] + $l['_alloc'];
            } else {
                $t['charges_total'] += $taxable;
            }
            $t['taxable_amount'] += $taxable;
            $t['cgst_amount'] += $cgst;
            $t['sgst_amount'] += $sgst;
            $t['igst_amount'] += $igst;
        }
        $tax = $t['cgst_amount'] + $t['sgst_amount'] + $t['igst_amount'];
        $before = $t['taxable_amount'] + $tax;
        $grand = $roundOff ? (int)(round($before / 100) * 100) : $before;
        $totals = [];
        foreach ($t as $k => $v) {
            $totals[$k] = $v / 100;
        }
        $totals['tax_total'] = $tax / 100;
        $totals['round_off'] = ($grand - $before) / 100;
        $totals['grand_total'] = $grand / 100;

        return ['items' => $out, 'totals' => $totals, 'errors' => array_values($errors)];
    }

    /** Per-rate summary for documents (HSN-wise style). */
    public static function rateSummary(array $items): array
    {
        $sum = [];
        foreach ($items as $it) {
            if (($it['item_type'] ?? '') === 'optional') {
                continue;
            }
            $k = number_format((float)$it['gst_rate'], 2);
            $sum[$k] ??= ['rate' => (float)$it['gst_rate'], 'taxable' => 0.0, 'cgst' => 0.0, 'sgst' => 0.0, 'igst' => 0.0];
            $sum[$k]['taxable'] += (float)$it['taxable_amount'];
            $sum[$k]['cgst'] += (float)$it['cgst_amount'];
            $sum[$k]['sgst'] += (float)$it['sgst_amount'];
            $sum[$k]['igst'] += (float)$it['igst_amount'];
        }
        ksort($sum);
        return array_values($sum);
    }

    public static function amountInWords(float $amount): string
    {
        $rupees = (int)floor($amount + 0.0000001);
        $paise = (int)round(($amount - $rupees) * 100);
        $w = self::words($rupees) . ' Rupees';
        if ($paise > 0) {
            $w .= ' and ' . self::words($paise) . ' Paise';
        }
        return trim($w) . ' Only';
    }

    private static function words(int $n): string
    {
        $ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
        $tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
        if ($n === 0) {
            return 'Zero';
        }
        $two = static function (int $x) use ($ones, $tens): string {
            return $x < 20 ? $ones[$x] : trim($tens[intdiv($x, 10)] . ' ' . $ones[$x % 10]);
        };
        $out = [];
        foreach ([[10000000, 'Crore'], [100000, 'Lakh'], [1000, 'Thousand'], [100, 'Hundred']] as [$div, $label]) {
            if ($n >= $div) {
                $q = intdiv($n, $div);
                $out[] = ($q >= 100 ? self::words($q) : $two($q)) . ' ' . $label;
                $n %= $div;
            }
        }
        if ($n > 0) {
            $out[] = $two($n);
        }
        return implode(' ', $out);
    }
}
