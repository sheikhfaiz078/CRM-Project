<?php
$scope = !empty($rule['product_id']) ? 'product' : (!empty($rule['category_id']) ? 'category' : 'all');
$audience = !empty($rule['customer_id']) ? 'customer' : (!empty($rule['customer_category']) ? 'category' : 'everyone');
$kind = $rule['price'] !== null ? 'price' : 'discount';
$amount = $rule['price'] ?? $rule['discount_percent'];
?>
<form method="post" action="<?= e(url('pricing/save')) ?>" data-ajax id="ruleForm">
  <?= csrf_field() ?>
  <?php if (!empty($rule['id'])): ?><input type="hidden" name="id" value="<?= (int)$rule['id'] ?>"><?php endif; ?>
  <div class="modal-header">
    <div><h5 class="modal-title"><?= empty($rule['id']) ? 'New pricing rule' : 'Edit pricing rule' ?></h5><small class="text-body-secondary">The lowest price that applies wins; rules never stack. Quotations already made keep their prices.</small></div>
    <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
  </div>
  <div class="modal-body">
    <div class="mb-3"><label class="form-label" for="rName">Rule name <span class="req">*</span></label><input id="rName" name="name" class="form-control" required maxlength="120" value="<?= e($rule['name'] ?? '') ?>" placeholder="e.g. Dealer price, Diwali offer, 10 or more"></div>
    <div class="row g-3">
      <div class="col-md-5"><label class="form-label" for="rScope">Products</label>
        <select id="rScope" name="scope" class="form-select" data-switch="scope"><?= options(['all' => 'All products', 'product' => 'One product', 'category' => 'A category'], $scope) ?></select></div>
      <div class="col-md-7" data-when="scope:product"><label class="form-label" for="rProduct">Product <span class="req">*</span></label>
        <select id="rProduct" name="product_id" data-remote="<?= e(url('products/lookup')) ?>" placeholder="Search product or SKU"><?php if ($product): ?><option value="<?= (int)$product['id'] ?>" selected><?= e($product['name']) ?></option><?php endif; ?></select></div>
      <div class="col-md-7" data-when="scope:category"><label class="form-label" for="rCategory">Category <span class="req">*</span></label>
        <select id="rCategory" name="category_id" class="form-select"><?= options($categories, $rule['category_id'] ?? null, 'Choose…') ?></select></div>

      <div class="col-md-5"><label class="form-label" for="rAudience">Customers</label>
        <select id="rAudience" name="audience" class="form-select" data-switch="audience"><?= options(['everyone' => 'Every customer', 'category' => 'A customer category', 'customer' => 'One customer'], $audience) ?></select></div>
      <div class="col-md-7" data-when="audience:category"><label class="form-label" for="rCustCat">Customer category <span class="req">*</span></label>
        <select id="rCustCat" name="customer_category" class="form-select"><?= options(lists('customer_category'), $rule['customer_category'] ?? 'Dealer') ?></select></div>
      <div class="col-md-7" data-when="audience:customer"><label class="form-label" for="rCustomer">Customer <span class="req">*</span></label>
        <select id="rCustomer" name="customer_id" data-remote="<?= e(url('customers/lookup')) ?>" placeholder="Search customer"><?php if ($customer): ?><option value="<?= (int)$customer['id'] ?>" selected><?= e($customer['customer_code'] . ' · ' . $customer['name']) ?></option><?php endif; ?></select></div>

      <div class="col-md-5"><label class="form-label" for="rKind">Price</label>
        <select id="rKind" name="kind" class="form-select"><?= options(['discount' => 'Discount on list price (%)', 'price' => 'Fixed unit price (₹, before GST)'], $kind) ?></select></div>
      <div class="col-md-7"><label class="form-label" for="rAmount">Amount <span class="req">*</span></label><input id="rAmount" name="amount" class="form-control" required inputmode="decimal" value="<?= e($amount !== null ? qty_fmt($amount) : '') ?>"></div>

      <div class="col-md-6"><label class="form-label" for="rMinQty">Quantity from</label><input id="rMinQty" name="min_qty" class="form-control" inputmode="decimal" value="<?= e(qty_fmt($rule['min_qty'] ?? 1)) ?>"><div class="form-text">Per quotation line.</div></div>
      <div class="col-md-6"><label class="form-label" for="rMaxQty">Quantity up to</label><input id="rMaxQty" name="max_qty" class="form-control" inputmode="decimal" value="<?= e(isset($rule['max_qty']) ? qty_fmt($rule['max_qty']) : '') ?>" placeholder="No limit"></div>
      <div class="col-md-6"><label class="form-label" for="rStarts">Starts on</label><input id="rStarts" name="starts_on" type="date" class="form-control" value="<?= e($rule['starts_on'] ?? '') ?>"><div class="form-text">Empty: from today.</div></div>
      <div class="col-md-6"><label class="form-label" for="rEnds">Ends on</label><input id="rEnds" name="ends_on" type="date" class="form-control" value="<?= e($rule['ends_on'] ?? '') ?>"><div class="form-text">Inclusive. Empty: no end.</div></div>
      <div class="col-md-6"><div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="rPromo" name="is_promotion" value="1"<?= !empty($rule['is_promotion']) ? ' checked' : '' ?>><label class="form-check-label" for="rPromo">Promotion (shown as an offer)</label></div></div>
      <div class="col-md-6"><div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="rActive" name="is_active" value="1"<?= !empty($rule['is_active']) ? ' checked' : '' ?>><label class="form-check-label" for="rActive">Active</label></div></div>
    </div>
  </div>
  <div class="modal-footer">
    <button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button>
    <button type="submit" class="btn btn-primary"><?= empty($rule['id']) ? 'Add rule' : 'Save rule' ?></button>
  </div>
</form>
<script data-inline>
(function () {
  var f = document.getElementById('ruleForm');
  var sync = function () {
    f.querySelectorAll('[data-when]').forEach(function (el) {
      var parts = el.getAttribute('data-when').split(':');
      var sel = f.querySelector('[data-switch="' + parts[0] + '"]');
      el.hidden = !sel || sel.value !== parts[1];
    });
  };
  f.querySelectorAll('[data-switch]').forEach(function (s) { s.addEventListener('change', sync); });
  sync();
})();
</script>
