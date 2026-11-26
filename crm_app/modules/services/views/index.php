<?php
$tabs = ['requests' => 'Service requests', 'deliveries' => 'Deliveries', 'installations' => 'Installations', 'teams' => 'Teams'];
$statusList = ['requests' => 'service_status', 'deliveries' => 'delivery_status', 'installations' => 'install_status'][$tab] ?? null;
?>
<div class="page-head">
  <div><h1 class="page-title">Service &amp; installation</h1><p class="page-sub">Delivery schedules, installation jobs with customer sign-off, and after-sales service history.</p></div>
  <div class="page-actions"><?php if (Auth::can('services.manage')): ?><button class="btn btn-primary" data-modal="<?= e(url('services/request-form')) ?>" data-modal-size="lg"><i class="fa-solid fa-plus"></i> New service request</button><?php endif; ?></div>
</div>
<section class="kpi-grid section-gap">
  <a class="kpi tone-info" href="<?= e(url('services', ['tab' => 'requests', 'status' => 'new'])) ?>"><div class="kpi-label"><i class="fa-solid fa-inbox"></i>New requests</div><div class="kpi-value"><?= num($counts['requests_new']) ?></div><div class="kpi-hint"><?= num($counts['requests_open']) ?> open in total</div></a>
  <a class="kpi" href="<?= e(url('services', ['tab' => 'deliveries'])) ?>"><div class="kpi-label"><i class="fa-solid fa-truck"></i>Deliveries open</div><div class="kpi-value"><?= num($counts['deliveries_open']) ?></div><div class="kpi-hint"><?= num($counts['deliveries_today']) ?> scheduled today</div></a>
  <a class="kpi tone-warning" href="<?= e(url('services', ['tab' => 'installations'])) ?>"><div class="kpi-label"><i class="fa-solid fa-screwdriver-wrench"></i>Installations open</div><div class="kpi-value"><?= num($counts['installs_open']) ?></div></a>
