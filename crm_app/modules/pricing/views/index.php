<?php
$manage = Auth::can('pricing.manage');
$states = ['current' => 'Active now', 'scheduled' => 'Scheduled', 'ended' => 'Ended', 'off' => 'Switched off'];
$statusOf = function (array $r) use ($today): array {
    if (!$r['is_active']) {
        return ['Off', 'text-bg-secondary'];
    }
    if ($r['starts_on'] && $r['starts_on'] > $today) {
        return ['Scheduled', 'text-bg-light'];
    }
    if ($r['ends_on'] && $r['ends_on'] < $today) {
        return ['Ended', 'text-bg-secondary'];
    }
    return ['Active', 'text-bg-success'];
};
?>
<div class="page-head">
  <div>
    <p class="brand-kicker mb-1">Product Management</p>
    <h1 class="page-title">Product pricing</h1>
    <p class="page-sub">Special prices for customers, customer categories and quantities, and promotions with dates. Quotations get the lowest price that applies; rules never stack. Minimum and maximum prices are set on each product.</p>
  </div>
  <div class="page-actions">
    <a href="<?= e(url('products')) ?>" class="btn btn-light"><i class="fa-solid fa-dumbbell"></i> Products &amp; limits</a>
    <?php if ($manage): ?><button type="button" class="btn btn-primary" data-modal="<?= e(url('pricing/form')) ?>" data-modal-size="lg"><i class="fa-solid fa-plus"></i> New rule</button><?php endif; ?>
  </div>
</div>

<div class="row g-4">
  <div class="col-xl-8">
    <div class="card">
      <div class="filter-chips">
        <a class="chip<?= $state === '' ? ' active' : '' ?>" href="<?= e(query_with(['state' => null, 'page' => null])) ?>">All rules</a>
        <?php foreach ($states as $k => $label): ?>
          <a class="chip<?= $state === $k ? ' active' : '' ?>" href="<?= e(query_with(['state' => $k, 'page' => null])) ?>"><?= e($label) ?></a>
        <?php endforeach; ?>
      </div>
      <?php if ($product): ?>
        <p class="px-3 small">Rules for <strong><?= e($product['name']) ?></strong> (<?= e($product['sku']) ?>) · <a href="<?= e(url('pricing')) ?>">Show all</a></p>
      <?php endif; ?>
      <?php if (!$page['rows']): ?>
        <?= empty_state('No pricing rules', $manage ? 'Add a rule for dealer prices, customer contracts, quantity discounts or a promotion.' : 'No special prices are set up. Quotations use the list price.', 'fa-solid fa-tags',
            $manage ? '<button type="button" class="btn btn-primary btn-sm" data-modal="' . e(url('pricing/form')) . '" data-modal-size="lg"><i class="fa-solid fa-plus"></i> New rule</button>' : '') ?>
      <?php else: ?>
      <div class="table-responsive">
        <table class="table table-stack align-middle">
          <thead><tr><th>Rule</th><th>Products</th><th>Customers</th><th class="num">Quantity</th><th class="num">Price</th><th>Dates</th><th>Status</th><?php if ($manage): ?><th class="col-actions"></th><?php endif; ?></tr></thead>
          <tbody>
          <?php foreach ($page['rows'] as $r): [$label, $cls] = $statusOf($r); ?>
            <tr>
              <td data-label="Rule"><span class="cell-title"><?= e($r['name']) ?></span><?php if ($r['is_promotion']): ?><span class="badge text-bg-warning ms-1">Promotion</span><?php endif; ?></td>
              <td data-label="Products"><?= $r['product_name'] ? e($r['product_name']) . '<span class="cell-sub">' . e($r['sku']) . '</span>' : ($r['category_name'] ? e($r['category_name']) . ' <span class="cell-sub">category</span>' : 'All products') ?></td>
              <td data-label="Customers"><?= $r['customer_name'] ? e($r['customer_name']) . '<span class="cell-sub">' . e($r['customer_code']) . '</span>' : ($r['customer_category'] ? e($r['customer_category']) . ' <span class="cell-sub">category</span>' : 'Everyone') ?></td>
              <td data-label="Quantity" class="num tnum"><?= $r['max_qty'] !== null ? e(qty_fmt($r['min_qty'])) . ' to ' . e(qty_fmt($r['max_qty'])) : e(qty_fmt($r['min_qty'])) . ' or more' ?></td>
              <td data-label="Price" class="num tnum"><?= $r['price'] !== null ? e(inr((float)$r['price'])) : e(qty_fmt($r['discount_percent'])) . '% off' ?></td>
              <td data-label="Dates" class="small"><?= $r['starts_on'] || $r['ends_on'] ? e($r['starts_on'] ? fdate($r['starts_on']) : 'Now') . ' to ' . e($r['ends_on'] ? fdate($r['ends_on']) : 'no end') : 'Always' ?></td>
              <td data-label="Status"><span class="badge <?= $cls ?>"><?= $label ?></span></td>
              <?php if ($manage): ?>
              <td class="col-actions">
                <div class="d-flex gap-1 justify-content-end">
                  <button class="icon-btn" data-modal="<?= e(url('pricing/form', ['id' => $r['id']])) ?>" data-modal-size="lg" title="Edit" aria-label="Edit <?= e($r['name']) ?>"><i class="fa-solid fa-pen"></i></button>
                  <button class="icon-btn" data-post="<?= e(url('pricing/toggle')) ?>" data-params='<?= e(json_encode(['id' => $r['id']])) ?>' title="<?= $r['is_active'] ? 'Switch off' : 'Switch on' ?>" aria-label="<?= $r['is_active'] ? 'Switch off' : 'Switch on' ?> <?= e($r['name']) ?>"><i class="fa-solid <?= $r['is_active'] ? 'fa-toggle-on' : 'fa-toggle-off' ?>"></i></button>
                  <button class="icon-btn danger" data-post="<?= e(url('pricing/delete')) ?>" data-params='<?= e(json_encode(['id' => $r['id']])) ?>' data-confirm="Delete the rule “<?= e($r['name']) ?>”? Quotations already made keep their prices." data-danger title="Delete" aria-label="Delete <?= e($r['name']) ?>"><i class="fa-solid fa-trash"></i></button>
                </div>
              </td>
              <?php endif; ?>
            </tr>
          <?php endforeach; ?>
          </tbody>
        </table>
      </div>
      <?php partial('pagination', ['p' => $page]); ?>
      <?php endif; ?>
    </div>
  </div>

  <div class="col-xl-4">
    <div class="card">
      <div class="card-header"><h6>Price check</h6></div>
      <div class="card-body">
        <p class="small text-body-secondary">The price a new quotation gets. Nothing is saved.</p>
        <form id="priceCheck" data-check-url="<?= e(url('pricing/check')) ?>" class="d-flex flex-column gap-3">
          <div><label class="form-label" for="pcProduct">Product</label><select id="pcProduct" name="product_id" data-remote="<?= e(url('products/lookup')) ?>" placeholder="Search product or SKU" required></select></div>
          <div><label class="form-label" for="pcCustomer">Customer <small class="text-body-secondary">(optional)</small></label><select id="pcCustomer" name="customer_id" data-remote="<?= e(url('customers/lookup')) ?>" placeholder="Search customer"></select></div>
          <div><label class="form-label" for="pcCategory">Or customer category</label><select id="pcCategory" name="customer_category" class="form-select"><?= options(lists('customer_category'), null, 'Any') ?></select></div>
          <div class="row g-2">
            <div class="col-6"><label class="form-label" for="pcQty">Quantity</label><input id="pcQty" name="qty" class="form-control" value="1" inputmode="decimal"></div>
            <div class="col-6"><label class="form-label" for="pcDate">Date</label><input id="pcDate" name="date" type="date" class="form-control"></div>
          </div>
          <button class="btn btn-primary" type="submit"><i class="fa-solid fa-magnifying-glass-dollar"></i> Check price</button>
        </form>
        <div id="priceCheckResult" class="mt-3" aria-live="polite"></div>
      </div>
    </div>
  </div>
