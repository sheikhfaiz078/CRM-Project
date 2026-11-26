<div class="page-head">
  <div><h1 class="page-title">Payments &amp; invoices</h1><p class="page-sub">Advances, part payments, refunds, tax invoices and receipts. Quotations are never treated as invoices.</p></div>
  <div class="page-actions"><a href="<?= e(url('payments/outstanding')) ?>" class="btn btn-primary"><i class="fa-solid fa-scale-unbalanced"></i> Outstanding &amp; ageing</a></div>
</div>
<section class="kpi-grid section-gap">
  <div class="kpi tone-success"><div class="kpi-label"><i class="fa-solid fa-circle-check"></i>Collected this month</div><div class="kpi-value"><?= e(inr_short($sum['collected_month'])) ?></div><div class="kpi-hint"><?= e(inr($sum['collected_month'])) ?></div></div>
  <a class="kpi tone-warning" href="<?= e(url('payments/outstanding')) ?>"><div class="kpi-label"><i class="fa-solid fa-hourglass-half"></i>Outstanding (all orders)</div><div class="kpi-value"><?= e(inr_short($sum['outstanding'])) ?></div><div class="kpi-hint"><?= e(inr($sum['outstanding'])) ?></div></a>
  <a class="kpi" href="<?= e(url('payments', ['tab' => 'invoices', 'status' => 'partially_paid'])) ?>"><div class="kpi-label"><i class="fa-solid fa-receipt"></i>Invoiced, unpaid</div><div class="kpi-value"><?= e(inr_short($sum['invoiced_unpaid'])) ?></div></a>
  <a class="kpi tone-danger" href="<?= e(url('payments', ['tab' => 'invoices', 'status' => 'overdue'])) ?>"><div class="kpi-label"><i class="fa-solid fa-triangle-exclamation"></i>Overdue invoices</div><div class="kpi-value"><?= num($sum['overdue']['n']) ?></div><div class="kpi-hint"><?= e(inr($sum['overdue']['amt'])) ?></div></a>
