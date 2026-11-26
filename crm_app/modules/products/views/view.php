<?php
$id = (int)$p['id'];
$specs = [];
foreach (preg_split('/\r?\n/', (string)$p['specifications']) as $line) {
    if (trim($line) === '') {
        continue;
    }
    $parts = explode(':', $line, 2);
    $specs[] = count($parts) === 2 ? [trim($parts[0]), trim($parts[1])] : ['', trim($line)];
}
$avail = (int)$totals['available'];
$low = (int)$p['min_stock'] > 0 && $avail <= (int)$p['min_stock'];
?>
<div class="page-head">
  <div>
    <div class="crumbs"><a href="<?= e(url('products')) ?>">Products</a><i class="fa-solid fa-chevron-right"></i><?= e($p['category'] ?? 'Uncategorised') ?><?= $p['subcategory'] ? '<i class="fa-solid fa-chevron-right"></i>' . e($p['subcategory']) : '' ?></div>
    <h1 class="page-title"><?= e($p['name']) ?></h1>
    <p class="page-sub"><?= e($p['sku']) ?><?= $p['brand'] ? ' · ' . e($p['brand']) : '' ?> · <?= badge('product_status', $p['status']) ?></p>
  </div>
  <div class="page-actions">
    <?php if (Auth::can('inventory.adjust')): ?><button class="btn btn-light" data-modal="<?= e(url('inventory/adjust-form', ['product_id' => $id])) ?>"><i class="fa-solid fa-boxes-stacked"></i> Adjust stock</button><?php endif; ?>
    <?php if (Auth::can('products.manage')): ?>
      <a href="<?= e(url('products/edit', ['id' => $id])) ?>" class="btn btn-primary"><i class="fa-solid fa-pen"></i> Edit</a>
      <button class="btn btn-outline-danger" data-post="<?= e(url('products/delete')) ?>" data-params='<?= e(json_encode(['id' => $id])) ?>' data-confirm="Delete this product? Products already used in quotations, orders or stock history are marked Discontinued instead." data-danger><i class="fa-solid fa-trash"></i></button>
    <?php endif; ?>
  </div>
