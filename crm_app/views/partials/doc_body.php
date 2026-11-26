<?php
/**
 * Shared document body: parties, items, GST summary, totals.
 * @var array $d header row (quotation / order / invoice) @var array $items @var bool $showImages @var array $extraTotals
 */
$intra = $d['supply_type'] === 'intra';
$billable = array_values(array_filter($items, fn($i) => ($i['item_type'] ?? 'product') !== 'optional'));
$optional = array_values(array_filter($items, fn($i) => ($i['item_type'] ?? '') === 'optional'));
$summary = Gst::rateSummary($items);
$pct = fn($r) => rtrim(rtrim(number_format((float)$r, 2), '0'), '.') . '%';
$showImages = $showImages ?? false;
$specLine = function (?string $specs): string {
    if (!$specs) {
        return '';
    }
    $lines = array_slice(array_filter(array_map('trim', preg_split('/\r?\n/', $specs))), 0, 4);
    return implode(' · ', $lines);
};
?>
<section class="d-parties">
  <div class="d-box">
    <h4>Bill to</h4>
    <strong><?= e($d['bill_name']) ?></strong><br>
    <?= $d['bill_company'] ? e($d['bill_company']) . '<br>' : '' ?>
    <?= nl2br_e($d['bill_address']) ?>
    <?php if ($d['bill_gstin']): ?><br><strong>GSTIN:</strong> <?= e($d['bill_gstin']) ?><?php endif; ?>
    <?php if ($d['bill_phone'] || $d['bill_email']): ?><br><?= e(trim(($d['bill_phone'] ?? '') . '  ' . ($d['bill_email'] ?? ''))) ?><?php endif; ?>
  </div>
  <div class="d-box">
    <h4>Ship to / site</h4>
    <?= $d['ship_address'] ? nl2br_e($d['ship_address']) : '<span>Same as billing address</span>' ?>
  </div>
  <div class="d-box">
    <h4>Supply</h4>
    <strong>Place of supply:</strong> <?= e(state_name($d['place_of_supply'])) ?> (<?= e($d['place_of_supply']) ?>)<br>
    <strong>Tax:</strong> <?= $intra ? 'CGST + SGST (intra-state)' : 'IGST (inter-state)' ?><br>
    <strong>Prices:</strong> exclusive of GST
  </div>
</section>

<table class="d-items">
  <thead><tr><th>#</th><th>Item &amp; description</th><th>HSN/SAC</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Discount</th><th class="r">Taxable</th><th class="r">GST</th><th class="r">Amount</th></tr></thead>
  <tbody>
  <?php $n = 0; foreach ($billable as $it): $n++; ?>
    <tr>
      <td><?= $n ?></td>
      <td>
        <div class="it-flex">
          <?php if ($showImages && !empty($it['image'])): ?><img class="it-thumb" src="<?= e(public_upload_url($it['image'])) ?>" alt=""><?php endif; ?>
          <div>
            <div class="it-name"><?= e($it['name']) ?></div>
            <?php if ($it['description']): ?><div class="it-desc"><?= e($it['description']) ?></div><?php endif; ?>
            <?php if (!empty($it['specifications'])): ?><div class="d-specs"><?= e($specLine($it['specifications'])) ?></div><?php endif; ?>
            <div class="it-meta"><?= e(trim(($it['sku'] ? 'SKU ' . $it['sku'] : '') . (!empty($it['warranty_months']) ? ' · Warranty ' . (int)$it['warranty_months'] . ' months' : ''), ' ·')) ?></div>
          </div>
        </div>
      </td>
      <td><?= e($it['hsn_code'] ?? '') ?></td>
      <td class="r"><?= e(qty_fmt($it['qty'])) ?> <?= e($it['unit']) ?></td>
      <td class="r"><?= e(inr($it['unit_price'], false)) ?></td>
      <td class="r"><?= (float)$it['discount_amount'] ? e(inr($it['discount_amount'], false)) : '–' ?></td>
      <td class="r"><?= e(inr($it['taxable_amount'], false)) ?></td>
      <td class="r"><?= e($pct($it['gst_rate'])) ?><br><small><?= e(inr($it['cgst_amount'] + $it['sgst_amount'] + $it['igst_amount'], false)) ?></small></td>
      <td class="r"><strong><?= e(inr($it['line_total'], false)) ?></strong></td>
    </tr>
  <?php endforeach; ?>
  <?php if ($optional): ?>
    <tr class="section"><td colspan="9">Optional items – not included in the total</td></tr>
    <?php foreach ($optional as $it): ?>
    <tr>
      <td>–</td>
      <td><div class="it-name"><?= e($it['name']) ?></div><?php if ($it['description']): ?><div class="it-desc"><?= e($it['description']) ?></div><?php endif; ?></td>
      <td><?= e($it['hsn_code'] ?? '') ?></td>
      <td class="r"><?= e(qty_fmt($it['qty'])) ?> <?= e($it['unit']) ?></td>
      <td class="r"><?= e(inr($it['unit_price'], false)) ?></td>
      <td class="r"><?= (float)$it['discount_amount'] ? e(inr($it['discount_amount'], false)) : '–' ?></td>
      <td class="r"><?= e(inr($it['taxable_amount'], false)) ?></td>
      <td class="r"><?= e($pct($it['gst_rate'])) ?></td>
      <td class="r"><?= e(inr($it['line_total'], false)) ?></td>
    </tr>
    <?php endforeach; ?>
  <?php endif; ?>
  </tbody>
