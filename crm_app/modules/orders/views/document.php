<?php
partial('doc_header', ['docTitle' => 'Sales Order', 'meta' => [
    'Order no.' => $o['order_number'], 'Order date' => fdate($o['order_date']), 'Expected delivery' => $o['expected_delivery_date'] ? fdate($o['expected_delivery_date']) : null,
    'Status' => lists('order_status')[$o['status']] ?? $o['status'],
]]);
partial('doc_body', ['d' => $o, 'items' => $items, 'showImages' => false, 'extraTotals' => ['Received' => (float)$o['amount_paid'], 'Balance due' => (float)$o['balance_due']]]);
?>
<section class="d-terms">
  <div>
    <?php if ($o['installation_required']): ?><h4>Installation</h4><p>Installation by our technicians is included in this order.<?= $o['installation_notes'] ? "\n" . e($o['installation_notes']) : '' ?></p><?php endif; ?>
    <?php if ($o['notes']): ?><h4>Notes</h4><p><?= e($o['notes']) ?></p><?php endif; ?>
    <?php if ($bank = setting('bank_details', '')): ?><h4>Bank details</h4><p><?= e($bank) ?></p><?php endif; ?>
  </div>
  <div class="d-sign"><p>For <strong><?= e(setting('company_name', '')) ?></strong></p><div class="space"></div><span class="line"><?= e(setting('authorised_signatory', 'Authorised Signatory')) ?></span></div>
</section>
<p class="d-foot">Order confirmation. This is not a tax invoice.</p>
