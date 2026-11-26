<?php
$isRefund = $p['payment_type'] === 'refund';
partial('doc_header', ['docTitle' => $isRefund ? 'Refund Voucher' : 'Payment Receipt', 'meta' => [
    'Receipt no.' => $p['receipt_number'], 'Date' => fdate($p['payment_date']), 'Order no.' => $p['order_number'], 'Invoice no.' => $p['invoice_number'],
]]);
?>
<?php if ($p['status'] === 'void'): ?><p><span class="d-stamp">Void</span> <?= e($p['void_reason']) ?></p><?php endif; ?>
<section class="d-parties">
  <div class="d-box"><h4><?= $isRefund ? 'Paid to' : 'Received from' ?></h4><strong><?= e($p['bill_name']) ?></strong><br><?= $p['bill_company'] ? e($p['bill_company']) . '<br>' : '' ?><?= nl2br_e($p['bill_address']) ?><?= $p['bill_gstin'] ? '<br>GSTIN ' . e($p['bill_gstin']) : '' ?></div>
  <div class="d-box"><h4>Payment</h4><strong>Method:</strong> <?= e(lists('payment_method')[$p['method']] ?? '') ?><br><strong>Reference:</strong> <?= e($p['reference_no'] ?? '—') ?><br><?= $p['bank_name'] ? '<strong>Bank:</strong> ' . e($p['bank_name']) . '<br>' : '' ?><strong>Type:</strong> <?= e(lists('payment_type')[$p['payment_type']] ?? '') ?></div>
  <div class="d-box"><h4>Order account</h4><strong>Order total:</strong> <?= e(inr($p['grand_total'])) ?><br><strong>Total received:</strong> <?= e(inr($p['order_paid'])) ?><br><strong>Balance:</strong> <?= e(inr($p['balance_due'])) ?></div>
</section>
<table class="d-totals" style="max-width:360px;margin-left:auto">
  <tr class="grand"><td><?= $isRefund ? 'Amount refunded' : 'Amount received' ?></td><td><?= e(inr($p['amount'])) ?></td></tr>
</table>
<p class="d-words"><strong>In words:</strong> <?= e(Gst::amountInWords((float)$p['amount'])) ?></p>
<?php if ($p['notes']): ?><p><strong>Notes:</strong> <?= e($p['notes']) ?></p><?php endif; ?>
<section class="d-terms"><div><p>Recorded by <?= e($p['recorder'] ?? '—') ?>.</p></div><div class="d-sign"><p>For <strong><?= e(setting('company_name', '')) ?></strong></p><div class="space"></div><span class="line"><?= e(setting('authorised_signatory', 'Authorised Signatory')) ?></span></div></section>
<p class="d-foot"><?= $isRefund ? 'Refund voucher.' : 'Receipt subject to realisation of cheque / bank credit.' ?></p>
