<?php
$catOptions = [];
foreach ($tree as $cid => $cat) {
    $catOptions[$cid] = $cat['name'];
    foreach ($cat['children'] as $sid => $sub) {
        $catOptions[$sid] = '— ' . $sub['name'];
    }
}
?>
<div class="page-head">
  <div><h1 class="page-title">Products &amp; equipment</h1><p class="page-sub"><?= num($page['total']) ?> products in the catalogue</p></div>
  <div class="page-actions">
    <a href="<?= e(url('products/categories')) ?>" class="btn btn-light"><i class="fa-solid fa-sitemap"></i> Categories</a>
    <?php if (Auth::can('products.import')): ?>
    <a href="<?= e(url('products/import')) ?>" class="btn btn-light"><i class="fa-solid fa-file-import"></i> Import</a>
    <div class="dropdown"><button class="btn btn-light dropdown-toggle" data-bs-toggle="dropdown" type="button"><i class="fa-solid fa-file-export"></i> Export</button>
      <ul class="dropdown-menu dropdown-menu-end"><li><a class="dropdown-item" href="<?= e(url('products/export', ['format' => 'xlsx'])) ?>"><i class="fa-regular fa-file-excel"></i> Excel (.xlsx)</a></li><li><a class="dropdown-item" href="<?= e(url('products/export', ['format' => 'csv'])) ?>"><i class="fa-solid fa-file-csv"></i> CSV</a></li></ul></div>
    <?php endif; ?>
    <?php if (Auth::can('products.manage')): ?><a href="<?= e(url('products/create')) ?>" class="btn btn-primary"><i class="fa-solid fa-plus"></i> Add product</a><?php endif; ?>
  </div>
</div>
<div class="card">
  <div class="filter-chips">
    <a class="chip<?= !input('category_id') ? ' active' : '' ?>" href="<?= e(query_with(['category_id' => null, 'page' => null])) ?>">All</a>
    <?php foreach ($tree as $cid => $cat): ?><a class="chip<?= (int)input('category_id') === $cid ? ' active' : '' ?>" href="<?= e(query_with(['category_id' => $cid, 'page' => null])) ?>"><?= e($cat['name']) ?></a><?php endforeach; ?>
  </div>
  <form method="get" class="filters">
    <?php if (!config('pretty_urls', true)): ?><input type="hidden" name="r" value="products"><?php endif; ?>
    <div class="f-search"><label>Search</label><input type="search" name="q" value="<?= e(input('q', '')) ?>" class="form-control form-control-sm" placeholder="Name, SKU, brand, HSN"></div>
    <div class="f-item"><label>Category</label><select name="category_id" class="form-select form-select-sm" data-search><?= options($catOptions, input('category_id'), 'All categories') ?></select></div>
    <div class="f-item"><label>Brand</label><select name="brand" class="form-select form-select-sm"><?= options(array_combine($brands, $brands) ?: [], input('brand'), 'All brands') ?></select></div>
    <div class="f-item"><label>Status</label><select name="status" class="form-select form-select-sm"><?= options(lists('product_status'), input('status'), 'Active & inactive') ?></select></div>
    <div class="f-item"><label>Stock</label><select name="stock" class="form-select form-select-sm"><?= options(['low' => 'Low stock', 'out' => 'Out of stock'], input('stock'), 'Any') ?></select></div>
    <div class="d-flex gap-2 ms-auto"><a href="<?= e(url('products')) ?>" class="btn btn-sm btn-light">Reset</a><button class="btn btn-sm btn-primary" type="submit">Apply</button></div>
  </form>
  <?php if (!$page['rows']): ?>
    <?= empty_state('No products found', 'Add equipment one by one or import your price list.', 'fa-solid fa-dumbbell', Auth::can('products.manage') ? '<a href="' . e(url('products/create')) . '" class="btn btn-sm btn-primary">Add product</a>' : '') ?>
  <?php else: ?>
  <div class="table-responsive">
    <table class="table table-hover table-stack align-middle">
      <thead><tr><th>Product</th><th>Category</th><th class="num"><a href="<?= e(query_with(['sort' => 'price', 'dir' => input('dir') === 'desc' ? 'asc' : 'desc'])) ?>">Price</a></th><th class="num">GST</th><th class="num"><a href="<?= e(query_with(['sort' => 'stock', 'dir' => input('dir') === 'desc' ? 'asc' : 'desc'])) ?>">Available</a></th><th>Status</th></tr></thead>
      <tbody>
      <?php foreach ($page['rows'] as $p):
          $avail = (int)$p['on_hand'] - (int)$p['reserved'];
          $low = (int)$p['min_stock'] > 0 && $avail <= (int)$p['min_stock']; ?>
        <tr data-href="<?= e(url('products/view', ['id' => $p['id']])) ?>" class="cursor-pointer">
          <td data-label="Product">
            <div class="d-flex align-items-center gap-3">
              <?php if ($p['image']): ?><img src="<?= e(public_upload_url($p['image'])) ?>" alt="" class="product-thumb" loading="lazy"><?php else: ?><span class="product-thumb"><i class="fa-solid fa-dumbbell"></i></span><?php endif; ?>
              <div class="min-w-0"><a class="cell-title" href="<?= e(url('products/view', ['id' => $p['id']])) ?>"><?= e($p['name']) ?></a><span class="cell-sub"><?= e($p['sku']) ?><?= $p['brand'] ? ' · ' . e($p['brand']) : '' ?><?= (int)$p['installation_required'] ? ' · Installation' : '' ?></span></div>
            </div>
          </td>
          <td data-label="Category"><?= e($p['category'] ?? '—') ?><span class="cell-sub"><?= e($p['subcategory'] ?? '') ?></span></td>
          <td data-label="Price" class="num"><strong><?= e(inr($p['selling_price'])) ?></strong><?php if ((float)$p['mrp'] > (float)$p['selling_price']): ?><span class="cell-sub text-decoration-line-through"><?= e(inr($p['mrp'])) ?></span><?php endif; ?></td>
          <td data-label="GST" class="num"><?= e(rtrim(rtrim(number_format((float)$p['gst_rate'], 2), '0'), '.')) ?>%</td>
          <td data-label="Available" class="num"><span class="stock-pill <?= $low ? 'stock-low' : '' ?>"><?= num($avail) ?></span><span class="cell-sub"><?= num($p['on_hand']) ?> on hand<?= (int)$p['reserved'] ? ' · ' . num($p['reserved']) . ' reserved' : '' ?></span></td>
          <td data-label="Status"><?= badge('product_status', $p['status']) ?><?= $low ? ' <span class="badge-soft tone-danger">Low</span>' : '' ?></td>
        </tr>
      <?php endforeach; ?>
      </tbody>
    </table>
  </div>
  <?php partial('pagination', ['p' => $page]); ?>
  <?php endif; ?>
</div>
