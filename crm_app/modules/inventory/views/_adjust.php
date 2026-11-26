<form method="post" action="<?= e(url('inventory/adjust')) ?>" data-ajax>
  <?= csrf_field() ?>
  <div class="modal-header"><div><h5 class="modal-title">Stock in / adjustment</h5><?php if ($product): ?><small class="text-body-secondary"><?= e($product['sku']) ?> · <?= e($product['name']) ?></small><?php endif; ?></div><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>
  <div class="modal-body">
    <?php if ($product): ?>
      <input type="hidden" name="product_id" value="<?= (int)$product['id'] ?>">
      <?php if ($stock): ?><div class="stat-strip border rounded-3 mb-3"><?php foreach ($stock as $s): ?><div><small><?= e($s['name']) ?></small><strong><?= num($s['qty_on_hand']) ?></strong> <small class="d-inline">on hand · <?= num($s['qty_reserved']) ?> res. · <?= num($s['qty_damaged']) ?> dmg</small></div><?php endforeach; ?></div><?php endif; ?>
    <?php else: ?>
      <div class="mb-3"><label class="form-label">Product <span class="req">*</span></label><select name="product_id" data-remote="<?= e(url('products/lookup')) ?>" placeholder="Search product or SKU" required></select></div>
    <?php endif; ?>
    <div class="row g-3">
      <div class="col-md-7"><label class="form-label">Movement <span class="req">*</span></label><select name="movement_type" class="form-select" id="adjType" required><?= options($types, 'purchase_in') ?></select></div>
      <div class="col-md-5"><label class="form-label">Quantity <span class="req">*</span></label><input type="number" name="qty" min="1" step="1" class="form-control" required></div>
      <div class="col-md-6"><label class="form-label">Warehouse <span class="req">*</span></label><select name="warehouse_id" class="form-select"><?= options($warehouses) ?></select></div>
      <div class="col-md-6" data-for="transfer" hidden><label class="form-label">To warehouse</label><select name="to_warehouse_id" class="form-select"><?= options($warehouses, null, 'Select') ?></select></div>
      <div class="col-md-6" data-for="purchase_in"><label class="form-label">Supplier</label><select name="supplier_id" class="form-select"><?= options($suppliers, null, 'Select supplier') ?></select></div>
      <div class="col-md-6" data-for="purchase_in"><label class="form-label">Unit cost (₹)</label><input name="unit_cost" class="form-control" inputmode="decimal"></div>
      <div class="col-md-6" data-for="purchase_in"><label class="form-label">Bill / GRN no.</label><input name="reference_no" class="form-control" maxlength="60"></div>
      <div class="col-12"><label class="form-label">Reason / note</label><input name="note" class="form-control" maxlength="255" placeholder="Required for adjustments and damage"></div>
      <?php if ($canNegative): ?><div class="col-12"><div class="form-check"><input class="form-check-input" type="checkbox" name="allow_negative" value="1" id="adjNeg"><label class="form-check-label small" for="adjNeg">Authorise negative stock for this movement</label></div></div><?php endif; ?>
    </div>
  </div>
  <div class="modal-footer"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button type="submit" class="btn btn-primary">Save movement</button></div>
</form>
<script data-inline>
(function () {
  var sel = document.getElementById('adjType');
  var sync = function () {
    document.querySelectorAll('#ajaxModal [data-for]').forEach(function (el) { el.hidden = el.getAttribute('data-for') !== sel.value; });
  };
  sel.addEventListener('change', sync); sync();
})();
</script>
