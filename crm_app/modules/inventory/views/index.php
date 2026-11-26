<div class="page-head">
  <div><h1 class="page-title">Inventory</h1><p class="page-sub">Reserved when an order is confirmed, deducted at dispatch. Every change is logged in stock movements.</p></div>
  <div class="page-actions">
    <a href="<?= e(url('inventory/movements')) ?>" class="btn btn-light"><i class="fa-solid fa-clock-rotate-left"></i> Stock movements</a>
    <a href="<?= e(url('inventory/warehouses')) ?>" class="btn btn-light"><i class="fa-solid fa-warehouse"></i> Warehouses</a>
    <?php if (Auth::can('inventory.adjust')): ?><button class="btn btn-primary" data-modal="<?= e(url('inventory/adjust-form')) ?>"><i class="fa-solid fa-boxes-stacked"></i> Stock in / adjust</button><?php endif; ?>
  </div>
</div>
<section class="kpi-grid section-gap">
  <div class="kpi"><div class="kpi-label"><i class="fa-solid fa-cubes"></i>Units on hand</div><div class="kpi-value"><?= num($totals['on_hand']) ?></div><div class="kpi-hint">at selling price <?= e(inr_short($totals['value'])) ?></div></div>
  <div class="kpi tone-info"><div class="kpi-label"><i class="fa-solid fa-lock"></i>Reserved for orders</div><div class="kpi-value"><?= num($totals['reserved']) ?></div></div>
  <a class="kpi tone-danger" href="<?= e(url('inventory', ['stock' => 'low'])) ?>"><div class="kpi-label"><i class="fa-solid fa-triangle-exclamation"></i>Low-stock products</div><div class="kpi-value"><?= num($totals['low']) ?></div></a>
  <a class="kpi tone-warning" href="<?= e(url('inventory', ['stock' => 'damaged'])) ?>"><div class="kpi-label"><i class="fa-solid fa-heart-crack"></i>Damaged units</div><div class="kpi-value"><?= num($totals['damaged']) ?></div></a>
