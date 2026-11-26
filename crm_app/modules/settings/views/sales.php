<?php include __DIR__ . '/_nav.php'; $s = fn($k) => setting($k, ''); ?>
<form method="post" action="<?= e(url('settings/save')) ?>" data-ajax>
  <?= csrf_field() ?><input type="hidden" name="section" value="sales">
  <div class="card mb-4">
    <div class="card-header"><h6>Document numbering</h6><span class="sub">Quotations, orders, invoices and receipts restart every financial year (April)</span></div>
    <div class="card-body"><div class="row g-3">
      <?php foreach (['lead_prefix' => ['Lead ID', 'LD-000123'], 'customer_prefix' => ['Customer ID', 'CUS-00012'], 'quote_prefix' => ['Quotation', 'QT/' . fy_label() . '/0001'], 'order_prefix' => ['Sales order', 'SO/' . fy_label() . '/0001'], 'invoice_prefix' => ['Tax invoice', 'INV/' . fy_label() . '/0001'], 'receipt_prefix' => ['Receipt', 'RCPT/' . fy_label() . '/0001'], 'service_prefix' => ['Service request', 'SR-00001']] as $k => [$label, $example]): ?>
        <div class="col-md-3 col-6"><label class="form-label"><?= e($label) ?> prefix</label><input name="<?= e($k) ?>" class="form-control" value="<?= e($s($k)) ?>" maxlength="10"><div class="form-text">e.g. <?= e($example) ?></div></div>
      <?php endforeach; ?>
    </div><p class="small text-body-secondary mt-3 mb-0">GST rules limit invoice numbers to 16 characters and require them to be unique per financial year; keep the invoice prefix short.</p></div>
  </div>
  <div class="card mb-4">
    <div class="card-header"><h6>GST &amp; totals</h6></div>
    <div class="card-body"><div class="row g-3">
      <div class="col-md-4"><label class="form-label">GST on installation / transport charges</label><select name="charges_gst_rate" class="form-select"><?= options(['0' => '0%', '5' => '5%', '12' => '12%', '18' => '18%', '28' => '28%'], (string)(int)(float)$s('charges_gst_rate')) ?></select></div>
      <div class="col-md-4"><label class="form-label">Quotation validity (days)</label><input name="quote_validity_days" class="form-control" value="<?= e($s('quote_validity_days')) ?>" inputmode="numeric"></div>
      <div class="col-md-4"><label class="form-label">Invoice due in (days)</label><input name="invoice_due_days" class="form-control" value="<?= e($s('invoice_due_days')) ?>" inputmode="numeric"></div>
      <div class="col-12"><div class="form-check form-switch"><input class="form-check-input" type="checkbox" name="round_off_totals" value="1" id="roundOff"<?= checked($s('round_off_totals') === '1') ?>><label class="form-check-label" for="roundOff">Round grand totals to the nearest rupee (round-off line shown)</label></div></div>
    </div></div>
  </div>
  <div class="card">
    <div class="card-header"><h6>Default terms</h6><span class="sub">Pre-filled on new quotations and invoices; editable per document</span></div>
    <div class="card-body"><div class="row g-3">
      <div class="col-12"><label class="form-label">Quotation terms &amp; conditions</label><textarea name="quote_terms" class="form-control" rows="5"><?= e($s('quote_terms')) ?></textarea></div>
      <div class="col-md-6"><label class="form-label">Payment terms</label><textarea name="quote_payment_terms" class="form-control" rows="3"><?= e($s('quote_payment_terms')) ?></textarea></div>
      <div class="col-md-6"><label class="form-label">Delivery terms</label><textarea name="quote_delivery_terms" class="form-control" rows="3"><?= e($s('quote_delivery_terms')) ?></textarea></div>
      <div class="col-12"><label class="form-label">Invoice terms</label><textarea name="invoice_terms" class="form-control" rows="2"><?= e($s('invoice_terms')) ?></textarea></div>
    </div></div>
    <div class="card-footer text-end"><button class="btn btn-primary" type="submit">Save</button></div>
  </div>
</form>
</div></div>