</section>
<div class="card">
  <div class="card-header pb-0 border-0">
    <ul class="nav nav-tabs-line w-100">
      <?php if (Auth::can('payments.view')): ?><li class="nav-item"><a class="nav-link<?= $tab === 'payments' ? ' active' : '' ?>" href="<?= e(url('payments', ['tab' => 'payments'])) ?>">Payments received</a></li><?php endif; ?>
      <?php if (Auth::can('invoices.view')): ?><li class="nav-item"><a class="nav-link<?= $tab === 'invoices' ? ' active' : '' ?>" href="<?= e(url('payments', ['tab' => 'invoices'])) ?>">Tax invoices</a></li><?php endif; ?>
    </ul>
  </div>
  <form method="get" class="filters">
    <?php if (!config('pretty_urls', true)): ?><input type="hidden" name="r" value="payments"><?php endif; ?>
    <input type="hidden" name="tab" value="<?= e($tab) ?>">
    <div class="f-search"><label>Search</label><input type="search" name="q" value="<?= e(input('q', '')) ?>" class="form-control form-control-sm" placeholder="<?= $tab === 'invoices' ? 'Invoice, order, customer, GSTIN' : 'Receipt, UTR / reference, order, customer' ?>"></div>
    <?php if ($tab === 'invoices'): ?>
      <div class="f-item"><label>Status</label><select name="status" class="form-select form-select-sm"><?= options(lists('invoice_status'), input('status'), 'All') ?></select></div>
    <?php else: ?>
      <div class="f-item"><label>Method</label><select name="method" class="form-select form-select-sm"><?= options(lists('payment_method'), input('method'), 'All') ?></select></div>
      <div class="f-item"><label>Type</label><select name="type" class="form-select form-select-sm"><?= options(lists('payment_type'), input('type'), 'All') ?></select></div>
      <div class="f-item"><label>Voided</label><select name="void" class="form-select form-select-sm"><?= options(['1' => 'Include voided'], input('void'), 'Hide voided') ?></select></div>
    <?php endif; ?>
    <div class="f-item"><label>From</label><input type="date" name="from" value="<?= e(input('from', '')) ?>" class="form-control form-control-sm"></div>
    <div class="f-item"><label>To</label><input type="date" name="to" value="<?= e(input('to', '')) ?>" class="form-control form-control-sm"></div>
    <div class="d-flex gap-2 ms-auto"><a href="<?= e(url('payments', ['tab' => $tab])) ?>" class="btn btn-sm btn-light">Reset</a><button class="btn btn-sm btn-primary" type="submit">Apply</button></div>
  </form>
  <?php if (!$page['rows']): ?>
    <?= empty_state($tab === 'invoices' ? 'No invoices' : 'No payments', $tab === 'invoices' ? 'Generate a tax invoice from an order.' : 'Payments are recorded against orders.', 'fa-solid fa-receipt') ?>
  <?php elseif ($tab === 'invoices'): ?>
  <div class="table-responsive"><table class="table table-hover table-stack align-middle">
    <thead><tr><th>Invoice</th><th>Customer</th><th>Date</th><th>Due</th><th class="num">Total</th><th class="num">Paid</th><th class="num">Balance</th><th>Status</th></tr></thead>
    <tbody><?php foreach ($page['rows'] as $i): $od = in_array($i['status'], ['pending', 'partially_paid', 'overdue'], true) && $i['due_date'] < today(); ?>
      <tr data-href="<?= e(url('payments/invoice', ['id' => $i['id']])) ?>" class="cursor-pointer">
        <td data-label="Invoice"><a class="cell-title" href="<?= e(url('payments/invoice', ['id' => $i['id']])) ?>"><?= e($i['invoice_number']) ?></a><span class="cell-sub"><?= e($i['order_number']) ?></span></td>
        <td data-label="Customer"><?= e($i['bill_name']) ?><span class="cell-sub"><?= e($i['bill_gstin'] ?? '') ?></span></td>
        <td data-label="Date"><?= e(fdate($i['invoice_date'])) ?></td><td data-label="Due"><span class="<?= $od ? 'when overdue' : '' ?>"><?= e(fdate($i['due_date'])) ?></span></td>
        <td data-label="Total" class="num"><?= e(inr($i['grand_total'])) ?></td><td data-label="Paid" class="num"><?= e(inr($i['amount_paid'])) ?></td>
        <td data-label="Balance" class="num fw-600 <?= (float)$i['balance_due'] > 0 && $i['status'] !== 'cancelled' ? 'text-danger' : '' ?>"><?= e(inr($i['balance_due'])) ?></td>
        <td data-label="Status"><?= $od && $i['status'] !== 'overdue' ? '<span class="badge-soft tone-danger">Overdue</span>' : badge('invoice_status', $i['status']) ?></td>
      </tr>
    <?php endforeach; ?></tbody>
  </table></div>
  <?php partial('pagination', ['p' => $page]); ?>
  <?php else: ?>
  <div class="table-responsive"><table class="table table-hover table-stack align-middle">
    <thead><tr><th>Receipt</th><th>Date</th><th>Customer / order</th><th>Method</th><th>Reference</th><th>Type</th><th class="num">Amount</th><th>Recorded by</th></tr></thead>
    <tbody><?php foreach ($page['rows'] as $p): $void = $p['status'] === 'void'; ?>
      <tr class="<?= $void ? 'text-body-secondary text-decoration-line-through' : '' ?>">
        <td data-label="Receipt"><a class="cell-title" href="<?= e(url('payments/receipt', ['id' => $p['id']])) ?>" target="_blank"><?= e($p['receipt_number']) ?></a></td>
        <td data-label="Date"><?= e(fdate($p['payment_date'])) ?></td>
        <td data-label="Customer"><?= e($p['bill_name']) ?><span class="cell-sub"><a href="<?= e(url('orders/view', ['id' => $p['order_id']])) ?>"><?= e($p['order_number']) ?></a><?= $p['invoice_number'] ? ' · ' . e($p['invoice_number']) : '' ?></span></td>
        <td data-label="Method"><?= e(lists('payment_method')[$p['method']] ?? '') ?></td><td data-label="Reference"><?= e($p['reference_no'] ?? '—') ?></td>
        <td data-label="Type"><?= badge('payment_type', $p['payment_type']) ?><?= $void ? ' <span class="badge-soft tone-muted" title="' . e($p['void_reason']) . '">Void</span>' : '' ?></td>
        <td data-label="Amount" class="num fw-600"><?= $p['payment_type'] === 'refund' ? '− ' : '' ?><?= e(inr($p['amount'])) ?></td>
        <td data-label="Recorded by"><?= e($p['recorder'] ?? '—') ?></td>
      </tr>
    <?php endforeach; ?></tbody>
  </table></div>
  <?php partial('pagination', ['p' => $page]); ?>
  <?php endif; ?>
</div>
