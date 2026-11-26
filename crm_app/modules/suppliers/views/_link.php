<form method="post" action="<?= e(url('suppliers/link-save')) ?>" data-ajax>
  <?= csrf_field() ?>
  <div class="modal-header"><h5 class="modal-title">Link supplier and product</h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>
  <div class="modal-body">
    <div class="row g-3">
      <div class="col-12"><label class="form-label">Supplier</label>
        <?php if ($supplierId): ?><input type="hidden" name="supplier_id" value="<?= (int)$supplierId ?>"><div class="form-control bg-light"><?= e($suppliers[$supplierId] ?? '') ?></div>
        <?php else: ?><select name="supplier_id" class="form-select" required><?= options($suppliers, null, 'Select supplier') ?></select><?php endif; ?>
      </div>
      <div class="col-12"><label class="form-label">Product</label>
        <?php if ($product): ?><input type="hidden" name="product_id" value="<?= (int)$product['id'] ?>"><div class="form-control bg-light"><?= e($product['sku'] . ' · ' . $product['name']) ?></div>
        <?php else: ?><select name="product_id" data-remote="<?= e(url('products/lookup')) ?>" placeholder="Search product" required></select><?php endif; ?>
      </div>
      <div class="col-md-6"><label class="form-label">Supplier SKU / model</label><input name="supplier_sku" class="form-control" maxlength="60"></div>
      <div class="col-md-6"><label class="form-label">Cost price (₹)</label><input name="cost_price" class="form-control" inputmode="decimal"></div>
      <div class="col-md-6"><label class="form-label">Lead time (days)</label><input name="lead_time_days" type="number" min="0" class="form-control"></div>
      <div class="col-md-6 d-flex align-items-end"><div class="form-check"><input class="form-check-input" type="checkbox" name="is_preferred" value="1" id="lnkPref"><label class="form-check-label" for="lnkPref">Preferred supplier for this product</label></div></div>
    </div>
  </div>
  <div class="modal-footer"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button class="btn btn-primary" type="submit">Save link</button></div>
</form>
