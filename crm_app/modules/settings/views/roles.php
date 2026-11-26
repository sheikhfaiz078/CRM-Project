<?php
include __DIR__ . '/_nav.php';
$byModule = [];
foreach ($perms as $p) { $byModule[$p['module']][] = $p; }
?>
<div class="card mb-4">
  <div class="card-header"><h6>Roles</h6><span class="sub">Permissions are enforced on every page and API call, not just hidden in menus</span></div>
  <div class="table-responsive"><table class="table align-middle">
    <thead><tr><th>Role</th><th>Description</th><th class="num">Users</th><th class="num">Permissions</th></tr></thead>
    <tbody><?php foreach ($roles as $r): ?><tr><td><strong><?= e($r['name']) ?></strong><?= $r['is_system'] ? ' <span class="badge-soft tone-muted">System</span>' : '' ?></td><td class="small"><?= e($r['description'] ?? '') ?></td><td class="num"><?= num($r['users']) ?></td>
      <td class="num"><?= $r['slug'] === 'super_admin' ? 'All' : num(count(array_filter(array_keys($matrix), fn($k) => str_starts_with($k, $r['id'] . ':')))) ?></td></tr><?php endforeach; ?></tbody>
  </table></div>
  <form class="card-footer d-flex gap-2 flex-wrap align-items-end" method="post" action="<?= e(url('settings/role-create')) ?>" data-ajax>
    <?= csrf_field() ?>
    <div><label class="form-label">New role</label><input name="name" class="form-control form-control-sm" required placeholder="e.g. Telecaller"></div>
    <div><label class="form-label">Copy permissions from</label><select name="copy_from" class="form-select form-select-sm"><?= options(array_column($roles, 'name', 'id'), null, 'Start empty') ?></select></div>
    <div class="flex-grow-1"><label class="form-label">Description</label><input name="description" class="form-control form-control-sm"></div>
    <button class="btn btn-sm btn-primary" type="submit">Create role</button>
  </form>
</div>
<?php foreach ($roles as $r): if ($r['slug'] === 'super_admin') continue; ?>
<form class="card mb-4" method="post" action="<?= e(url('settings/role-save')) ?>" data-ajax>
  <?= csrf_field() ?><input type="hidden" name="role_id" value="<?= (int)$r['id'] ?>">
  <div class="card-header"><h6><?= e($r['name']) ?></h6><button class="btn btn-sm btn-primary" type="submit">Save <?= e($r['name']) ?></button></div>
  <div class="card-body"><div class="row g-3">
    <?php foreach ($byModule as $module => $items): ?>
    <div class="col-md-4 col-sm-6">
      <div class="small-caps mb-2"><?= e(ucfirst($module)) ?></div>
      <?php foreach ($items as $p): $id = 'p' . $r['id'] . '_' . $p['id']; ?>
        <div class="form-check"><input class="form-check-input" type="checkbox" name="perms[]" value="<?= (int)$p['id'] ?>" id="<?= $id ?>"<?= checked(isset($matrix[$r['id'] . ':' . $p['id']])) ?>><label class="form-check-label small" for="<?= $id ?>"><?= e($p['label']) ?></label></div>
      <?php endforeach; ?>
    </div>
    <?php endforeach; ?>
  </div></div>
</form>
<?php endforeach; ?>
</div></div>
