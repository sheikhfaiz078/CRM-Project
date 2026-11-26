<div class="page-head">
  <div><div class="crumbs"><a href="<?= e(url('inventory')) ?>">Inventory</a><i class="fa-solid fa-chevron-right"></i>Warehouses</div><h1 class="page-title">Warehouses</h1><p class="page-sub">The default warehouse is used for new orders and opening stock.</p></div>
</div>
<div class="row g-4">
  <div class="col-lg-8"><div class="card">
    <div class="table-responsive"><table class="table table-stack align-middle">
      <thead><tr><th>Warehouse</th><th>Location</th><th class="num">Products in stock</th><th class="num">Units</th><th>Status</th><th class="col-actions"></th></tr></thead>
      <tbody><?php foreach ($rows as $w): ?><tr>
        <td data-label="Warehouse"><strong><?= e($w['name']) ?></strong> <?= $w['is_default'] ? '<span class="badge-soft tone-accent">Default</span>' : '' ?><span class="cell-sub"><?= e($w['code']) ?></span></td>
        <td data-label="Location"><?= e(trim(($w['city'] ?? '') . ' ' . ($w['state'] ?? ''))) ?: '—' ?></td>
        <td data-label="Products" class="num"><?= num($w['products']) ?></td><td data-label="Units" class="num"><?= num($w['units']) ?></td>
        <td data-label="Status"><?= badge('active', (string)$w['is_active']) ?></td>
        <td class="col-actions"><?php if (Auth::can('inventory.warehouses')): ?><button class="icon-btn" onclick='whEdit(<?= e(json_encode($w)) ?>)' title="Edit"><i class="fa-solid fa-pen"></i></button><?php endif; ?></td>
      </tr><?php endforeach; ?></tbody>
    </table></div>
  </div></div>
  <?php if (Auth::can('inventory.warehouses')): ?>
  <div class="col-lg-4">
    <form class="card sticky-side" method="post" action="<?= e(url('inventory/warehouse-save')) ?>" data-ajax id="whForm">
      <?= csrf_field() ?><input type="hidden" name="id" value="">
      <div class="card-header"><h6 id="whTitle">Add warehouse</h6></div>
      <div class="card-body">
        <div class="row g-3">
          <div class="col-8"><label class="form-label">Name <span class="req">*</span></label><input name="name" class="form-control" required maxlength="100"></div>
          <div class="col-4"><label class="form-label">Code <span class="req">*</span></label><input name="code" class="form-control text-uppercase" required maxlength="20"></div>
          <div class="col-12"><label class="form-label">Address</label><textarea name="address" class="form-control" rows="2"></textarea></div>
          <div class="col-6"><label class="form-label">City</label><input name="city" class="form-control"></div>
          <div class="col-6"><label class="form-label">State</label><input name="state" class="form-control"></div>
          <div class="col-6"><div class="form-check"><input class="form-check-input" type="checkbox" name="is_active" value="1" id="whAct" checked><label class="form-check-label" for="whAct">Active</label></div></div>
          <div class="col-6"><div class="form-check"><input class="form-check-input" type="checkbox" name="is_default" value="1" id="whDef"><label class="form-check-label" for="whDef">Default</label></div></div>
        </div>
        <div class="d-flex gap-2 mt-3"><button class="btn btn-primary flex-fill" type="submit">Save</button><button class="btn btn-light" type="reset" onclick="document.getElementById('whTitle').textContent='Add warehouse'">Clear</button></div>
      </div>
    </form>
  </div>
  <?php endif; ?>
</div>
<script>
function whEdit(w) {
  var f = document.getElementById('whForm');
  ['id', 'name', 'code', 'address', 'city', 'state'].forEach(function (k) { f[k].value = w[k] || ''; });
  f.is_active.checked = w.is_active == 1; f.is_default.checked = w.is_default == 1;
  document.getElementById('whTitle').textContent = 'Edit ' + w.name; f.name.focus();
}
</script>
