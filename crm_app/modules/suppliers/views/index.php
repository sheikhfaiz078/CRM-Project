<div class="page-head">
  <div><h1 class="page-title">Suppliers</h1><p class="page-sub">Manufacturers and distributors you buy equipment from.</p></div>
  <div class="page-actions"><?php if (Auth::can('suppliers.manage')): ?><button class="btn btn-primary" data-modal="<?= e(url('suppliers/form')) ?>" data-modal-size="lg"><i class="fa-solid fa-plus"></i> Add supplier</button><?php endif; ?></div>
</div>
<div class="card">
  <form method="get" class="filters">
    <?php if (!config('pretty_urls', true)): ?><input type="hidden" name="r" value="suppliers"><?php endif; ?>
    <div class="f-search"><label>Search</label><input type="search" name="q" value="<?= e(input('q', '')) ?>" class="form-control form-control-sm" placeholder="Name, contact, phone, GSTIN"></div>
    <div class="f-item"><label>Show</label><select name="active" class="form-select form-select-sm" data-autosubmit><?= options(['all' => 'Active and inactive'], input('active'), 'Active only') ?></select></div>
  </form>
  <?php if (!$page['rows']): ?><?= empty_state('No suppliers yet', 'Add the brands and distributors you purchase from.', 'fa-solid fa-truck-field') ?><?php else: ?>
  <div class="table-responsive"><table class="table table-hover table-stack align-middle">
    <thead><tr><th>Supplier</th><th>Contact</th><th>Location</th><th>GSTIN</th><th class="num">Products</th><th>Last purchase</th><th>Status</th></tr></thead>
    <tbody><?php foreach ($page['rows'] as $s): ?>
      <tr data-href="<?= e(url('suppliers/view', ['id' => $s['id']])) ?>" class="cursor-pointer">
        <td data-label="Supplier"><a class="cell-title" href="<?= e(url('suppliers/view', ['id' => $s['id']])) ?>"><?= e($s['name']) ?></a><span class="cell-sub"><?= e($s['company'] ?? '') ?></span></td>
        <td data-label="Contact"><?= e($s['contact_person'] ?? '—') ?><span class="cell-sub"><?= e(trim(($s['phone'] ?? '') . ' ' . ($s['email'] ?? ''))) ?></span></td>
        <td data-label="Location"><?= e(trim(($s['city'] ?? '') . ' ' . ($s['state'] ?? ''))) ?: '—' ?></td>
        <td data-label="GSTIN"><?= e($s['gstin'] ?? '—') ?></td>
        <td data-label="Products" class="num"><?= num($s['products']) ?></td>
        <td data-label="Last purchase"><?= e(fdate($s['last_purchase'])) ?></td>
        <td data-label="Status"><?= badge('active', (string)$s['is_active']) ?></td>
      </tr>
    <?php endforeach; ?></tbody>
  </table></div>
  <?php partial('pagination', ['p' => $page]); ?>
  <?php endif; ?>
</div>
