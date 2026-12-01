<?php
partial('doc_header', ['docTitle' => 'Proforma Invoice', 'meta' => [
    'Proforma no.' => $pi['proforma_number'], 'Date' => fdate($pi['proforma_date']), 'Valid until' => $pi['valid_until'] ? fdate($pi['valid_until']) : null,
    'Order no.' => $pi['order_number'],
]]);
?>
<?php if ($pi['status'] === 'cancelled'): ?><p><span class="d-stamp">Cancelled</span> <?= e($pi['cancelled_reason']) ?></p><?php endif; ?>
<?php partial('doc_body', ['d' => $pi, 'items' => $items, 'showImages' => false, 'extraTotals' => []]); ?>
<section class="d-terms">
  <div>
    <?php if ($pi['notes']): ?><h4>Notes</h4><p><?= e($pi['notes']) ?></p><?php endif; ?>
    <?php if ($bank = setting('bank_details', '')): ?><h4>Bank details for payment</h4><p><?= e($bank) ?></p><?php endif; ?>
  </div>
  <div class="d-sign"><p>For <strong><?= e(setting('company_name', '')) ?></strong></p><div class="space"></div><span class="line"><?= e(setting('authorised_signatory', 'Authorised Signatory')) ?></span></div>
</section>
<p class="d-foot">This is a proforma invoice, not a tax invoice. A GST tax invoice will be issued on supply.</p>