</table>

<section class="d-bottom">
  <div>
    <table class="d-tax">
      <thead><tr><th>GST rate</th><th>Taxable value</th><?php if ($intra): ?><th>CGST</th><th>SGST</th><?php else: ?><th>IGST</th><?php endif; ?><th>Total tax</th></tr></thead>
      <tbody>
      <?php foreach ($summary as $s): ?>
        <tr><td><?= e($pct($s['rate'])) ?></td><td><?= e(inr($s['taxable'], false)) ?></td><?php if ($intra): ?><td><?= e(inr($s['cgst'], false)) ?></td><td><?= e(inr($s['sgst'], false)) ?></td><?php else: ?><td><?= e(inr($s['igst'], false)) ?></td><?php endif; ?><td><?= e(inr($s['cgst'] + $s['sgst'] + $s['igst'], false)) ?></td></tr>
      <?php endforeach; ?>
      </tbody>
    </table>
    <p class="d-words"><strong>Amount in words:</strong> <?= e(Gst::amountInWords((float)$d['grand_total'])) ?></p>
  </div>
  <table class="d-totals">
    <tr><td>Subtotal</td><td><?= e(inr($d['subtotal'])) ?></td></tr>
    <?php if ((float)$d['discount_total']): ?><tr><td>Discount</td><td>− <?= e(inr($d['discount_total'])) ?></td></tr><?php endif; ?>
    <?php if ((float)$d['charges_total']): ?><tr><td>Additional charges</td><td><?= e(inr($d['charges_total'])) ?></td></tr><?php endif; ?>
    <tr><td>Taxable amount</td><td><?= e(inr($d['taxable_amount'])) ?></td></tr>
    <?php if ($intra): ?><tr><td>CGST</td><td><?= e(inr($d['cgst_amount'])) ?></td></tr><tr><td>SGST</td><td><?= e(inr($d['sgst_amount'])) ?></td></tr>
    <?php else: ?><tr><td>IGST</td><td><?= e(inr($d['igst_amount'])) ?></td></tr><?php endif; ?>
    <?php if ((float)$d['round_off']): ?><tr><td>Round off</td><td><?= e(inr($d['round_off'])) ?></td></tr><?php endif; ?>
    <tr class="grand"><td>Grand total</td><td><?= e(inr($d['grand_total'])) ?></td></tr>
    <?php foreach (($extraTotals ?? []) as $label => $val): ?><tr class="paid"><td><?= e($label) ?></td><td><?= e(inr($val)) ?></td></tr><?php endforeach; ?>
  </table>
</section>
