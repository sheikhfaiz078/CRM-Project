<?php
$isNew = empty($p['id']);
$v = fn($k, $d = '') => $p[$k] ?? $d;
$cats = [];
$subs = [];
foreach ($tree as $cid => $cat) {
    $cats[$cid] = $cat['name'];
    foreach ($cat['children'] as $sid => $s) {
        $subs[] = ['id' => $sid, 'parent' => $cid, 'name' => $s['name']];
    }
}
?>
<div class="page-head">
  <div>
    <div class="crumbs"><a href="<?= e(url('products')) ?>">Products</a><i class="fa-solid fa-chevron-right"></i><?= $isNew ? 'New' : e($p['sku']) ?></div>
    <h1 class="page-title"><?= $isNew ? 'Add equipment' : 'Edit ' . e($p['name']) ?></h1>
  </div>
</div>
<form method="post" action="<?= e(url('products/save')) ?>" enctype="multipart/form-data" data-ajax novalidate>
  <?= csrf_field() ?>
  <?php if (!$isNew): ?><input type="hidden" name="id" value="<?= (int)$p['id'] ?>"><?php endif; ?>
  <div class="row g-4">
    <div class="col-xl-8">
      <div class="card">
        <div class="form-section">
          <div class="form-section-title"><i class="fa-solid fa-dumbbell"></i> Product</div>
          <div class="row g-3">
            <div class="col-md-8"><label class="form-label">Product name <span class="req">*</span></label><input name="name" class="form-control" value="<?= e($v('name')) ?>" required maxlength="200"></div>
            <div class="col-md-4"><label class="form-label">SKU <span class="req">*</span></label><input name="sku" class="form-control text-uppercase" value="<?= e($v('sku')) ?>" required maxlength="60" placeholder="TM-C900"></div>
            <div class="col-md-4"><label class="form-label">Brand</label><input name="brand" class="form-control" value="<?= e($v('brand')) ?>" maxlength="80"></div>
            <div class="col-md-4"><label class="form-label">Category</label><select name="category_id" class="form-select" id="pCat"><?= options($cats, $v('category_id'), 'Select category') ?></select></div>
            <div class="col-md-4"><label class="form-label">Subcategory</label><select name="subcategory_id" class="form-select" id="pSub" data-selected="<?= e($v('subcategory_id')) ?>"><option value="">Select subcategory</option></select></div>
            <div class="col-12"><label class="form-label">Description</label><textarea name="description" class="form-control" rows="3" maxlength="5000"><?= e($v('description')) ?></textarea></div>
            <div class="col-12"><label class="form-label">Specifications</label><textarea name="specifications" class="form-control" rows="5" maxlength="10000" placeholder="One per line, e.g.&#10;Motor: 4 HP AC&#10;Speed: 1-20 km/h&#10;Max user weight: 180 kg"><?= e($v('specifications')) ?></textarea><div class="form-text">Use “Label: value” lines – they are shown as a table on quotations.</div></div>
          </div>
        </div>
        <div class="form-section">
          <div class="form-section-title"><i class="fa-solid fa-indian-rupee-sign"></i> Pricing &amp; tax</div>
          <div class="row g-3">
            <div class="col-md-3"><label class="form-label">Selling price (₹)</label><input name="selling_price" class="form-control" value="<?= e($v('selling_price')) ?>" inputmode="decimal"></div>
            <div class="col-md-3"><label class="form-label">MRP (₹)</label><input name="mrp" class="form-control" value="<?= e($v('mrp')) ?>" inputmode="decimal"></div>
            <?php if (Auth::can('products.view_cost')): ?>
            <div class="col-md-3"><label class="form-label">Dealer price (₹)</label><input name="dealer_price" class="form-control" value="<?= e($v('dealer_price')) ?>" inputmode="decimal"></div>
            <div class="col-md-3"><label class="form-label">Wholesale price (₹)</label><input name="wholesale_price" class="form-control" value="<?= e($v('wholesale_price')) ?>" inputmode="decimal"></div>
            <?php else: ?><input type="hidden" name="dealer_price" value="<?= e($v('dealer_price')) ?>"><input type="hidden" name="wholesale_price" value="<?= e($v('wholesale_price')) ?>"><?php endif; ?>
            <?php if (Auth::can('pricing.manage')): ?>
            <div class="col-md-3"><label class="form-label">Minimum selling price (₹)</label><input name="min_selling_price" class="form-control" value="<?= e((string)($v('min_selling_price') ?? '')) ?>" inputmode="decimal" placeholder="No minimum"><div class="form-text">Below this, a quotation needs a manager's approval.</div></div>
            <div class="col-md-3"><label class="form-label">Maximum selling price (₹)</label><input name="max_selling_price" class="form-control" value="<?= e((string)($v('max_selling_price') ?? '')) ?>" inputmode="decimal" placeholder="No maximum"></div>
            <?php endif; ?>
            <div class="col-md-3"><label class="form-label">GST rate</label><select name="gst_rate" class="form-select"><?= options(['0' => '0%', '0.25' => '0.25%', '3' => '3%', '5' => '5%', '12' => '12%', '18' => '18%', '28' => '28%'], rtrim(rtrim(number_format((float)$v('gst_rate', 18), 2, '.', ''), '0'), '.')) ?></select></div>
            <div class="col-md-3"><label class="form-label">HSN code</label><input name="hsn_code" class="form-control" value="<?= e($v('hsn_code')) ?>" maxlength="12" placeholder="9506"></div>
            <div class="col-md-3"><label class="form-label">Unit</label><select name="unit" class="form-select"><?= options(lists('unit'), $v('unit', 'Nos')) ?></select></div>
            <div class="col-md-3"><label class="form-label">Weight (kg)</label><input name="weight_kg" class="form-control" value="<?= e($v('weight_kg')) ?>" inputmode="decimal"></div>
          </div>
        </div>
        <div class="form-section">
          <div class="form-section-title"><i class="fa-solid fa-truck"></i> Delivery, installation &amp; warranty</div>
          <div class="row g-3">
            <div class="col-md-4"><label class="form-label">Warranty (months)</label><input name="warranty_months" type="number" min="0" class="form-control" value="<?= e($v('warranty_months', 0)) ?>"></div>
            <div class="col-md-8"><label class="form-label">Delivery information</label><input name="delivery_info" class="form-control" value="<?= e($v('delivery_info')) ?>" maxlength="255" placeholder="e.g. Ships in 2-3 weeks, freight extra"></div>
            <div class="col-12"><div class="form-check form-switch"><input class="form-check-input" type="checkbox" name="installation_required" value="1" id="pInst"<?= checked($v('installation_required')) ?>><label class="form-check-label" for="pInst">Installation required (orders with this product get an installation job)</label></div></div>
          </div>
        </div>
        <div class="form-section">
          <div class="form-section-title"><i class="fa-regular fa-images"></i> Images</div>
          <?php if ($images): ?>
          <div class="gallery mb-3">
            <?php foreach ($images as $img): ?>
            <div class="gallery-item<?= $img['is_primary'] ? ' primary' : '' ?>">
              <img src="<?= e(public_upload_url($img['file_path'])) ?>" alt="">
              <div class="gi-actions">
                <?php if (!$img['is_primary']): ?><button type="button" data-post="<?= e(url('products/image-primary')) ?>" data-params='<?= e(json_encode(['id' => $img['id']])) ?>' title="Make main image"><i class="fa-solid fa-star"></i></button><?php endif; ?>
                <button type="button" data-post="<?= e(url('products/image-delete')) ?>" data-params='<?= e(json_encode(['id' => $img['id']])) ?>' data-confirm="Remove this image?" title="Remove"><i class="fa-solid fa-trash"></i></button>
              </div>
            </div>
            <?php endforeach; ?>
          </div>
          <?php endif; ?>
          <input type="file" name="images[]" class="form-control" accept="image/jpeg,image/png,image/webp,image/gif" multiple>
          <div class="form-text">JPG, PNG, WEBP or GIF · up to 10 images, <?= (int)config('upload_max_mb', 8) ?> MB each. Images are resized and compressed automatically.</div>
        </div>
      </div>
    </div>
    <div class="col-xl-4">
      <div class="card sticky-side"><div class="card-body">
        <div class="mb-3"><label class="form-label">Status</label><select name="status" class="form-select"><?= options(lists('product_status'), $v('status', 'active')) ?></select></div>
        <div class="mb-3"><label class="form-label">Minimum stock (alert level)</label><input name="min_stock" type="number" min="0" class="form-control" value="<?= e($v('min_stock', 0)) ?>"></div>
        <?php if ($isNew): ?>
        <hr class="hr-soft">
        <div class="mb-3"><label class="form-label">Opening stock</label><input name="opening_stock" type="number" min="0" class="form-control" value="0"></div>
        <div class="mb-3"><label class="form-label">Warehouse</label><select name="warehouse_id" class="form-select"><?= options($warehouses) ?></select></div>
        <?php if ($suppliers): ?>
        <div class="mb-3"><label class="form-label">Preferred supplier</label><select name="supplier_id" class="form-select"><?= options($suppliers, null, 'None') ?></select></div>
        <div class="mb-3"><label class="form-label">Supplier cost (₹)</label><input name="cost_price" class="form-control" inputmode="decimal"></div>
        <?php endif; ?>
        <?php endif; ?>
        <div class="d-grid gap-2"><button class="btn btn-primary" type="submit"><i class="fa-solid fa-check"></i> Save product</button><a href="<?= e($isNew ? url('products') : url('products/view', ['id' => $p['id']])) ?>" class="btn btn-light">Cancel</a></div>
      </div></div>
    </div>
  </div>
</form>
<script>
document.addEventListener('DOMContentLoaded', function () {
  var subs = <?= json_encode($subs, JSON_HEX_TAG) ?>;
  var cat = document.getElementById('pCat'), sub = document.getElementById('pSub');
  var fill = function () {
    var sel = sub.dataset.selected;
    sub.innerHTML = '<option value="">Select subcategory</option>' + subs.filter(function (s) { return String(s.parent) === cat.value; })
      .map(function (s) { return '<option value="' + s.id + '"' + (String(s.id) === sel ? ' selected' : '') + '>' + App.esc(s.name) + '</option>'; }).join('');
  };
  cat.addEventListener('change', function () { sub.dataset.selected = ''; fill(); });
  fill();
});
</script>