</section>
<div class="card">
  <div class="card-header pb-0 border-0">
    <ul class="nav nav-tabs-line w-100"><?php foreach ($tabs as $k => $label): ?><li class="nav-item"><a class="nav-link<?= $tab === $k ? ' active' : '' ?>" href="<?= e(url('services', ['tab' => $k])) ?>"><?= e($label) ?></a></li><?php endforeach; ?></ul>
  </div>
  <?php if ($tab !== 'teams'): ?>
  <form method="get" class="filters">
    <?php if (!config('pretty_urls', true)): ?><input type="hidden" name="r" value="services"><?php endif; ?>
    <input type="hidden" name="tab" value="<?= e($tab) ?>">
    <div class="f-search"><label>Search</label><input type="search" name="q" value="<?= e(input('q', '')) ?>" class="form-control form-control-sm" placeholder="Number, customer, order"></div>
    <div class="f-item"><label>Status</label><select name="status" class="form-select form-select-sm" data-autosubmit><?= options(['all' => 'All statuses'] + lists($statusList), input('status'), 'Open only') ?></select></div>
    <?php if ($tab === 'requests'): ?><div class="f-item"><label>Assigned</label><select name="mine" class="form-select form-select-sm" data-autosubmit><?= options(['1' => 'Assigned to me'], input('mine'), 'Anyone') ?></select></div><?php endif; ?>
  </form>
  <?php endif; ?>

  <?php if ($tab === 'teams'): ?>
  <div class="row g-0">
    <div class="col-lg-8 border-end">
      <?php if (!$teams): ?><?= empty_state('No teams yet', 'Add your delivery crews, installation teams and service technicians.', 'fa-solid fa-people-carry-box') ?><?php else: ?>
      <div class="table-responsive"><table class="table table-stack">
        <thead><tr><th>Team</th><th>Type</th><th>Contact</th><th>Members</th><th>Status</th><th class="col-actions"></th></tr></thead>
        <tbody><?php foreach ($teams as $t): ?><tr><td data-label="Team"><strong><?= e($t['name']) ?></strong></td><td data-label="Type"><?= e(ucfirst($t['team_type'])) ?></td><td data-label="Contact"><?= e(trim(($t['contact_person'] ?? '') . ' ' . ($t['phone'] ?? ''))) ?: '—' ?></td><td data-label="Members"><?= e($t['members'] ?? '') ?></td><td data-label="Status"><?= badge('active', (string)$t['is_active']) ?></td>
          <td class="col-actions"><?php if (Auth::can('services.manage')): ?><button class="icon-btn" onclick='teamEdit(<?= e(json_encode($t)) ?>)' title="Edit"><i class="fa-solid fa-pen"></i></button><?php endif; ?></td></tr><?php endforeach; ?></tbody>
      </table></div><?php endif; ?>
    </div>
    <?php if (Auth::can('services.manage')): ?>
    <div class="col-lg-4">
      <form class="card-body" method="post" action="<?= e(url('services/team-save')) ?>" data-ajax id="teamForm">
        <?= csrf_field() ?><input type="hidden" name="id" value="">
        <h6 class="mb-3" id="teamTitle">Add team</h6>
        <div class="mb-2"><label class="form-label">Name</label><input name="name" class="form-control" required></div>
        <div class="mb-2"><label class="form-label">Type</label><select name="team_type" class="form-select"><option value="delivery">Delivery</option><option value="installation">Installation</option><option value="service">Service</option></select></div>
        <div class="mb-2"><label class="form-label">Contact person</label><input name="contact_person" class="form-control"></div>
        <div class="mb-2"><label class="form-label">Phone</label><input name="phone" class="form-control"></div>
        <div class="mb-2"><label class="form-label">Members</label><input name="members" class="form-control" placeholder="Names, comma separated"></div>
        <div class="form-check mb-3"><input class="form-check-input" type="checkbox" name="is_active" value="1" id="tmAct" checked><label class="form-check-label" for="tmAct">Active</label></div>
        <button class="btn btn-primary w-100" type="submit">Save team</button>
      </form>
    </div>
    <?php endif; ?>
  </div>
  <script>function teamEdit(t) { var f = document.getElementById('teamForm'); ['id', 'name', 'team_type', 'contact_person', 'phone', 'members'].forEach(function (k) { f[k].value = t[k] || ''; }); f.is_active.checked = t.is_active == 1; document.getElementById('teamTitle').textContent = 'Edit ' + t.name; }</script>

  <?php elseif (!$page['rows']): ?>
    <?= empty_state('Nothing here', $tab === 'requests' ? 'Open a service request from a customer profile or with the button above.' : 'Schedule deliveries and installations from an order.', 'fa-solid fa-screwdriver-wrench') ?>
  <?php elseif ($tab === 'requests'): ?>
  <div class="table-responsive"><table class="table table-hover table-stack align-middle">
    <thead><tr><th>Request</th><th>Customer</th><th>Type</th><th>Product</th><th>Priority</th><th>Assigned</th><th>Scheduled</th><th>Status</th></tr></thead>
    <tbody><?php foreach ($page['rows'] as $r): ?>
      <tr data-href="<?= e(url('services/request', ['id' => $r['id']])) ?>" class="cursor-pointer">
        <td data-label="Request"><a class="cell-title" href="<?= e(url('services/request', ['id' => $r['id']])) ?>"><?= e($r['request_number']) ?></a><span class="cell-sub"><?= e(str_limit($r['description'], 50)) ?></span></td>
        <td data-label="Customer"><?= e($r['customer']) ?><span class="cell-sub"><?= e($r['mobile']) ?></span></td>
        <td data-label="Type"><?= e(lists('service_type')[$r['request_type']]) ?><?= $r['under_warranty'] ? '<span class="cell-sub text-success">Under warranty</span>' : '' ?></td>
        <td data-label="Product"><?= e($r['product'] ?? '—') ?></td><td data-label="Priority"><?= badge('task_priority', $r['priority']) ?></td>
        <td data-label="Assigned"><?= e($r['assignee'] ?? $r['team'] ?? $r['technician_name'] ?? '—') ?></td><td data-label="Scheduled"><?= e(fdate($r['scheduled_date'])) ?></td>
        <td data-label="Status"><?= badge('service_status', $r['status']) ?></td>
      </tr><?php endforeach; ?></tbody>
  </table></div>
  <?php partial('pagination', ['p' => $page]); ?>
  <?php elseif ($tab === 'deliveries'): ?>
  <div class="table-responsive"><table class="table table-hover table-stack align-middle">
    <thead><tr><th>Order</th><th>Scheduled</th><th>Team / transporter</th><th>Vehicle / tracking</th><th>Status</th><th class="col-actions"></th></tr></thead>
    <tbody><?php foreach ($page['rows'] as $d): ?>
      <tr>
        <td data-label="Order"><a class="cell-title" href="<?= e(url('orders/view', ['id' => $d['order_id']])) ?>"><?= e($d['order_number']) ?></a><span class="cell-sub"><?= e($d['bill_name']) ?> · <?= e($d['contact_phone'] ?: $d['bill_phone']) ?></span></td>
        <td data-label="Scheduled"><span class="when <?= $d['scheduled_date'] && $d['scheduled_date'] < today() && !in_array($d['status'], ['delivered', 'cancelled'], true) ? 'overdue' : '' ?>"><?= e(fdate($d['scheduled_date'])) ?></span></td>
        <td data-label="Team"><?= e($d['team'] ?? $d['transporter'] ?? $d['delivery_person'] ?? '—') ?></td>
        <td data-label="Vehicle"><?= e(trim(($d['vehicle_no'] ?? '') . ' ' . ($d['tracking_no'] ?? ''))) ?: '—' ?></td>
        <td data-label="Status"><?= badge('delivery_status', $d['status']) ?></td>
        <td class="col-actions"><?php if (Auth::can('services.manage')): ?><button class="btn btn-xs btn-light" data-modal="<?= e(url('services/delivery-form', ['id' => $d['id']])) ?>" data-modal-size="lg">Update</button><?php endif; ?></td>
      </tr><?php endforeach; ?></tbody>
  </table></div>
  <?php partial('pagination', ['p' => $page]); ?>
  <?php else: ?>
  <div class="table-responsive"><table class="table table-hover table-stack align-middle">
    <thead><tr><th>Order</th><th>Customer</th><th>Scheduled</th><th>Team / technician</th><th>Acknowledged</th><th>Warranty from</th><th>Status</th><th class="col-actions"></th></tr></thead>
    <tbody><?php foreach ($page['rows'] as $i): ?>
      <tr>
        <td data-label="Order"><a class="cell-title" href="<?= e(url('orders/view', ['id' => $i['order_id']])) ?>"><?= e($i['order_number']) ?></a></td>
        <td data-label="Customer"><?= e($i['customer']) ?><span class="cell-sub"><?= e($i['mobile']) ?></span></td>
        <td data-label="Scheduled"><?= e(fdate($i['scheduled_date'])) ?></td>
        <td data-label="Team"><?= e($i['team'] ?? $i['technician_name'] ?? '—') ?></td>
        <td data-label="Acknowledged"><?= $i['customer_acknowledged'] ? '<i class="fa-solid fa-circle-check text-success"></i> ' . e($i['acknowledged_by']) : '—' ?></td>
        <td data-label="Warranty"><?= e(fdate($i['warranty_start_date'])) ?></td>
        <td data-label="Status"><?= badge('install_status', $i['status']) ?></td>
        <td class="col-actions"><?php if (Auth::can('services.manage')): ?><button class="btn btn-xs btn-light" data-modal="<?= e(url('services/installation-form', ['id' => $i['id']])) ?>" data-modal-size="lg">Update</button><?php endif; ?></td>
      </tr><?php endforeach; ?></tbody>
  </table></div>
  <?php partial('pagination', ['p' => $page]); ?>
  <?php endif; ?>
</div>
