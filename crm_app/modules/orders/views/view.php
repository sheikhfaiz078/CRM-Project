<?php
$id = (int)$o['id'];
$flow = OrderService::FLOW;
$curIdx = array_search($o['status'], $flow, true);
$cancelled = $o['status'] === 'cancelled';
$intra = $o['supply_type'] === 'intra';
$stockLabels = ['none' => 'Not reserved', 'reserved' => 'Reserved in warehouse', 'deducted' => 'Deducted (dispatched)', 'released' => 'Reservation released', 'returned' => 'Returned to stock'];
$short = array_filter($stock, fn($s) => (float)$s['on_hand'] < (float)$s['qty']);
?>
<div class="page-head">
  <div>
    <div class="crumbs"><a href="<?= e(url('orders')) ?>">Orders</a><i class="fa-solid fa-chevron-right"></i><?= e($o['order_number']) ?></div>
    <h1 class="page-title"><?= e($o['order_number']) ?> <?= badge('order_status', $o['status']) ?></h1>
    <p class="page-sub"><?= e($o['bill_name']) ?><?= $o['bill_company'] ? ' · ' . e($o['bill_company']) : '' ?> · ordered <?= e(fdate($o['order_date'])) ?><?= $quote ? ' · from <a href="' . e(url('quotations/view', ['id' => $quote['id']])) . '">' . e($quote['quote_number']) . '</a>' : '' ?></p>
  </div>
  <div class="page-actions">
    <a href="<?= e(url('orders/pdf', ['id' => $id])) ?>" target="_blank" class="btn btn-light"><i class="fa-regular fa-file-pdf"></i> Order PDF</a>
    <?php if (Auth::can('whatsapp.use') && $o['bill_phone']): ?><button class="btn btn-whatsapp" data-modal="<?= e(url('whatsapp/compose', ['order_id' => $id, 'customer_id' => $o['customer_id'], 'category' => (float)$o['balance_due'] > 0 ? 'payment' : 'order'])) ?>"><i class="fa-brands fa-whatsapp"></i> Update customer</button><?php endif; ?>
    <?php if (!$cancelled && Auth::can('payments.record') && (float)$o['balance_due'] > 0): ?><button class="btn btn-success" data-modal="<?= e(url('payments/form', ['order_id' => $id])) ?>"><i class="fa-solid fa-indian-rupee-sign"></i> Record payment</button><?php endif; ?>
    <?php if (!$cancelled && Auth::can('orders.update_status') && $o['status'] !== 'closed'): ?><button class="btn btn-primary" data-modal="<?= e(url('orders/status-form', ['id' => $id])) ?>"><i class="fa-solid fa-forward"></i> Update progress</button><?php endif; ?>
    <div class="dropdown">
      <button class="btn btn-light" data-bs-toggle="dropdown" type="button" aria-label="More"><i class="fa-solid fa-ellipsis"></i></button>
      <ul class="dropdown-menu dropdown-menu-end">
        <?php if (!$cancelled && Auth::can('orders.update_status')): ?><li><a class="dropdown-item" href="#" data-modal="<?= e(url('orders/edit-form', ['id' => $id])) ?>"><i class="fa-solid fa-pen"></i> Edit delivery details</a></li><?php endif; ?>
        <?php if (!$cancelled && Auth::can('services.manage')): ?>
          <li><a class="dropdown-item" href="#" data-modal="<?= e(url('services/delivery-form', ['order_id' => $id])) ?>" data-modal-size="lg"><i class="fa-solid fa-truck"></i> Schedule delivery</a></li>
          <li><a class="dropdown-item" href="#" data-modal="<?= e(url('services/installation-form', ['order_id' => $id])) ?>" data-modal-size="lg"><i class="fa-solid fa-screwdriver-wrench"></i> Schedule installation</a></li>
        <?php endif; ?>
        <?php if (!$cancelled && Auth::can('invoices.create')): ?><li><a class="dropdown-item" href="#" data-modal="<?= e(url('payments/proforma-form', ['order_id' => $id])) ?>"><i class="fa-solid fa-file-invoice"></i> Issue proforma invoice</a></li><?php endif; ?>
        <?php if (!$cancelled && !$invoice && Auth::can('invoices.create')): ?><li><a class="dropdown-item" href="#" data-modal="<?= e(url('payments/invoice-form', ['order_id' => $id])) ?>"><i class="fa-solid fa-receipt"></i> Generate tax invoice</a></li><?php endif; ?>
        <?php if (Auth::can('tasks.manage')): ?><li><a class="dropdown-item" href="#" data-modal="<?= e(url('tasks/form', ['related_type' => 'order', 'related_id' => $id])) ?>"><i class="fa-solid fa-list-check"></i> Add task</a></li><?php endif; ?>
        <?php if (!$cancelled && $o['status'] !== 'closed' && Auth::can('orders.cancel')): ?><li><hr class="dropdown-divider"></li><li><a class="dropdown-item text-danger" href="#" data-modal="<?= e(url('orders/cancel-form', ['id' => $id])) ?>"><i class="fa-solid fa-ban"></i> Cancel order</a></li><?php endif; ?>
      </ul>
    </div>
  </div>
