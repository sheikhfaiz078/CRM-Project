<?php
$id = (int)$c['id'];
$fmtAddr = fn(array $a) => implode(', ', array_filter([$a['line1'], $a['line2'], $a['city'], $a['state'], $a['pincode'], $a['country'] !== 'India' ? $a['country'] : null]));
?>
<div class="page-head">
  <div class="profile-head">
    <?= avatar($c['name'], 'lg') ?>
    <div>
      <div class="crumbs"><a href="<?= e(url('customers')) ?>">Customers</a><i class="fa-solid fa-chevron-right"></i><?= e($c['customer_code']) ?></div>
      <h2><?= e($c['name']) ?> <span class="badge-soft tone-accent"><?= e($c['customer_type']) ?></span><?php if (!$c['is_active']): ?> <span class="badge text-bg-secondary">Deactivated</span><?php endif; ?></h2>
      <div class="meta-row">
        <?php if ($c['company_name']): ?><span><i class="fa-solid fa-building"></i><?= e($c['company_name']) ?></span><?php endif; ?>
        <span><i class="fa-solid fa-phone"></i><a href="tel:<?= e($c['mobile']) ?>"><?= e($c['mobile']) ?></a></span>
        <?php if ($c['email']): ?><span><i class="fa-solid fa-envelope"></i><a href="mailto:<?= e($c['email']) ?>"><?= e($c['email']) ?></a></span><?php endif; ?>
        <?php if ($c['gstin']): ?><span><i class="fa-solid fa-receipt"></i>GSTIN <?= e($c['gstin']) ?></span><?php endif; ?>
        <span><i class="fa-regular fa-calendar"></i>Customer since <?= e(fdate($c['customer_since'])) ?></span>
      </div>
    </div>
  </div>
  <div class="page-actions">
    <a href="tel:<?= e($c['mobile']) ?>" class="btn btn-light"><i class="fa-solid fa-phone"></i> Call</a>
    <?php if (Auth::can('whatsapp.use')): ?><button class="btn btn-whatsapp" data-modal="<?= e(url('whatsapp/compose', ['customer_id' => $id])) ?>"><i class="fa-brands fa-whatsapp"></i> WhatsApp</button><?php endif; ?>
    <?php if (Auth::can('followups.manage')): ?><button class="btn btn-light" data-modal="<?= e(url('followups/form', ['customer_id' => $id])) ?>"><i class="fa-regular fa-calendar-plus"></i> Follow-up</button><?php endif; ?>
    <?php if (Auth::can('quotations.create')): ?><a href="<?= e(url('quotations/create', ['customer_id' => $id])) ?>" class="btn btn-light"><i class="fa-solid fa-file-invoice"></i> Quotation</a><?php endif; ?>
    <div class="dropdown">
      <button class="btn btn-light" data-bs-toggle="dropdown" type="button" aria-label="More"><i class="fa-solid fa-ellipsis"></i></button>
      <ul class="dropdown-menu dropdown-menu-end">
        <?php if (Auth::can('customers.edit')): ?><li><a class="dropdown-item" href="<?= e(url('customers/edit', ['id' => $id])) ?>"><i class="fa-solid fa-pen"></i> Edit customer</a></li>
        <li><a class="dropdown-item" href="#" data-post="<?= e(url('customers/toggle')) ?>" data-params='<?= e(json_encode(['id' => $id])) ?>' data-confirm="<?= $c['is_active'] ? 'Deactivate this customer? Quotations, orders, invoices and payments stay. No new quotations can be started until the customer is reactivated.' : 'Reactivate this customer for new quotations?' ?>"><i class="fa-solid <?= $c['is_active'] ? 'fa-user-slash' : 'fa-user-check' ?>"></i> <?= $c['is_active'] ? 'Deactivate' : 'Reactivate' ?></a></li><?php endif; ?>
        <?php if (Auth::can('services.manage')): ?><li><a class="dropdown-item" href="#" data-modal="<?= e(url('services/request-form', ['customer_id' => $id])) ?>" data-modal-size="lg"><i class="fa-solid fa-screwdriver-wrench"></i> New service request</a></li><?php endif; ?>
        <?php if (Auth::can('tasks.manage')): ?><li><a class="dropdown-item" href="#" data-modal="<?= e(url('tasks/form', ['related_type' => 'customer', 'related_id' => $id])) ?>"><i class="fa-solid fa-list-check"></i> Add task</a></li><?php endif; ?>
        <?php if (Auth::can('customers.delete')): ?><li><hr class="dropdown-divider"></li><li><a class="dropdown-item text-danger" href="#" data-post="<?= e(url('customers/delete')) ?>" data-params='<?= e(json_encode(['id' => $id])) ?>' data-confirm="Delete this customer? Customers with orders cannot be deleted." data-danger><i class="fa-solid fa-trash"></i> Delete</a></li><?php endif; ?>
      </ul>
    </div>
  </div>