</div>
<script>
document.getElementById('priceCheck').addEventListener('submit', function (e) {
  e.preventDefault();
  var f = e.target, out = document.getElementById('priceCheckResult');
  var q = new URLSearchParams(new FormData(f)).toString();
  var url = f.dataset.checkUrl + (f.dataset.checkUrl.indexOf('?') > -1 ? '&' : '?') + q;
  App.request(url).then(function (j) {
    if (!j || !j.ok) { out.innerHTML = '<p class="text-danger small">' + App.esc((j && j.message) || 'Could not check the price.') + '</p>'; return; }
    var m = function (v) { return '₹ ' + Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
    out.innerHTML = '<div class="kpi-value tnum">' + m(j.price) + '</div>'
      + '<p class="small mb-2"><i class="fa-solid fa-circle-check text-success"></i> ' + App.esc(j.reason) + '</p>'
      + '<dl class="row small mb-0">'
      + '<dt class="col-7 fw-normal text-body-secondary">List price</dt><dd class="col-5 text-end tnum">' + m(j.list) + '</dd>'
      + '<dt class="col-7 fw-normal text-body-secondary">Below list price</dt><dd class="col-5 text-end tnum">' + Number(j.discount_percent) + '%</dd>'
      + '<dt class="col-7 fw-normal text-body-secondary">Minimum price</dt><dd class="col-5 text-end tnum">' + (j.min != null ? m(j.min) : 'None') + '</dd>'
      + '<dt class="col-7 fw-normal text-body-secondary">Maximum price</dt><dd class="col-5 text-end tnum">' + (j.max != null ? m(j.max) : 'None') + '</dd>'
      + '</dl><p class="small text-body-secondary mt-2 mb-0">Prices are per unit and exclude GST.</p>';
  }, function (err) { out.innerHTML = '<p class="text-danger small">' + App.esc((err && err.message) || 'Could not check the price.') + '</p>'; });
});
</script>