</section>
<div class="card">
  <div class="card-header pb-0 border-0">
    <ul class="nav nav-tabs-line w-100">
      <li class="nav-item"><a class="nav-link<?= $tab === 'products' ? ' active' : '' ?>" href="<?= e(url('inventory', ['tab' => 'products'])) ?>">Product-wise stock</a></li>
      <li class="nav-item"><a class="nav-link<?= $tab === 'suppliers' ? ' active' : '' ?>" href="<?= e(url('inventory', ['tab' => 'suppliers'])) ?>">Supplier-wise purchases</a></li>
    </ul>
  </div>
  <form method="get" class="filters">
    <?php if (!config('pretty_urls', true)): ?><input type="hidden" name="r" value="inventory"><?php endif; ?>
    <input type="hidden" name="tab" value="<?= e($tab) ?>">
    <div class="f-item"><label>Warehouse</label><select name="warehouse_id" class="form-select form-select-sm" data-autosubmit><?= options($warehouses, input('warehouse_id'), 'All warehouses') ?></select></div>
    <?php if ($tab === 'products'): ?>
      <div class="f-search"><label>Search</label><input type="search" name="q" value="<?= e(input('q', '')) ?>" class="form-control form-control-sm" placeholder="Product, SKU, brand"></div>
      <div class="f-item"><label>Category</label><select name="category_id" class="form-select form-select-sm"><?= options($categories, input('category_id'), 'All') ?></select></div>
      <div class="f-item"><label>Stock</label><select name="stock" class="form-select form-select-sm"><?= options(['low' => 'Low stock', 'out' => 'Out of stock', 'damaged' => 'Has damaged units'], input('stock'), 'All') ?></select></div>
      <div class="d-flex gap-2 ms-auto"><a href="<?= e(url('inventory')) ?>" class="btn btn-sm btn-light">Reset</a><button class="btn btn-sm btn-primary" type="submit">Apply</button></div>
    <?php endif; ?>
  </form>
  <?php if ($tab === 'suppliers'): ?>
    <?php if (!$rows): ?><?= empty_state('No suppliers yet', 'Add suppliers and record purchases with “Stock in”.', 'fa-solid fa-truck-field') ?><?php else: ?>
    <div class="table-responsive"><table class="table table-hover table-stack">
      <thead><tr><th>Supplier</th><th class="num">Products linked</th><th class="num">Products purchased</th><th class="num">Units received</th><th class="num">Purchase value</th><th>Last purchase</th></tr></thead>
      <tbody><?php foreach ($rows as $r): ?><tr><td data-label="Supplier"><a class="cell-title" href="<?= e(url('suppliers/view', ['id' => $r['id']])) ?>"><?= e($r['name']) ?></a></td><td data-label="Linked" class="num"><?= num($r['linked']) ?></td><td data-label="Purchased" class="num"><?= num($r['products']) ?></td><td data-label="Units" class="num"><?= num($r['units']) ?></td><td data-label="Value" class="num"><?= Auth::can('products.view_cost') ? e(inr($r['value'])) : '—' ?></td><td data-label="Last"><?= e(fdate($r['last_purchase'])) ?></td></tr><?php endforeach; ?></tbody>
    </table></div><?php endif; ?>
  <?php elseif (!$page['rows']): ?>
    <?= empty_state('No products match', '', 'fa-solid fa-boxes-stacked') ?>
  <?php else: ?>
  <div class="table-responsive"><table class="table table-hover table-stack align-middle">
    <thead><tr><th><a href="<?= e(query_with(['sort' => 'name', 'dir' => input('dir') === 'asc' ? 'desc' : 'asc'])) ?>">Product</a></th><th class="num">On hand</th><th class="num">Reserved</th><th class="num"><a href="<?= e(query_with(['sort' => 'available', 'dir' => input('dir') === 'asc' ? 'desc' : 'asc'])) ?>">Available</a></th><th class="num">Damaged</th><th class="num"><a href="<?= e(query_with(['sort' => 'sold', 'dir' => 'desc'])) ?>">Sold</a></th><th class="num">Min.</th><th>Location</th><th class="col-actions"></th></tr></thead>
    <tbody><?php foreach ($page['rows'] as $r): $low = (int)$r['min_stock'] > 0 && (int)$r['available'] <= (int)$r['min_stock']; ?>
      <tr>
        <td data-label="Product"><a class="cell-title" href="<?= e(url('products/view', ['id' => $r['id']])) ?>"><?= e($r['name']) ?></a><span class="cell-sub"><?= e($r['sku']) ?><?= $r['brand'] ? ' · ' . e($r['brand']) : '' ?></span></td>
        <td data-label="On hand" class="num"><?= num($r['on_hand']) ?></td><td data-label="Reserved" class="num"><?= num($r['reserved']) ?></td>
        <td data-label="Available" class="num"><span class="stock-pill <?= (int)$r['available'] < 0 || $low ? 'stock-low' : '' ?>"><?= num($r['available']) ?></span><?= $low ? ' <span class="badge-soft tone-danger">Low</span>' : '' ?></td>
        <td data-label="Damaged" class="num"><?= num($r['damaged']) ?></td><td data-label="Sold" class="num"><?= num($r['sold']) ?></td><td data-label="Min." class="num"><?= num($r['min_stock']) ?></td>
        <td data-label="Location"><?= e($r['bins'] ?: '—') ?></td>
        <td class="col-actions">
          <a class="icon-btn" href="<?= e(url('inventory/movements', ['product_id' => $r['id']])) ?>" title="Movement history"><i class="fa-solid fa-clock-rotate-left"></i></a>
          <?php if (Auth::can('inventory.adjust')): ?><button class="icon-btn" data-modal="<?= e(url('inventory/adjust-form', ['product_id' => $r['id']])) ?>" title="Adjust"><i class="fa-solid fa-plus-minus"></i></button><?php endif; ?>
        </td>
      </tr>
    <?php endforeach; ?></tbody>
  </table></div>
  <?php partial('pagination', ['p' => $page]); ?>
  <?php endif; ?>
</div>