</div>

<div class="card mb-4">
  <div class="card-body">
    <div class="progress-track" role="list" aria-label="Order progress">
      <?php foreach ($flow as $i => $step):
          if (!(int)$o['installation_required'] && in_array($step, ['installation_pending', 'installation_completed'], true)) continue;
          $cls = $cancelled ? '' : ($i < $curIdx ? 'done' : ($i === $curIdx ? ($step === 'closed' ? 'done' : 'current') : '')); ?>
        <div class="pt-step <?= $cls ?>" role="listitem"><div class="pt-dot"><?= $cls === 'done' ? '<i class="fa-solid fa-check"></i>' : '' ?></div><?= e(lists('order_status')[$step]) ?></div>
      <?php endforeach; ?>
      <?php if ($cancelled): ?><div class="pt-step cancelled" role="listitem"><div class="pt-dot"><i class="fa-solid fa-xmark"></i></div>Cancelled</div><?php endif; ?>
    </div>
  </div>
</div>

<?php if ($cancelled): ?><div class="alert alert-danger"><strong>Cancelled</strong> <?= e(fdatetime($o['cancelled_at'])) ?> by <?= e($meta['canceller'] ?? '—') ?>: <?= e($o['cancelled_reason']) ?> · Stock: <?= e($stockLabels[$o['stock_state']]) ?></div><?php endif; ?>
<?php if ($short && !$cancelled && !in_array($o['stock_state'], ['deducted', 'returned'], true)): ?>
<div class="alert alert-warning"><i class="fa-solid fa-boxes-stacked me-1"></i> <strong>Stock to procure before dispatch:</strong>
  <?= e(implode('; ', array_map(fn($s) => $s['name'] . ' (' . qty_fmt($s['qty']) . ' needed, ' . (int)$s['on_hand'] . ' on hand)', $short))) ?>.</div>
<?php endif; ?>

