<?php $id = (int)$inv['id']; $cancelled = $inv['status'] === 'cancelled'; ?>
<div class="page-head">
  <div>
    <div class="crumbs"><a href="<?= e(url('payments', ['tab' => 'invoices'])) ?>">Invoices</a><i class="fa-solid fa-chevron-right"></i><?= e($inv['invoice_number']) ?></div>
    <h1 class="page-title"><?= e($inv['invoice_number']) ?> <?= badge('invoice_status', $inv['status']) ?></h1>
    <p class="page-sub"><?= e($inv['bill_name']) ?> · <?= e(fdate($inv['invoice_date'])) ?> · due <?= e(fdate($inv['due_date'])) ?> · order <a href="<?= e(url('orders/view', ['id' => $inv['order_id']])) ?>"><?= e($inv['order_number']) ?></a></p>
  </div>
  <div class="page-actions">
    <a href="<?= e(url('payments/invoice-pdf', ['id' => $id])) ?>" target="_blank" class="btn btn-light"><i class="fa-regular fa-file-pdf"></i> Invoice PDF</a>
    <?php if (!$cancelled && (float)$inv['balance_due'] > 0 && Auth::can('payments.record')): ?><button class="btn btn-success" data-modal="<?= e(url('payments/form', ['order_id' => $inv['order_id']])) ?>"><i class="fa-solid fa-indian-rupee-sign"></i> Record payment</button><?php endif; ?>
    <?php if (!$cancelled && Auth::can('whatsapp.use') && (float)$inv['balance_due'] > 0): ?><button class="btn btn-whatsapp" data-modal="<?= e(url('whatsapp/compose', ['order_id' => $inv['order_id'], 'customer_id' => $inv['customer_id'], 'category' => 'payment'])) ?>"><i class="fa-brands fa-whatsapp"></i> Payment reminder</button><?php endif; ?>
    <?php if (!$cancelled && Auth::can('invoices.create')): ?>
    <div class="dropdown"><button class="btn btn-light dropdown-toggle" data-bs-toggle="dropdown" type="button"><i class="fa-solid fa-file-circle-plus"></i> Credit / debit note</button>
      <ul class="dropdown-menu dropdown-menu-end">
        <li><a class="dropdown-item" href="#" data-modal="<?= e(url('payments/note-form', ['invoice_id' => $id, 'type' => 'credit'])) ?>"><i class="fa-solid fa-minus"></i> Credit note (reduce amount)</a></li>
        <li><a class="dropdown-item" href="#" data-modal="<?= e(url('payments/note-form', ['invoice_id' => $id, 'type' => 'debit'])) ?>"><i class="fa-solid fa-plus"></i> Debit note (increase amount)</a></li>
      </ul></div>
    <?php endif; ?>
    <?php if (!$cancelled && Auth::can('invoices.cancel')): ?><button class="btn btn-outline-danger" data-post="<?= e(url('payments/invoice-cancel')) ?>" data-params='<?= e(json_encode(['id' => $id])) ?>' data-prompt="Reason for cancelling this invoice (audited)" data-confirm-title="Cancel invoice" data-danger><i class="fa-solid fa-ban"></i> Cancel</button><?php endif; ?>
  </div>
