<div class="page-head">
  <div><h1 class="page-title">Settings</h1><p class="page-sub"><?= e(SettingsController::SECTIONS[$section][0]) ?></p></div>
</div>
<div class="row g-4">
  <div class="col-lg-3">
    <div class="list-group settings-nav sticky-side">
      <?php foreach (SettingsController::SECTIONS as $key => [$label, $icon, $perm]): if (!Auth::can($perm)) continue; ?>
        <a href="<?= e(url('settings/' . $key)) ?>" class="list-group-item<?= $section === $key ? ' active' : '' ?>"><i class="<?= e($icon) ?>"></i><?= e($label) ?></a>
      <?php endforeach; ?>
      <?php if (Auth::can('users.manage')): ?><a href="<?= e(url('team')) ?>" class="list-group-item"><i class="fa-solid fa-users"></i>Users &amp; employees</a><?php endif; ?>
      <?php if (Auth::can('products.manage')): ?><a href="<?= e(url('products/categories')) ?>" class="list-group-item"><i class="fa-solid fa-sitemap"></i>Product categories</a><?php endif; ?>
      <?php if (Auth::can('inventory.warehouses')): ?><a href="<?= e(url('inventory/warehouses')) ?>" class="list-group-item"><i class="fa-solid fa-warehouse"></i>Warehouses</a><?php endif; ?>
    </div>
  </div>
  <div class="col-lg-9">