<div class="row g-4">
  <div class="col-xl-8">
    <div class="card mb-4">
      <div class="card-header"><h6>Items &amp; agreed prices</h6><span class="sub"><?= $intra ? 'CGST + SGST' : 'IGST' ?> · Place of supply <?= e(state_name($o['place_of_supply'])) ?></span></div>
      <div class="table-responsive"><table class="table table-stack align-middle">
        <thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Discount</th><th class="num">Taxable</th><th class="num">GST</th><th class="num">Total</th></tr></thead>
        <tbody><?php foreach ($items as $it): ?><tr>
          <td data-label="Item"><strong><?= e($it['name']) ?></strong><?= $it['item_type'] === 'charge' ? ' <span class="badge-soft tone-info">Charge</span>' : '' ?><span class="cell-sub"><?= e($it['sku'] ?? '') ?></span></td>
          <td data-label="Qty" class="num"><?= e(qty_fmt($it['qty'])) ?> <?= e($it['unit']) ?></td><td data-label="Rate" class="num"><?= e(inr($it['unit_price'])) ?></td>
          <td data-label="Discount" class="num"><?= (float)$it['discount_amount'] ? e(inr($it['discount_amount'])) : '—' ?></td><td data-label="Taxable" class="num"><?= e(inr($it['taxable_amount'])) ?></td>
          <td data-label="GST" class="num"><?= e(rtrim(rtrim(number_format((float)$it['gst_rate'], 2), '0'), '.')) ?>%</td><td data-label="Total" class="num fw-600 text-ink"><?= e(inr($it['line_total'])) ?></td>
        </tr><?php endforeach; ?></tbody>
      </table></div>
      <div class="card-body border-top"><div class="row"><div class="col-md-6 offset-md-6"><div class="totals-box">
        <div class="t-row"><span>Taxable amount</span><span><?= e(inr($o['taxable_amount'])) ?></span></div>
        <div class="t-row"><span>GST</span><span><?= e(inr($o['tax_total'])) ?></span></div>
        <?php if ((float)$o['round_off']): ?><div class="t-row"><span>Round off</span><span><?= e(inr($o['round_off'])) ?></span></div><?php endif; ?>
        <div class="t-row t-grand"><span>Order total</span><span><?= e(inr($o['grand_total'])) ?></span></div>
        <div class="t-row"><span>Received</span><span class="text-success"><?= e(inr($o['amount_paid'])) ?></span></div>
        <div class="t-row"><span>Balance due</span><span class="<?= (float)$o['balance_due'] > 0 ? 'text-danger' : '' ?>"><?= e(inr($o['balance_due'])) ?></span></div>
      </div></div></div></div>
    </div>

    <div class="card mb-4">
      <div class="card-header"><h6>Payments</h6><?php if ($invoice): ?><a href="<?= e(url('payments/invoice', ['id' => $invoice['id']])) ?>" class="btn btn-sm btn-light"><i class="fa-solid fa-receipt"></i> Invoice <?= e($invoice['invoice_number']) ?></a><?php endif; ?></div>
      <?php if (!$payments): ?><?= empty_state('No payments yet', 'Record the advance as soon as it is received.', 'fa-solid fa-indian-rupee-sign') ?><?php else: ?>
      <div class="table-responsive"><table class="table table-stack">
        <thead><tr><th>Receipt</th><th>Date</th><th>Type</th><th>Method</th><th>Reference</th><th class="num">Amount</th><th class="col-actions"></th></tr></thead>
        <tbody><?php foreach ($payments as $p): $void = $p['status'] === 'void'; ?><tr class="<?= $void ? 'text-body-secondary text-decoration-line-through' : '' ?>">
          <td data-label="Receipt"><a href="<?= e(url('payments/receipt', ['id' => $p['id']])) ?>" target="_blank"><?= e($p['receipt_number']) ?></a></td><td data-label="Date"><?= e(fdate($p['payment_date'])) ?></td>
          <td data-label="Type"><?= badge('payment_type', $p['payment_type']) ?><?= $void ? ' <span class="badge-soft tone-muted">Void</span>' : '' ?></td><td data-label="Method"><?= e(lists('payment_method')[$p['method']] ?? '') ?></td>
          <td data-label="Reference"><?= e($p['reference_no'] ?? '—') ?></td><td data-label="Amount" class="num fw-600"><?= $p['payment_type'] === 'refund' ? '− ' : '' ?><?= e(inr($p['amount'])) ?></td>
          <td class="col-actions"><?php if (!$void && Auth::can('payments.void')): ?><button class="icon-btn danger" data-post="<?= e(url('payments/void')) ?>" data-params='<?= e(json_encode(['id' => $p['id']])) ?>' data-prompt="Reason for voiding (recorded in the audit log)" data-confirm-title="Void payment <?= e($p['receipt_number']) ?>" data-danger title="Void"><i class="fa-solid fa-ban"></i></button><?php endif; ?></td>
        </tr><?php endforeach; ?></tbody>
      </table></div><?php endif; ?>
      <?php if ($proformas): ?><div class="card-footer small">Proforma invoices:
        <?php foreach ($proformas as $pf): ?><a class="me-2" href="<?= e(url('payments/proforma', ['id' => $pf['id']])) ?>" target="_blank"><?= e($pf['proforma_number']) ?></a><?= $pf['status'] === 'cancelled' ? '<span class="badge-soft tone-muted me-2">Cancelled</span>' : '' ?><?php endforeach; ?></div><?php endif; ?>
      <?php if ($cancelledInvoices): ?><div class="card-footer small text-body-secondary">Cancelled invoices: <?= e(implode(', ', array_map(fn($i) => $i['invoice_number'], $cancelledInvoices))) ?></div><?php endif; ?>
    </div>

    <div class="card">
      <div class="card-header"><h6>Delivery &amp; installation</h6></div>
      <?php if (!$deliveries && !$installation): ?><?= empty_state('Nothing scheduled yet', 'Schedule delivery and installation from the actions menu.', 'fa-solid fa-truck') ?><?php else: ?>
      <ul class="list-rows">
        <?php foreach ($deliveries as $d): ?><li><span class="avatar avatar-2"><i class="fa-solid fa-truck"></i></span><div class="lr-main"><span class="lr-title">Delivery <?= e(fdate($d['scheduled_date'])) ?> · <?= e($d['team'] ?? $d['transporter'] ?? $d['delivery_person'] ?? '') ?></span><span class="lr-sub"><?= e(trim(($d['vehicle_no'] ?? '') . ' ' . ($d['tracking_no'] ? 'Tracking ' . $d['tracking_no'] : ''))) ?><?= $d['received_by'] ? ' · received by ' . e($d['received_by']) : '' ?></span></div><?= badge('delivery_status', $d['status']) ?><?php if (Auth::can('services.manage')): ?><button class="icon-btn" data-modal="<?= e(url('services/delivery-form', ['id' => $d['id']])) ?>" data-modal-size="lg" title="Update"><i class="fa-solid fa-pen"></i></button><?php endif; ?></li><?php endforeach; ?>
        <?php if ($installation): ?><li><span class="avatar avatar-1"><i class="fa-solid fa-screwdriver-wrench"></i></span><div class="lr-main"><span class="lr-title">Installation <?= e(fdate($installation['scheduled_date'])) ?> · <?= e($installation['team'] ?? $installation['technician_name'] ?? 'Team not assigned') ?></span><span class="lr-sub"><?= $installation['customer_acknowledged'] ? 'Acknowledged by ' . e($installation['acknowledged_by']) . ' · warranty from ' . e(fdate($installation['warranty_start_date'])) : 'Awaiting customer acknowledgement' ?></span></div><?= badge('install_status', $installation['status']) ?><?php if (Auth::can('services.manage')): ?><button class="icon-btn" data-modal="<?= e(url('services/installation-form', ['id' => $installation['id']])) ?>" data-modal-size="lg" title="Update"><i class="fa-solid fa-pen"></i></button><?php endif; ?></li><?php endif; ?>
      </ul><?php endif; ?>
    </div>
  </div>

  <div class="col-xl-4">
    <div class="card mb-4">
      <div class="card-header"><h6>Order details</h6></div>
      <div class="card-body">
        <dl class="dl-grid">
          <div><dt>Expected delivery</dt><dd><?= e(fdate($o['expected_delivery_date'])) ?></dd></div>
          <div><dt>Sales owner</dt><dd><?= e($meta['owner'] ?? '—') ?></dd></div>
          <div><dt>Warehouse</dt><dd><?= e($meta['warehouse'] ?? '—') ?></dd></div>
          <div><dt>Stock</dt><dd><?= e($stockLabels[$o['stock_state']]) ?></dd></div>
          <div><dt>Installation</dt><dd><?= (int)$o['installation_required'] ? 'Required' : 'Not required' ?></dd></div>
          <div><dt>Created by</dt><dd><?= e($meta['creator'] ?? '—') ?></dd></div>
        </dl>
        <hr class="hr-soft">
        <p class="small mb-1"><strong class="text-ink">Bill to</strong><br><?= e($o['bill_name']) ?><?= $o['bill_company'] ? ', ' . e($o['bill_company']) : '' ?><br><?= nl2br_e($o['bill_address']) ?><?= $o['bill_gstin'] ? '<br>GSTIN ' . e($o['bill_gstin']) : '' ?></p>
        <p class="small mb-1"><strong class="text-ink">Deliver to</strong><br><?= $o['ship_address'] ? nl2br_e($o['ship_address']) : 'Same as billing' ?></p>
        <?php if ($o['installation_notes']): ?><p class="small mb-1"><strong class="text-ink">Installation notes</strong><br><?= nl2br_e($o['installation_notes']) ?></p><?php endif; ?>
        <?php if ($o['notes']): ?><p class="small mb-0"><strong class="text-ink">Notes</strong><br><?= nl2br_e($o['notes']) ?></p><?php endif; ?>
        <div class="mt-3"><a href="<?= e(url('customers/view', ['id' => $o['customer_id']])) ?>" class="small">Customer profile →</a></div>
      </div>
    </div>
    <div class="card">
      <div class="card-header"><h6>Status history</h6></div>
      <div class="card-body">
        <ul class="timeline">
          <?php foreach (array_reverse($history) as $h): ?>
          <li><span class="tl-icon <?= $h['to_status'] === 'cancelled' ? 'danger' : (in_array($h['to_status'], ['delivered', 'installation_completed', 'closed'], true) ? 'success' : '') ?>"><i class="fa-solid fa-circle-dot"></i></span>
            <div class="tl-body"><?= e(lists('order_status')[$h['to_status']] ?? $h['to_status']) ?></div>
            <div class="tl-meta"><?= e($h['user_name'] ?? 'System') ?> · <?= e(fdatetime($h['created_at'])) ?><?= $h['note'] ? ' · ' . e($h['note']) : '' ?></div></li>
          <?php endforeach; ?>
        </ul>
      </div>
    </div>
  </div>
</div>