</div>
<div class="row g-4">
  <div class="col-lg-5">
    <div class="card mb-4"><div class="card-body">
      <?php if ($images): ?>
        <img src="<?= e(public_upload_url($images[0]['file_path'])) ?>" alt="<?= e($p['name']) ?>" class="product-thumb-lg mb-3" id="mainImg">
        <?php if (count($images) > 1): ?><div class="gallery"><?php foreach ($images as $img): ?><button type="button" class="gallery-item p-0" onclick="document.getElementById('mainImg').src=this.querySelector('img').src"><img src="<?= e(public_upload_url($img['file_path'])) ?>" alt=""></button><?php endforeach; ?></div><?php endif; ?>
      <?php else: ?>
        <div class="product-thumb-lg d-grid" style="place-items:center"><div class="text-center text-body-secondary"><i class="fa-solid fa-dumbbell fa-2x mb-2"></i><div class="small">No images yet</div></div></div>
      <?php endif; ?>
    </div></div>
    <div class="card">
      <div class="card-header"><h6>Pricing</h6></div>
      <div class="card-body">
        <dl class="dl-grid">
          <div><dt>Selling price</dt><dd class="fs-5 fw-bold"><?= e(inr($p['selling_price'])) ?></dd></div>
          <div><dt>MRP</dt><dd><?= e(inr($p['mrp'])) ?></dd></div>
          <?php if (Auth::can('products.view_cost')): ?><div><dt>Dealer price</dt><dd><?= e(inr($p['dealer_price'])) ?></dd></div><div><dt>Wholesale price</dt><dd><?= e(inr($p['wholesale_price'])) ?></dd></div><?php endif; ?>
          <div><dt>GST</dt><dd><?= e(rtrim(rtrim(number_format((float)$p['gst_rate'], 2), '0'), '.')) ?>%</dd></div>
          <div><dt>Price incl. GST</dt><dd><?= e(inr(round((float)$p['selling_price'] * (1 + (float)$p['gst_rate'] / 100), 2))) ?></dd></div>
          <div><dt>HSN</dt><dd><?= e($p['hsn_code'] ?? '—') ?></dd></div>
          <div><dt>Unit</dt><dd><?= e($p['unit']) ?></dd></div>
        </dl>
      </div>
    </div>
  </div>
  <div class="col-lg-7">
    <section class="kpi-grid mb-4">
      <div class="kpi <?= $low ? 'tone-danger' : 'tone-success' ?>"><div class="kpi-label"><i class="fa-solid fa-boxes-stacked"></i>Available</div><div class="kpi-value"><?= num($avail) ?></div><div class="kpi-hint"><?= $low ? 'At or below minimum (' . (int)$p['min_stock'] . ')' : 'Minimum ' . (int)$p['min_stock'] ?></div></div>
      <div class="kpi"><div class="kpi-label"><i class="fa-solid fa-warehouse"></i>On hand</div><div class="kpi-value"><?= num($totals['on_hand']) ?></div><div class="kpi-hint"><?= num($totals['reserved']) ?> reserved · <?= num($totals['damaged']) ?> damaged</div></div>
      <div class="kpi"><div class="kpi-label"><i class="fa-solid fa-cart-shopping"></i>Sold</div><div class="kpi-value"><?= e(qty_fmt($sales['qty'])) ?></div><div class="kpi-hint"><?= num($sales['orders']) ?> orders · <?= e(inr_short($sales['value'])) ?></div></div>
      <div class="kpi"><div class="kpi-label"><i class="fa-solid fa-file-invoice"></i>Quoted</div><div class="kpi-value"><?= num($quoted) ?></div><div class="kpi-hint">quotations</div></div>
    </section>
    <div class="card mb-4">
      <div class="card-header"><h6>Details</h6></div>
      <div class="card-body">
        <?php if ($p['description']): ?><p class="text-ink"><?= nl2br_e($p['description']) ?></p><?php endif; ?>
        <?php if ($specs): ?>
        <table class="table table-sm mb-3"><tbody><?php foreach ($specs as [$k, $val]): ?><tr><th class="text-body-secondary fw-600" style="width:40%"><?= e($k) ?></th><td class="text-ink"><?= e($val) ?></td></tr><?php endforeach; ?></tbody></table>
        <?php endif; ?>
        <dl class="dl-grid">
          <div><dt>Warranty</dt><dd><?= (int)$p['warranty_months'] ? (int)$p['warranty_months'] . ' months' : 'None' ?></dd></div>
          <div><dt>Installation</dt><dd><?= (int)$p['installation_required'] ? 'Required' : 'Not required' ?></dd></div>
          <div><dt>Delivery</dt><dd><?= e($p['delivery_info'] ?? '—') ?></dd></div>
          <div><dt>Weight</dt><dd><?= $p['weight_kg'] ? e($p['weight_kg']) . ' kg' : '—' ?></dd></div>
        </dl>
      </div>
    </div>
    <div class="card mb-4">
      <div class="card-header"><h6>Stock by warehouse</h6><a href="<?= e(url('inventory/movements', ['product_id' => $id])) ?>" class="btn btn-sm btn-light">Movement history</a></div>
      <?php if (!$stock): ?><?= empty_state('No stock recorded', 'Use Adjust stock to record opening stock or a purchase.', 'fa-solid fa-warehouse') ?><?php else: ?>
      <div class="table-responsive"><table class="table table-stack">
        <thead><tr><th>Warehouse</th><th class="num">On hand</th><th class="num">Reserved</th><th class="num">Available</th><th class="num">Damaged</th><th class="num">Sold</th><th>Bin</th></tr></thead>
        <tbody><?php foreach ($stock as $s): ?><tr><td data-label="Warehouse"><strong><?= e($s['warehouse']) ?></strong></td><td data-label="On hand" class="num"><?= num($s['qty_on_hand']) ?></td><td data-label="Reserved" class="num"><?= num($s['qty_reserved']) ?></td><td data-label="Available" class="num fw-600"><?= num($s['qty_on_hand'] - $s['qty_reserved']) ?></td><td data-label="Damaged" class="num"><?= num($s['qty_damaged']) ?></td><td data-label="Sold" class="num"><?= num($s['qty_sold']) ?></td><td data-label="Bin"><?= e($s['bin_location'] ?? '—') ?><?php if (Auth::can('inventory.adjust')): ?> <button class="icon-btn" data-post="<?= e(url('inventory/bin-save')) ?>" data-params='<?= e(json_encode(['product_id' => $id, 'warehouse_id' => $s['warehouse_id']])) ?>' data-prompt="Rack / bin location in <?= e($s['warehouse']) ?>" data-prompt-name="bin_location" data-prompt-optional data-confirm-title="Warehouse location" data-confirm-text="Save" title="Set location"><i class="fa-solid fa-location-dot"></i></button><?php endif; ?></td></tr><?php endforeach; ?></tbody>
      </table></div><?php endif; ?>
    </div>
    <div class="card">
      <div class="card-header"><h6>Suppliers</h6><?php if (Auth::can('suppliers.manage')): ?><button class="btn btn-sm btn-light" data-modal="<?= e(url('suppliers/link-form', ['product_id' => $id])) ?>"><i class="fa-solid fa-link"></i> Link supplier</button><?php endif; ?></div>
      <?php if (!$suppliers): ?><?= empty_state('No suppliers linked', '', 'fa-solid fa-truck-field') ?><?php else: ?>
      <ul class="list-rows"><?php foreach ($suppliers as $s): ?><li><div class="lr-main"><a class="lr-title" href="<?= e(url('suppliers/view', ['id' => $s['supplier_id']])) ?>"><?= e($s['supplier']) ?></a><span class="lr-sub"><?= $s['supplier_sku'] ? e($s['supplier_sku']) . ' · ' : '' ?><?= Auth::can('products.view_cost') ? 'Cost ' . e(inr($s['cost_price'])) . ' · ' : '' ?><?= $s['lead_time_days'] ? (int)$s['lead_time_days'] . ' days lead time' : '' ?></span></div><?= $s['is_preferred'] ? '<span class="badge-soft tone-accent">Preferred</span>' : '' ?></li><?php endforeach; ?></ul>
      <?php endif; ?>
    </div>
  </div>
</div>
