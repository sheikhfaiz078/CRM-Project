<?php $id = (int)$sr['id']; $open = !in_array($sr['status'], ['completed', 'cancelled'], true); ?>
<div class="page-head">
  <div><div class="crumbs"><a href="<?= e(url('services')) ?>">Service</a><i class="fa-solid fa-chevron-right"></i><?= e($sr['request_number']) ?></div>
  <h1 class="page-title"><?= e($sr['request_number']) ?> <?= badge('service_status', $sr['status']) ?> <?= badge('task_priority', $sr['priority']) ?></h1>
  <p class="page-sub"><a href="<?= e(url('customers/view', ['id' => $sr['customer_id']])) ?>"><?= e($sr['customer']) ?></a> · <?= e($sr['mobile']) ?> · <?= e(lists('service_type')[$sr['request_type']]) ?> · opened <?= e(fdatetime($sr['created_at'])) ?> by <?= e($sr['creator'] ?? '—') ?></p></div>
  <div class="page-actions">
    <a class="btn btn-light" href="tel:<?= e($sr['mobile']) ?>"><i class="fa-solid fa-phone"></i> Call</a>
    <?php if (Auth::can('services.manage')): ?><button class="btn btn-light" data-modal="<?= e(url('services/request-form', ['id' => $id, 'customer_id' => $sr['customer_id']])) ?>" data-modal-size="lg"><i class="fa-solid fa-pen"></i> Edit</button><?php endif; ?>
  </div>
</div>
<div class="row g-4">
  <div class="col-xl-8">
    <div class="card mb-4"><div class="card-header"><h6>Problem</h6></div><div class="card-body"><p class="text-ink mb-0"><?= nl2br_e($sr['description']) ?></p>
      <?php if ($sr['resolution_notes']): ?><hr class="hr-soft"><h6 class="small-caps">Resolution</h6><p class="mb-0"><?= nl2br_e($sr['resolution_notes']) ?></p><?php endif; ?></div></div>
    <?php if ($open && Auth::can('services.manage')): ?>
    <form class="card mb-4" method="post" action="<?= e(url('services/request-status')) ?>" data-ajax>
      <?= csrf_field() ?><input type="hidden" name="id" value="<?= $id ?>">
      <div class="card-header"><h6>Update progress</h6></div>
      <div class="card-body"><div class="row g-3">
        <div class="col-md-4"><label class="form-label">Status</label><select name="status" class="form-select"><?= options(lists('service_status'), $sr['status']) ?></select></div>
        <div class="col-md-8"><label class="form-label">Work done / resolution notes</label><textarea name="resolution_notes" class="form-control" rows="2" placeholder="Required to complete"></textarea></div>
      </div></div>
      <div class="card-footer text-end"><button class="btn btn-primary btn-sm" type="submit">Update</button></div>
    </form>
    <?php endif; ?>
    <div class="card"><div class="card-header"><h6>Photos &amp; documents</h6></div><div class="card-body"><?php partial('attachments', ['entityType' => 'service', 'entityId' => $id, 'attachments' => $attachments, 'canUpload' => Auth::can('services.manage')]); ?></div></div>
  </div>
  <div class="col-xl-4">
    <div class="card mb-4"><div class="card-header"><h6>Details</h6></div><div class="card-body">
      <dl class="dl-grid">
        <div><dt>Equipment</dt><dd><?= e($sr['product'] ?? '—') ?></dd></div>
        <div><dt>Serial no.</dt><dd><?= e($sr['serial_no'] ?? '—') ?></dd></div>
        <div><dt>Order</dt><dd><?= $sr['order_id'] ? '<a href="' . e(url('orders/view', ['id' => $sr['order_id']])) . '">' . e($sr['order_number']) . '</a>' : '—' ?></dd></div>
        <div><dt>Warranty</dt><dd><?= $sr['under_warranty'] ? '<span class="text-success">Covered</span>' : 'Chargeable · ' . e(inr($sr['service_charge'])) ?></dd></div>
        <div><dt>Assigned to</dt><dd><?= e($sr['assignee'] ?? '—') ?></dd></div>
        <div><dt>Team / technician</dt><dd><?= e($sr['team'] ?? $sr['technician_name'] ?? '—') ?></dd></div>
        <div><dt>Visit date</dt><dd><?= e(fdate($sr['scheduled_date'])) ?></dd></div>
        <div><dt>Completed</dt><dd><?= e(fdatetime($sr['completed_at'])) ?></dd></div>
      </dl>
      <?php if ($sr['site_address']): ?><p class="small mt-3 mb-0"><strong class="text-ink">Site:</strong> <?= nl2br_e($sr['site_address']) ?></p><?php endif; ?>
    </div></div>
    <div class="card"><div class="card-header"><h6>History</h6></div><div class="card-body">
      <?php if (!$history): ?><p class="small text-body-secondary mb-0">No updates yet.</p><?php else: ?>
      <ul class="timeline"><?php foreach ($history as $h): ?><li><span class="tl-icon"><i class="fa-solid fa-screwdriver-wrench"></i></span><div class="tl-body small"><?= e($h['description']) ?></div><div class="tl-meta"><?= e($h['user_name'] ?? 'System') ?> · <?= e(fdatetime($h['created_at'])) ?></div></li><?php endforeach; ?></ul>
      <?php endif; ?>
    </div></div>
  </div>
</div>
