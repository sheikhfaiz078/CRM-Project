<?php $id = (int)$s['id']; $cost = Auth::can('products.view_cost'); ?>
<div class="page-head">
  <div><div class="crumbs"><a href="<?= e(url('suppliers')) ?>">Suppliers</a><i class="fa-solid fa-chevron-right"></i><?= e($s['name']) ?></div>
  <h1 class="page-title"><?= e($s['name']) ?> <?= badge('active', (string)$s['is_active']) ?></h1>
  <p class="page-sub"><?= e(implode(' · ', array_filter([$s['company'], $s['contact_person'], $s['phone'], $s['email']]))) ?></p></div>
  <div class="page-actions"><?php if (Auth::can('suppliers.manage')): ?>
    <button class="btn btn-light" data-modal="<?= e(url('suppliers/link-form', ['supplier_id' => $id])) ?>"><i class="fa-solid fa-link"></i> Link product</button>
    <?php if (Auth::can('inventory.adjust')): ?><button class="btn btn-light" data-modal="<?= e(url('inventory/adjust-form')) ?>"><i class="fa-solid fa-truck-ramp-box"></i> Record purchase</button><?php endif; ?>
    <button class="btn btn-primary" data-modal="<?= e(url('suppliers/form', ['id' => $id])) ?>" data-modal-size="lg"><i class="fa-solid fa-pen"></i> Edit</button>
    <button class="btn btn-outline-danger" data-post="<?= e(url('suppliers/delete')) ?>" data-params='<?= e(json_encode(['id' => $id])) ?>' data-confirm="Delete this supplier? Suppliers with purchase history are deactivated instead." data-danger><i class="fa-solid fa-trash"></i></button>
  <?php endif; ?></div>
</div>
<div class="row g-4">
  <div class="col-xl-8">
    <div class="card mb-4">
      <div class="card-header"><h6>Products supplied</h6></div>
      <?php if (!$products): ?><?= empty_state('No products linked', 'Link the products this supplier provides, with cost and lead time.', 'fa-solid fa-dumbbell') ?><?php else: ?>
      <div class="table-responsive"><table class="table table-stack align-middle">
        <thead><tr><th>Product</th><th>Supplier SKU</th><?php if ($cost): ?><th class="num">Cost</th><?php endif; ?><th class="num">Selling price</th><th class="num">Lead time</th><th class="num">On hand</th><th class="col-actions"></th></tr></thead>
        <tbody><?php foreach ($products as $p): ?><tr>
          <td data-label="Product"><a class="cell-title" href="<?= e(url('products/view', ['id' => $p['product_id']])) ?>"><?= e($p['name']) ?></a><span class="cell-sub"><?= e($p['sku']) ?><?= $p['is_preferred'] ? ' · Preferred' : '' ?></span></td>
          <td data-label="Supplier SKU"><?= e($p['supplier_sku'] ?? '—') ?></td>
          <?php if ($cost): ?><td data-label="Cost" class="num"><?= e(inr($p['cost_price'])) ?></td><?php endif; ?>
          <td data-label="Selling" class="num"><?= e(inr($p['selling_price'])) ?></td><td data-label="Lead time" class="num"><?= $p['lead_time_days'] ? (int)$p['lead_time_days'] . ' d' : '—' ?></td><td data-label="On hand" class="num"><?= num($p['on_hand']) ?></td>
          <td class="col-actions"><?php if (Auth::can('suppliers.manage')): ?><button class="icon-btn danger" data-post="<?= e(url('suppliers/link-delete')) ?>" data-params='<?= e(json_encode(['id' => $p['id']])) ?>' data-confirm="Remove this product link?" title="Unlink"><i class="fa-solid fa-link-slash"></i></button><?php endif; ?></td>
        </tr><?php endforeach; ?></tbody>
      </table></div><?php endif; ?>
    </div>
    <div class="card">
      <div class="card-header"><h6>Purchase history</h6><a class="btn btn-sm btn-light" href="<?= e(url('inventory/movements', ['supplier_id' => $id])) ?>">All movements</a></div>
      <?php if (!$purchases): ?><?= empty_state('No purchases recorded', 'Use Inventory → Stock in with this supplier.', 'fa-solid fa-truck-ramp-box') ?><?php else: ?>
      <div class="table-responsive"><table class="table table-stack">
        <thead><tr><th>Date</th><th>Product</th><th>Warehouse</th><th class="num">Qty</th><?php if ($cost): ?><th class="num">Unit cost</th><?php endif; ?><th>Bill no.</th><th>By</th></tr></thead>
        <tbody><?php foreach ($purchases as $m): ?><tr><td data-label="Date"><?= e(fdate($m['created_at'])) ?></td><td data-label="Product"><?= e($m['name']) ?><span class="cell-sub"><?= e($m['sku']) ?></span></td><td data-label="Warehouse"><?= e($m['warehouse']) ?></td><td data-label="Qty" class="num"><?= num($m['qty']) ?></td><?php if ($cost): ?><td data-label="Cost" class="num"><?= $m['unit_cost'] !== null ? e(inr($m['unit_cost'])) : '—' ?></td><?php endif; ?><td data-label="Bill"><?= e($m['reference_no'] ?? '—') ?></td><td data-label="By"><?= e($m['user_name'] ?? '') ?></td></tr><?php endforeach; ?></tbody>
      </table></div><?php endif; ?>
    </div>
  </div>
  <div class="col-xl-4">
    <div class="card mb-4"><div class="card-header"><h6>Details</h6></div><div class="card-body">
      <dl class="dl-grid">
        <div><dt>GSTIN</dt><dd><?= e($s['gstin'] ?? '—') ?></dd></div>
        <div><dt>Location</dt><dd><?= e(trim(($s['city'] ?? '') . ' ' . ($s['state'] ?? ''))) ?: '—' ?></dd></div>
      </dl>
      <?php if ($s['address']): ?><p class="small mt-3 mb-0"><?= nl2br_e($s['address']) ?></p><?php endif; ?>
      <?php if ($s['purchase_terms']): ?><hr class="hr-soft"><h6 class="small-caps">Purchase terms</h6><p class="small mb-0"><?= nl2br_e($s['purchase_terms']) ?></p><?php endif; ?>
      <?php if ($s['notes']): ?><hr class="hr-soft"><h6 class="small-caps">Notes</h6><p class="small mb-0"><?= nl2br_e($s['notes']) ?></p><?php endif; ?>
    </div></div>
    <div class="card"><div class="card-header"><h6>Documents</h6></div><div class="card-body"><?php partial('attachments', ['entityType' => 'supplier', 'entityId' => $id, 'attachments' => $attachments, 'canUpload' => Auth::can('suppliers.manage')]); ?></div></div>
  </div>
</div>
