<?php $canManage = Auth::can('products.manage'); $emptyCount = count(array_filter($rows, fn($r) => (int)$r['products'] === 0)); ?>
<div class="page-head">
  <div><div class="crumbs"><a href="<?= e(url('products')) ?>">Products</a><i class="fa-solid fa-chevron-right"></i>Categories</div>
  <h1 class="page-title">Product categories</h1><p class="page-sub">Two levels: category and subcategory. Add as many as you need.</p></div>
  <?php if ($canManage && $emptyCount): ?>
  <div class="page-actions"><button class="btn btn-light" data-post="<?= e(url('products/category-bulk-delete')) ?>" data-params='{"mode":"empty"}' data-confirm="Delete all <?= (int)$emptyCount ?> categories that have no products? Categories with products are kept. This cannot be undone." data-confirm-title="Delete empty categories" data-confirm-text="Delete <?= (int)$emptyCount ?>" data-danger><i class="fa-solid fa-broom"></i> Delete empty categories (<?= (int)$emptyCount ?>)</button></div>
  <?php endif; ?>
</div>
<div class="row g-4">
  <div class="col-lg-8">
    <div class="card" data-bulk-scope>
      <?php if ($canManage): ?>
      <form class="bulk-bar" method="post" action="<?= e(url('products/category-bulk-delete')) ?>" data-ajax data-confirm="Delete the selected categories? Any that still have products are kept. This cannot be undone." data-confirm-title="Delete categories" data-confirm-text="Delete" data-danger>
        <?= csrf_field() ?><input type="hidden" name="ids" value="">
        <strong><span data-bulk-count>0</span> selected</strong>
        <button class="btn btn-sm btn-danger" type="submit"><i class="fa-solid fa-trash"></i> Delete selected</button>
        <span class="small text-body-secondary">Ticking a category also ticks its subcategories.</span>
      </form>
      <?php endif; ?>
      <div class="table-responsive"><table class="table table-stack align-middle" id="catTable">
        <thead><tr><?php if ($canManage): ?><th class="col-check"><input type="checkbox" class="form-check-input" data-check-all aria-label="Select all categories"></th><?php endif; ?><th>Name</th><th>Level</th><th class="num">Products</th><th>Status</th><th class="col-actions"></th></tr></thead>
        <tbody>
        <?php
        $byParent = [];
        foreach ($rows as $r) { $byParent[$r['parent_id'] ?? 0][] = $r; }
        foreach ($byParent[0] ?? [] as $parent):
            foreach (array_merge([$parent], $byParent[$parent['id']] ?? []) as $r): $isChild = $r['parent_id'] !== null; ?>
          <tr>
            <?php if ($canManage): ?><td class="col-check"><input type="checkbox" class="form-check-input" data-row-check value="<?= (int)$r['id'] ?>" data-parent="<?= (int)($r['parent_id'] ?? 0) ?>" aria-label="Select <?= e($r['name']) ?>"></td><?php endif; ?>
            <td data-label="Name"><?= $isChild ? '<span class="text-body-secondary ms-3 me-1">└</span>' : '' ?><strong class="<?= $isChild ? 'fw-500' : '' ?>"><?= e($r['name']) ?></strong></td>
            <td data-label="Level"><?= $isChild ? 'Subcategory' : 'Category' ?></td>
            <td data-label="Products" class="num"><a href="<?= e(url('products', ['category_id' => $r['id']])) ?>"><?= num($r['products']) ?></a></td>
            <td data-label="Status"><?= badge('active', (string)$r['is_active']) ?></td>
            <td class="col-actions"><?php if ($canManage): ?>
              <button class="icon-btn" onclick='catEdit(<?= e(json_encode(['id' => $r['id'], 'name' => $r['name'], 'parent_id' => $r['parent_id'], 'sort_order' => $r['sort_order'], 'is_active' => $r['is_active'], 'description' => $r['description']])) ?>)' title="Edit"><i class="fa-solid fa-pen"></i></button>
              <button class="icon-btn danger" data-post="<?= e(url('products/category-delete')) ?>" data-params='<?= e(json_encode(['id' => $r['id']])) ?>' data-confirm="Delete “<?= e($r['name']) ?>”?" data-danger title="Delete"><i class="fa-solid fa-trash"></i></button>
            <?php endif; ?></td>
          </tr>
        <?php endforeach; endforeach; ?>
        </tbody>
      </table></div>
    </div>
  </div>
  <?php if (Auth::can('products.manage')): ?>
  <div class="col-lg-4">
    <form class="card sticky-side" method="post" action="<?= e(url('products/category-save')) ?>" data-ajax id="catForm">
      <?= csrf_field() ?><input type="hidden" name="id" value="">
      <div class="card-header"><h6 id="catTitle">Add category</h6></div>
      <div class="card-body">
        <div class="mb-3"><label class="form-label">Name <span class="req">*</span></label><input name="name" class="form-control" required maxlength="100"></div>
        <div class="mb-3"><label class="form-label">Parent</label><select name="parent_id" class="form-select"><?= options($parents, null, 'None (top-level category)') ?></select></div>
        <div class="mb-3"><label class="form-label">Description</label><input name="description" class="form-control" maxlength="255"></div>
        <div class="row g-3 mb-3"><div class="col-6"><label class="form-label">Sort order</label><input name="sort_order" type="number" class="form-control" value="0"></div>
        <div class="col-6 d-flex align-items-end"><div class="form-check"><input class="form-check-input" type="checkbox" name="is_active" value="1" id="catActive" checked><label class="form-check-label" for="catActive">Active</label></div></div></div>
        <div class="d-flex gap-2"><button class="btn btn-primary flex-fill" type="submit">Save</button><button class="btn btn-light" type="reset" onclick="document.getElementById('catTitle').textContent='Add category';">Clear</button></div>
      </div>
    </form>
  </div>
  <?php endif; ?>
</div>
<script>
// Ticking a category ticks (or clears) its subcategories; app.js then updates the bulk bar.
document.getElementById('catTable')?.addEventListener('change', function (e) {
  var t = e.target;
  if (!t.matches('input[data-row-check][data-parent="0"]')) return;
  this.querySelectorAll('input[data-row-check][data-parent="' + t.value + '"]').forEach(function (c) { c.checked = t.checked; });
});
function catEdit(c) {
  var f = document.getElementById('catForm');
  f.id.value = c.id; f.name.value = c.name; f.parent_id.value = c.parent_id || ''; f.sort_order.value = c.sort_order; f.description.value = c.description || '';
  f.is_active.checked = c.is_active == 1; document.getElementById('catTitle').textContent = 'Edit ' + c.name; f.name.focus();
}
</script>