</div>
<?php if ($cancelled): ?><div class="alert alert-danger">Cancelled <?= e(fdatetime($inv['cancelled_at'])) ?>: <?= e($inv['cancelled_reason']) ?></div><?php endif; ?>
<div class="row g-4">
  <div class="col-xl-8">
    <div class="card">
      <div class="table-responsive"><table class="table table-stack align-middle">
        <thead><tr><th>Item</th><th>HSN</th><th class="num">Qty</th><th class="num">Taxable</th><th class="num">GST</th><th class="num">Total</th></tr></thead>
        <tbody><?php foreach ($items as $it): ?><tr><td data-label="Item"><strong><?= e($it['name']) ?></strong></td><td data-label="HSN"><?= e($it['hsn_code'] ?? '') ?></td><td data-label="Qty" class="num"><?= e(qty_fmt($it['qty'])) ?> <?= e($it['unit']) ?></td><td data-label="Taxable" class="num"><?= e(inr($it['taxable_amount'])) ?></td><td data-label="GST" class="num"><?= e(inr($it['cgst_amount'] + $it['sgst_amount'] + $it['igst_amount'])) ?> <small class="text-body-secondary">(<?= e(rtrim(rtrim(number_format((float)$it['gst_rate'], 2), '0'), '.')) ?>%)</small></td><td data-label="Total" class="num fw-600"><?= e(inr($it['line_total'])) ?></td></tr><?php endforeach; ?></tbody>
      </table></div>
    </div>
  </div>
  <div class="col-xl-4">
    <div class="totals-box mb-4">
      <div class="t-row"><span>Taxable</span><span><?= e(inr($inv['taxable_amount'])) ?></span></div>
      <?php if ($inv['supply_type'] === 'intra'): ?><div class="t-row"><span>CGST</span><span><?= e(inr($inv['cgst_amount'])) ?></span></div><div class="t-row"><span>SGST</span><span><?= e(inr($inv['sgst_amount'])) ?></span></div>
      <?php else: ?><div class="t-row"><span>IGST</span><span><?= e(inr($inv['igst_amount'])) ?></span></div><?php endif; ?>
      <?php if ((float)$inv['round_off']): ?><div class="t-row"><span>Round off</span><span><?= e(inr($inv['round_off'])) ?></span></div><?php endif; ?>
      <div class="t-row t-grand"><span>Invoice total</span><span><?= e(inr($inv['grand_total'])) ?></span></div>
      <?php foreach ($notes as $nt): if ($nt['status'] !== 'issued') continue; ?><div class="t-row"><span><?= $nt['note_type'] === 'credit' ? 'Credit note' : 'Debit note' ?> <?= e($nt['note_number']) ?></span><span><?= $nt['note_type'] === 'credit' ? '− ' : '+ ' ?><?= e(inr($nt['total'])) ?></span></div><?php endforeach; ?>
      <div class="t-row"><span>Paid</span><span class="text-success"><?= e(inr($inv['amount_paid'])) ?></span></div>
      <div class="t-row"><span>Balance due</span><span class="<?= (float)$inv['balance_due'] > 0 ? 'text-danger' : '' ?>"><?= e(inr($inv['balance_due'])) ?></span></div>
    </div>
    <?php if ($notes): ?>
    <div class="card mb-4">
      <div class="card-header"><h6>Credit and debit notes</h6></div>
      <ul class="list-rows"><?php foreach ($notes as $nt): $off = $nt['status'] === 'cancelled'; ?><li class="<?= $off ? 'text-decoration-line-through text-body-secondary' : '' ?>">
        <div class="lr-main"><a class="lr-title" href="<?= e(url('payments/note', ['id' => $nt['id']])) ?>" target="_blank"><?= e($nt['note_number']) ?></a><span class="lr-sub"><?= $nt['note_type'] === 'credit' ? 'Credit' : 'Debit' ?> · <?= e(fdate($nt['note_date'])) ?> · <?= e($nt['reason']) ?></span></div>
        <strong class="tnum"><?= $nt['note_type'] === 'credit' ? '− ' : '+ ' ?><?= e(inr($nt['total'])) ?></strong>
        <?php if (!$off && Auth::can('invoices.cancel')): ?><button class="icon-btn danger" data-post="<?= e(url('payments/note-cancel')) ?>" data-params='<?= e(json_encode(['id' => $nt['id']])) ?>' data-prompt="Reason for cancelling this note (audited)" data-confirm-title="Cancel <?= e($nt['note_number']) ?>" data-danger title="Cancel note" aria-label="Cancel <?= e($nt['note_number']) ?>"><i class="fa-solid fa-ban"></i></button><?php endif; ?>
      </li><?php endforeach; ?></ul>
    </div>
    <?php endif; ?>
    <div class="card">
      <div class="card-header"><h6>Payments on this order</h6></div>
      <?php if (!$payments): ?><?= empty_state('No payments yet', '', 'fa-solid fa-indian-rupee-sign') ?><?php else: ?>
      <ul class="list-rows"><?php foreach ($payments as $p): ?><li class="<?= $p['status'] === 'void' ? 'text-decoration-line-through text-body-secondary' : '' ?>"><div class="lr-main"><a class="lr-title" href="<?= e(url('payments/receipt', ['id' => $p['id']])) ?>" target="_blank"><?= e($p['receipt_number']) ?></a><span class="lr-sub"><?= e(fdate($p['payment_date'])) ?> · <?= e(lists('payment_method')[$p['method']]) ?> · <?= e(lists('payment_type')[$p['payment_type']]) ?></span></div><strong class="tnum"><?= $p['payment_type'] === 'refund' ? '− ' : '' ?><?= e(inr($p['amount'])) ?></strong></li><?php endforeach; ?></ul>
      <?php endif; ?>
    </div>
  </div>
</div>
