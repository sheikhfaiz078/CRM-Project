<div class="page-head">
  <div><div class="crumbs"><a href="<?= e(url('payments')) ?>">Payments</a><i class="fa-solid fa-chevron-right"></i>Outstanding</div>
  <h1 class="page-title">Outstanding &amp; ageing</h1><p class="page-sub">Every open order with a balance. Age is counted from the invoice due date; orders not yet invoiced are “Not due”.</p></div>
</div>
<section class="kpi-grid section-gap">
  <?php foreach ($buckets as $label => $amt): ?>
  <div class="kpi <?= str_contains($label, '90') ? 'tone-danger' : (str_contains($label, '61') || str_contains($label, '31') ? 'tone-warning' : '') ?>"><div class="kpi-label"><i class="fa-regular fa-clock"></i><?= e($label) ?></div><div class="kpi-value"><?= e(inr_short($amt)) ?></div><div class="kpi-hint"><?= e(inr($amt)) ?></div></div>
  <?php endforeach; ?>
</section>
<div class="card">
  <?php if (!$rows): ?><?= empty_state('Nothing outstanding', 'All orders are fully paid.', 'fa-solid fa-circle-check') ?><?php else: ?>
  <div class="table-responsive"><table class="table table-hover table-stack align-middle">
    <thead><tr><th>Order</th><th>Customer</th><th>Invoice</th><th>Due</th><th class="num">Age</th><th class="num">Total</th><th class="num">Paid</th><th class="num">Balance</th><th>Owner</th><th class="col-actions"></th></tr></thead>
    <tbody><?php foreach ($rows as $r): $age = $r['invoice_id'] ? (int)$r['age'] : null; ?>
      <tr>
        <td data-label="Order"><a class="cell-title" href="<?= e(url('orders/view', ['id' => $r['id']])) ?>"><?= e($r['order_number']) ?></a><span class="cell-sub"><?= e(lists('order_status')[$r['status']]) ?></span></td>
        <td data-label="Customer"><a href="<?= e(url('customers/view', ['id' => $r['customer_id']])) ?>"><?= e($r['bill_name']) ?></a><span class="cell-sub"><?= e($r['bill_phone'] ?? '') ?></span></td>
        <td data-label="Invoice"><?= $r['invoice_id'] ? '<a href="' . e(url('payments/invoice', ['id' => $r['invoice_id']])) . '">' . e($r['invoice_number']) . '</a>' : '<span class="text-body-secondary">Not invoiced</span>' ?></td>
        <td data-label="Due"><?= e(fdate($r['due_date'])) ?></td>
        <td data-label="Age" class="num <?= $age !== null && $age > 0 ? 'text-danger fw-600' : '' ?>"><?= $age === null ? '—' : ($age > 0 ? $age . ' days late' : 'Due in ' . abs($age) . 'd') ?></td>
        <td data-label="Total" class="num"><?= e(inr($r['grand_total'])) ?></td><td data-label="Paid" class="num"><?= e(inr($r['amount_paid'])) ?></td>
        <td data-label="Balance" class="num fw-600 text-danger"><?= e(inr($r['balance_due'])) ?></td><td data-label="Owner"><?= e($r['owner'] ?? '—') ?></td>
        <td class="col-actions">
          <?php if (Auth::can('whatsapp.use')): ?><button class="icon-btn wa" data-modal="<?= e(url('whatsapp/compose', ['order_id' => $r['id'], 'customer_id' => $r['customer_id'], 'category' => 'payment'])) ?>" title="Payment reminder"><i class="fa-brands fa-whatsapp"></i></button><?php endif; ?>
          <?php if (Auth::can('payments.record')): ?><button class="btn btn-xs btn-success" data-modal="<?= e(url('payments/form', ['order_id' => $r['id']])) ?>">Record</button><?php endif; ?>
        </td>
      </tr>
    <?php endforeach; ?></tbody>
  </table></div><?php endif; ?>
</div>
