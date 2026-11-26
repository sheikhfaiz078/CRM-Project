<div class="page-head">
  <div><div class="crumbs"><a href="<?= e(url('inventory')) ?>">Inventory</a><i class="fa-solid fa-chevron-right"></i>Stock movements</div>
  <h1 class="page-title">Stock movement history</h1><p class="page-sub"><?= $product ? e($product['sku'] . ' · ' . $product['name']) : 'All products' ?> · <?= num($page['total']) ?> movements</p></div>
  <div class="page-actions"><a class="btn btn-light" href="<?= e(url('inventory/movements') . query_with(['export' => 'xlsx', 'page' => null])) ?>"><i class="fa-regular fa-file-excel"></i> Export</a></div>
</div>
<div class="card">
  <form method="get" class="filters">
    <?php if (!config('pretty_urls', true)): ?><input type="hidden" name="r" value="inventory/movements"><?php endif; ?>
    <?php if ($product): ?><input type="hidden" name="product_id" value="<?= (int)$product['id'] ?>"><?php endif; ?>
    <div class="f-item"><label>Type</label><select name="type" class="form-select form-select-sm"><?= options(lists('movement_type'), input('type'), 'All') ?></select></div>
    <div class="f-item"><label>Warehouse</label><select name="warehouse_id" class="form-select form-select-sm"><?= options($warehouses, input('warehouse_id'), 'All') ?></select></div>
    <div class="f-item"><label>Supplier</label><select name="supplier_id" class="form-select form-select-sm"><?= options($suppliers, input('supplier_id'), 'All') ?></select></div>
    <div class="f-item"><label>From</label><input type="date" name="from" value="<?= e(input('from', '')) ?>" class="form-control form-control-sm"></div>
    <div class="f-item"><label>To</label><input type="date" name="to" value="<?= e(input('to', '')) ?>" class="form-control form-control-sm"></div>
    <div class="d-flex gap-2 ms-auto"><a href="<?= e(url('inventory/movements')) ?>" class="btn btn-sm btn-light">Reset</a><button class="btn btn-sm btn-primary" type="submit">Apply</button></div>
  </form>
  <?php if (!$page['rows']): ?><?= empty_state('No movements', '', 'fa-solid fa-clock-rotate-left') ?><?php else: ?>
  <div class="table-responsive"><table class="table table-stack align-middle">
    <thead><tr><th>When</th><th>Product</th><th>Warehouse</th><th>Movement</th><th class="num">Qty</th><th class="num">On hand after</th><th class="num">Reserved after</th><th>Reference</th><th>By</th></tr></thead>
    <tbody><?php foreach ($page['rows'] as $m): $out = in_array($m['movement_type'], ['adjust_out', 'transfer_out', 'damage', 'dispatch', 'damage_writeoff'], true); ?>
      <tr>
        <td data-label="When"><?= e(fdatetime($m['created_at'])) ?></td>
        <td data-label="Product"><a href="<?= e(url('products/view', ['id' => $m['product_id']])) ?>" class="cell-title"><?= e($m['product']) ?></a><span class="cell-sub"><?= e($m['sku']) ?></span></td>
        <td data-label="Warehouse"><?= e($m['warehouse']) ?></td>
        <td data-label="Movement"><?= e(lists('movement_type')[$m['movement_type']] ?? $m['movement_type']) ?><?= $m['supplier'] ? '<span class="cell-sub">' . e($m['supplier']) . '</span>' : '' ?></td>
        <td data-label="Qty" class="num fw-600 <?= $out ? 'text-danger' : (in_array($m['movement_type'], ['reserve', 'unreserve'], true) ? '' : 'text-success') ?>"><?= $out ? '−' : (in_array($m['movement_type'], ['reserve', 'unreserve'], true) ? '' : '+') ?><?= num($m['qty']) ?></td>
        <td data-label="On hand" class="num"><?= num($m['on_hand_after']) ?></td><td data-label="Reserved" class="num"><?= num($m['reserved_after']) ?></td>
        <td data-label="Reference"><?php if ($m['reference_type'] === 'order' && $m['reference_id']): ?><a href="<?= e(url('orders/view', ['id' => $m['reference_id']])) ?>"><?= e($m['reference_no']) ?></a><?php else: ?><?= e($m['reference_no'] ?? '') ?><?php endif; ?><?= $m['note'] ? '<span class="cell-sub">' . e($m['note']) . '</span>' : '' ?></td>
        <td data-label="By"><?= e($m['user_name'] ?? 'System') ?></td>
      </tr>
    <?php endforeach; ?></tbody>
  </table></div>
  <?php partial('pagination', ['p' => $page]); ?>
  <?php endif; ?>
</div>
