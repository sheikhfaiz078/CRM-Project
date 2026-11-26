<?php
partial('doc_header', ['docTitle' => 'Tax Invoice', 'meta' => [
    'Invoice no.' => $inv['invoice_number'], 'Invoice date' => fdate($inv['invoice_date']), 'Due date' => fdate($inv['due_date']),
    'Order no.' => $inv['order_number'], 'Reverse charge' => 'No',
]]);
?>
<?php if ($inv['status'] === 'cancelled'): ?><p><span class="d-stamp">Cancelled</span> <?= e($inv['cancelled_reason']) ?></p><?php elseif ($inv['status'] === 'paid'): ?><p><span class="d-stamp">Paid</span></p><?php endif; ?>
<?php partial('doc_body', ['d' => $inv, 'items' => $items, 'showImages' => false, 'extraTotals' => ['Amount received' => (float)$inv['amount_paid'], 'Balance due' => (float)$inv['balance_due']]]); ?>
<section class="d-terms">
  <div>
    <?php if ($inv['notes']): ?><h4>Notes</h4><p><?= e($inv['notes']) ?></p><?php endif; ?>
    <?php if ($bank = setting('bank_details', '')): ?><h4>Bank details for payment</h4><p><?= e($bank) ?></p><?php endif; ?>
    <?php if ($inv['terms']): ?><h4>Terms</h4><p><?= e($inv['terms']) ?></p><?php endif; ?>
  </div>
  <div class="d-sign"><p>For <strong><?= e(setting('company_name', '')) ?></strong></p><div class="space"></div><span class="line"><?= e(setting('authorised_signatory', 'Authorised Signatory')) ?></span></div>
</section>
<p class="d-foot">This is a computer-generated tax invoice. Subject to the terms above.</p>