</div>

<section class="kpi-grid section-gap">
  <div class="kpi"><div class="kpi-label"><i class="fa-solid fa-box"></i>Total orders</div><div class="kpi-value"><?= num($stats['orders']) ?></div></div>
  <div class="kpi feature"><div class="kpi-label"><i class="fa-solid fa-indian-rupee-sign"></i>Purchase value</div><div class="kpi-value"><?= e(inr_short($stats['value'])) ?></div><div class="kpi-hint"><?= e(inr($stats['value'])) ?></div></div>
  <div class="kpi tone-success"><div class="kpi-label"><i class="fa-solid fa-circle-check"></i>Paid</div><div class="kpi-value"><?= e(inr_short($stats['paid'])) ?></div></div>
  <div class="kpi <?= (float)$stats['outstanding'] > 0 ? 'tone-danger' : '' ?>"><div class="kpi-label"><i class="fa-solid fa-scale-unbalanced"></i>Outstanding</div><div class="kpi-value"><?= e(inr_short($stats['outstanding'])) ?></div><div class="kpi-hint"><?= e(inr($stats['outstanding'])) ?></div></div>
</section>

<div class="row g-4">
  <div class="col-xl-8">
    <div class="card">
      <div class="card-header pb-0 border-0">
        <ul class="nav nav-tabs-line w-100" role="tablist">
          <li class="nav-item"><button class="nav-link active" data-bs-toggle="tab" data-bs-target="#cOrders" type="button">Orders <span class="pill-count"><?= count($orders) ?></span></button></li>
          <li class="nav-item"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#cQuotes" type="button">Quotations <span class="pill-count"><?= count($quotes) ?></span></button></li>
          <li class="nav-item"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#cInvoices" type="button">Invoices &amp; payments</button></li>
          <li class="nav-item"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#cItems" type="button">Purchase history</button></li>
          <li class="nav-item"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#cService" type="button">Service <span class="pill-count"><?= count($services) ?></span></button></li>
          <li class="nav-item"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#cComms" type="button">Communication</button></li>
          <li class="nav-item"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#cFollow" type="button">Follow-ups</button></li>
          <li class="nav-item"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#cFiles" type="button">Files</button></li>
        </ul>
      </div>
      <div class="tab-content">
        <div class="tab-pane fade show active" id="cOrders">
          <?php if (!$orders): ?><?= empty_state('No orders yet', 'Orders appear when an approved quotation is converted.', 'fa-solid fa-box') ?><?php else: ?>
          <div class="table-responsive"><table class="table table-hover table-stack">
            <thead><tr><th>Order</th><th>Date</th><th class="num">Total</th><th class="num">Paid</th><th class="num">Balance</th><th>Status</th></tr></thead>
            <tbody><?php foreach ($orders as $o): ?><tr data-href="<?= e(url('orders/view', ['id' => $o['id']])) ?>" class="cursor-pointer"><td data-label="Order"><a class="cell-title" href="<?= e(url('orders/view', ['id' => $o['id']])) ?>"><?= e($o['order_number']) ?></a></td><td data-label="Date"><?= e(fdate($o['order_date'])) ?></td><td data-label="Total" class="num"><?= e(inr($o['grand_total'])) ?></td><td data-label="Paid" class="num"><?= e(inr($o['amount_paid'])) ?></td><td data-label="Balance" class="num"><?= e(inr($o['balance_due'])) ?></td><td data-label="Status"><?= badge('order_status', $o['status']) ?></td></tr><?php endforeach; ?></tbody>
          </table></div><?php endif; ?>
        </div>
        <div class="tab-pane fade" id="cQuotes">
          <?php if (!$quotes): ?><?= empty_state('No quotations yet', '', 'fa-solid fa-file-invoice') ?><?php else: ?>
          <div class="table-responsive"><table class="table table-hover table-stack">
            <thead><tr><th>Quotation</th><th>Date</th><th class="num">Amount</th><th>Status</th></tr></thead>
            <tbody><?php foreach ($quotes as $q): ?><tr data-href="<?= e(url('quotations/view', ['id' => $q['id']])) ?>" class="cursor-pointer"><td data-label="Quotation"><a class="cell-title" href="<?= e(url('quotations/view', ['id' => $q['id']])) ?>"><?= e($q['quote_number']) ?></a></td><td data-label="Date"><?= e(fdate($q['quote_date'])) ?></td><td data-label="Amount" class="num"><?= e(inr($q['grand_total'])) ?></td><td data-label="Status"><?= badge('quote_status', $q['status']) ?></td></tr><?php endforeach; ?></tbody>
          </table></div><?php endif; ?>
        </div>
        <div class="tab-pane fade" id="cInvoices">
          <?php if (!$invoices && !$payments): ?><?= empty_state('No invoices or payments', '', 'fa-solid fa-receipt') ?><?php else: ?>
          <div class="card-body pb-0"><h6 class="small-caps">Invoices</h6></div>
          <div class="table-responsive"><table class="table table-stack">
            <thead><tr><th>Invoice</th><th>Date</th><th>Due</th><th class="num">Total</th><th class="num">Balance</th><th>Status</th></tr></thead>
            <tbody><?php foreach ($invoices as $i): ?><tr><td data-label="Invoice"><a class="cell-title" href="<?= e(url('payments/invoice', ['id' => $i['id']])) ?>"><?= e($i['invoice_number']) ?></a></td><td data-label="Date"><?= e(fdate($i['invoice_date'])) ?></td><td data-label="Due"><?= e(fdate($i['due_date'])) ?></td><td data-label="Total" class="num"><?= e(inr($i['grand_total'])) ?></td><td data-label="Balance" class="num"><?= e(inr($i['balance_due'])) ?></td><td data-label="Status"><?= badge('invoice_status', $i['status']) ?></td></tr><?php endforeach; ?>
            <?php if (!$invoices): ?><tr><td colspan="6" class="text-body-secondary small">No invoices yet.</td></tr><?php endif; ?></tbody>
          </table></div>
          <div class="card-body pb-0"><h6 class="small-caps">Payments</h6></div>
          <div class="table-responsive"><table class="table table-stack">
            <thead><tr><th>Receipt</th><th>Date</th><th>Order</th><th>Method</th><th class="num">Amount</th><th>Type</th></tr></thead>
            <tbody><?php foreach ($payments as $p): ?><tr class="<?= $p['status'] === 'void' ? 'text-decoration-line-through text-body-secondary' : '' ?>"><td data-label="Receipt"><a href="<?= e(url('payments/receipt', ['id' => $p['id']])) ?>"><?= e($p['receipt_number']) ?></a></td><td data-label="Date"><?= e(fdate($p['payment_date'])) ?></td><td data-label="Order"><?= e($p['order_number']) ?></td><td data-label="Method"><?= e(lists('payment_method')[$p['method']] ?? $p['method']) ?></td><td data-label="Amount" class="num"><?= e(inr($p['amount'])) ?></td><td data-label="Type"><?= badge('payment_type', $p['payment_type']) ?></td></tr><?php endforeach; ?>
            <?php if (!$payments): ?><tr><td colspan="6" class="text-body-secondary small">No payments recorded.</td></tr><?php endif; ?></tbody>
          </table></div>
          <?php endif; ?>
        </div>
        <div class="tab-pane fade" id="cItems">
          <?php if (!$items): ?><?= empty_state('No purchases yet', '', 'fa-solid fa-dumbbell') ?><?php else: ?>
          <div class="table-responsive"><table class="table table-stack">
            <thead><tr><th>Product</th><th class="num">Qty</th><th class="num">Value (taxable)</th><th>Last ordered</th></tr></thead>
            <tbody><?php foreach ($items as $it): ?><tr><td data-label="Product"><strong><?= e($it['name']) ?></strong><span class="cell-sub"><?= e($it['sku'] ?? '') ?></span></td><td data-label="Qty" class="num"><?= e(qty_fmt($it['qty'])) ?></td><td data-label="Value" class="num"><?= e(inr($it['value'])) ?></td><td data-label="Last"><?= e(fdate($it['last_date'])) ?></td></tr><?php endforeach; ?></tbody>
          </table></div><?php endif; ?>
        </div>
        <div class="tab-pane fade" id="cService">
          <?php if (!$services): ?><?= empty_state('No service history', 'Installations and service requests for this customer appear here.', 'fa-solid fa-screwdriver-wrench') ?><?php else: ?>
          <div class="table-responsive"><table class="table table-stack">
            <thead><tr><th>Reference</th><th>Type</th><th>Status</th><th>Date</th><th>Notes</th></tr></thead>
            <tbody><?php foreach ($services as $s): ?><tr>
              <td data-label="Reference"><a href="<?= e($s['kind'] === 'service' ? url('services/request', ['id' => $s['id']]) : url('services', ['tab' => 'installations'])) ?>"><?= e($s['ref']) ?></a></td>
              <td data-label="Type"><?= e($s['kind'] === 'service' ? (lists('service_type')[$s['type']] ?? $s['type']) : 'Installation') ?></td>
              <td data-label="Status"><?= badge($s['kind'] === 'service' ? 'service_status' : 'install_status', $s['status']) ?></td>
              <td data-label="Date"><?= e(fdate($s['created_at'])) ?></td><td data-label="Notes"><?= e(str_limit($s['info'] ?? '', 80)) ?></td></tr><?php endforeach; ?></tbody>
          </table></div><?php endif; ?>
        </div>
        <div class="tab-pane fade card-body" id="cComms">
          <?php if (!$activities): ?><?= empty_state('No communication logged', '', 'fa-solid fa-comments') ?><?php else: ?>
          <ul class="timeline">
            <?php foreach ($activities as $a): ?>
            <li><span class="tl-icon"><i class="fa-solid <?= e(activity_icon($a['activity_type'])) ?>"></i></span><div class="tl-body"><?= nl2br_e($a['description']) ?></div><div class="tl-meta"><?= e($a['user_name'] ?? 'System') ?> · <?= e(fdatetime($a['created_at'])) ?></div></li>
            <?php endforeach; ?>
          </ul><?php endif; ?>
          <hr class="hr-soft my-4">
          <?php partial('whatsapp_log', ['messages' => $messages, 'composeUrl' => url('whatsapp/compose', ['customer_id' => $id])]); ?>
        </div>
        <div class="tab-pane fade" id="cFollow">
          <?php if (!$followups): ?><?= empty_state('No follow-ups', '', 'fa-regular fa-calendar') ?><?php else: partial('followup_rows', ['rows' => $followups]); endif; ?>
        </div>
        <div class="tab-pane fade card-body" id="cFiles">
          <?php partial('attachments', ['entityType' => 'customer', 'entityId' => $id, 'attachments' => $attachments, 'canUpload' => Auth::can('customers.edit')]); ?>
        </div>
      </div>
    </div>
  </div>
  <div class="col-xl-4">
    <div class="card mb-4">
      <div class="card-header"><h6>Profile</h6></div>
      <div class="card-body">
        <dl class="dl-grid">
          <div><dt>Category</dt><dd><?= e($c['customer_category'] ?? '—') ?></dd></div>
          <div><dt>Business</dt><dd><?= e($c['business_category'] ?? '—') ?></dd></div>
          <div><dt>Account manager</dt><dd><?= e($c['manager'] ?? '—') ?></dd></div>
          <div><dt>PAN</dt><dd><?= e($c['pan'] ?? '—') ?></dd></div>
          <div><dt>Alternate mobile</dt><dd><?= e($c['alt_mobile'] ?? '—') ?></dd></div>
          <div><dt>Origin</dt><dd><?php if ($leads): foreach ($leads as $l): ?><a href="<?= e(url('leads/view', ['id' => $l['id']])) ?>"><?= e($l['lead_code']) ?></a> <?php endforeach; else: ?>Direct<?php endif; ?></dd></div>
        </dl>
        <?php if ($c['notes']): ?><hr class="hr-soft"><p class="small mb-0"><?= nl2br_e($c['notes']) ?></p><?php endif; ?>
      </div>
    </div>
    <div class="card">
      <div class="card-header"><h6>Addresses</h6><?php if (Auth::can('customers.edit')): ?><button class="btn btn-sm btn-light" data-modal="<?= e(url('customers/address-form', ['customer_id' => $id])) ?>"><i class="fa-solid fa-plus"></i></button><?php endif; ?></div>
      <?php if (!$addresses): ?><?= empty_state('No address on file', 'Add a billing address so GST is calculated correctly.', 'fa-solid fa-location-dot') ?><?php else: ?>
      <ul class="list-rows">
        <?php foreach ($addresses as $a): ?>
        <li>
          <div class="lr-main"><span class="small-caps"><?= e(['billing' => 'Billing', 'shipping' => 'Shipping', 'site' => 'Site'][$a['address_type']]) ?><?= $a['is_default'] ? ' · default' : '' ?></span><span class="d-block text-ink small"><?= e($fmtAddr($a)) ?></span><span class="lr-sub"><?= e(trim(($a['contact_name'] ?? '') . ' ' . ($a['phone'] ?? ''))) ?><?= $a['state_code'] ? ' · State code ' . e($a['state_code']) : '' ?></span></div>
          <?php if (Auth::can('customers.edit')): ?><button class="icon-btn" data-modal="<?= e(url('customers/address-form', ['customer_id' => $id, 'id' => $a['id']])) ?>" title="Edit"><i class="fa-solid fa-pen"></i></button><button class="icon-btn danger" data-post="<?= e(url('customers/address-delete')) ?>" data-params='<?= e(json_encode(['id' => $a['id']])) ?>' data-confirm="Remove this address?" title="Remove"><i class="fa-solid fa-trash"></i></button><?php endif; ?>
        </li>
        <?php endforeach; ?>
      </ul><?php endif; ?>
    </div>
  </div>
</div>
