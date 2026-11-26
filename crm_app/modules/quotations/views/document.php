<?php
partial('doc_header', ['docTitle' => 'Quotation', 'meta' => [
    'Quotation no.' => $q['quote_number'], 'Date' => fdate($q['quote_date']), 'Valid until' => fdate($q['valid_until']),
    'Prepared by' => $owner['name'] ?? null, 'Contact' => $owner['phone'] ?? null,
]]);
?>
<?php if ($q['subject']): ?><p class="d-subject"><strong>Subject:</strong> <?= e($q['subject']) ?></p><?php endif; ?>
<?php partial('doc_body', ['d' => $q, 'items' => $items, 'showImages' => true]); ?>
<section class="d-terms">
  <div>
    <?php if ($q['payment_terms']): ?><h4>Payment terms</h4><p><?= e($q['payment_terms']) ?></p><?php endif; ?>
    <?php if ($q['delivery_terms']): ?><h4>Delivery &amp; installation</h4><p><?= e($q['delivery_terms']) ?></p><?php endif; ?>
    <?php if ($q['terms']): ?><h4>Terms &amp; conditions</h4><p><?= e($q['terms']) ?></p><?php endif; ?>
    <?php if ($q['customer_notes']): ?><h4>Note</h4><p><?= e($q['customer_notes']) ?></p><?php endif; ?>
    <?php if ($bank = setting('bank_details', '')): ?><h4>Bank details</h4><p><?= e($bank) ?></p><?php endif; ?>
  </div>
  <div class="d-sign">
    <p>For <strong><?= e(setting('company_name', '')) ?></strong></p>
    <div class="space"></div>
    <span class="line"><?= e(setting('authorised_signatory', 'Authorised Signatory')) ?></span>
  </div>
</section>
<p class="d-foot">This is a quotation, not a tax invoice or a demand for payment. Prices are valid until <?= e(fdate($q['valid_until'])) ?>.</p>
