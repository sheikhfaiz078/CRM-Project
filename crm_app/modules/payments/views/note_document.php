<?php
$credit = $n['note_type'] === 'credit';
partial('doc_header', ['docTitle' => $credit ? 'Credit Note' : 'Debit Note', 'meta' => [
    'Note no.' => $n['note_number'], 'Note date' => fdate($n['note_date']),
    'Against invoice' => $n['invoice_number'], 'Invoice date' => fdate($n['invoice_date']),
]]);
?>
<?php if ($n['status'] === 'cancelled'): ?><p><span class="d-stamp">Cancelled</span> <?= e($n['cancelled_reason']) ?></p><?php endif; ?>
<section class="d-parties">
  <div class="d-box"><h4>Bill to</h4><p><strong><?= e($n['bill_name']) ?></strong><?= $n['bill_company'] ? '<br>' . e($n['bill_company']) : '' ?></p><?php if ($n['bill_address']): ?><p><?= nl2br(e($n['bill_address'])) ?></p><?php endif; ?>
    <?php if ($n['bill_gstin']): ?><p><strong>GSTIN:</strong> <?= e($n['bill_gstin']) ?></p><?php endif; ?></div>
  <div class="d-box"><h4>Place of supply</h4><p><?= e(state_name($n['place_of_supply'])) ?> (<?= e($n['place_of_supply']) ?>)</p></div>
</section>
<table class="d-items">
  <thead><tr><th>Reason</th><th class="r">Taxable value</th><th class="r">GST rate</th><?php if ($n['supply_type'] === 'intra'): ?><th class="r">CGST</th><th class="r">SGST</th><?php else: ?><th class="r">IGST</th><?php endif; ?><th class="r">Total</th></tr></thead>
  <tbody><tr>
    <td><?= e($n['reason']) ?></td>
    <td class="r"><?= e(inr($n['taxable_amount'])) ?></td>
    <td class="r"><?= e(qty_fmt($n['gst_rate'])) ?>%</td>
    <?php if ($n['supply_type'] === 'intra'): ?><td class="r"><?= e(inr($n['cgst_amount'])) ?></td><td class="r"><?= e(inr($n['sgst_amount'])) ?></td><?php else: ?><td class="r"><?= e(inr($n['igst_amount'])) ?></td><?php endif; ?>
    <td class="r"><strong><?= e(inr($n['total'])) ?></strong></td>
  </tr></tbody>
</table>
<section class="d-terms">
  <div><p><?= $credit ? 'This credit note reduces the amount payable on invoice ' : 'This debit note increases the amount payable on invoice ' ?><?= e($n['invoice_number']) ?> by <?= e(inr($n['total'])) ?>.</p></div>
  <div class="d-sign"><p>For <strong><?= e(setting('company_name', '')) ?></strong></p><div class="space"></div><span class="line"><?= e(setting('authorised_signatory', 'Authorised Signatory')) ?></span></div>
</section>
<p class="d-foot">This is a computer-generated <?= $credit ? 'credit' : 'debit' ?> note issued under the GST law.</p>
