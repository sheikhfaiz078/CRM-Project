<?php $st = (string)input('status', ''); ?>
<div class="page-head">
  <div><h1 class="page-title">Sales orders</h1><p class="page-sub"><?= num($sum['n']) ?> orders · <?= e(inr($sum['total'])) ?> booked · <?= e(inr($sum['due'])) ?> outstanding</p></div>
  <div class="page-actions"><?php if (Auth::can('quotations.view')): ?><a href="<?= e(url('quotations', ['status' => 'approved'])) ?>" class="btn btn-light"><i class="fa-solid fa-stamp"></i> Approved quotations</a><?php endif; ?></div>
</div>
<div class="card">
  <div class="filter-chips">
    <a class="chip<?= $st === '' ? ' active' : '' ?>" href="<?= e(query_with(['status' => null, 'page' => null])) ?>">All</a>
    <a class="chip<?= $st === 'open' ? ' active' : '' ?>" href="<?= e(query_with(['status' => 'open', 'page' => null])) ?>">Open</a>
    <?php foreach (lists('order_status') as $k => $label): if (empty($counts[$k])) continue; ?><a class="chip<?= $st === $k ? ' active' : '' ?>" href="<?= e(query_with(['status' => $k, 'page' => null])) ?>"><?= e($label) ?> <span class="count"><?= num($counts[$k]) ?></span></a><?php endforeach; ?>
  </div>
  <form method="get" class="filters">
    <?php if (!config('pretty_urls', true)): ?><input type="hidden" name="r" value="orders"><?php endif; ?>
    <?php if ($st !== ''): ?><input type="hidden" name="status" value="<?= e($st) ?>"><?php endif; ?>
    <div class="f-search"><label>Search</label><input type="search" name="q" value="<?= e(input('q', '')) ?>" class="form-control form-control-sm" placeholder="Order number, customer, phone"></div>
    <?php if (Auth::can('orders.view_all')): ?><div class="f-item"><label>Sales owner</label><select name="assigned_to" class="form-select form-select-sm"><?= options($users, input('assigned_to'), 'Anyone') ?></select></div><?php endif; ?>
    <div class="f-item"><label>From</label><input type="date" name="from" value="<?= e(input('from', '')) ?>" class="form-control form-control-sm"></div>
    <div class="f-item"><label>To</label><input type="date" name="to" value="<?= e(input('to', '')) ?>" class="form-control form-control-sm"></div>
    <div class="f-item"><label>Payment</label><select name="balance" class="form-select form-select-sm"><?= options(['1' => 'Balance due'], input('balance'), 'Any') ?></select></div>
    <div class="f-item"><label>Delivery</label><select name="delivery" class="form-select form-select-sm"><?= options(['late' => 'Past expected date'], input('delivery'), 'Any') ?></select></div>
    <div class="d-flex gap-2 ms-auto"><a href="<?= e(url('orders')) ?>" class="btn btn-sm btn-light">Reset</a><button class="btn btn-sm btn-primary" type="submit">Apply</button></div>
  </form>
  <?php if (!$page['rows']): ?>
    <?= empty_state('No orders found', 'Orders are created by converting an approved quotation.', 'fa-solid fa-box') ?>
  <?php else: ?>
  <div class="table-responsive">
    <table class="table table-hover table-stack align-middle">
      <thead><tr><th>Order</th><th>Customer</th><th>Date</th><th>Expected delivery</th><th class="num">Total</th><th class="num">Balance</th><th>Status</th><th>Owner</th></tr></thead>
      <tbody>
      <?php foreach ($page['rows'] as $o): $late = $o['expected_delivery_date'] && $o['expected_delivery_date'] < today() && !in_array($o['status'], ['delivered', 'installation_pending', 'installation_completed', 'closed', 'cancelled'], true); ?>
        <tr data-href="<?= e(url('orders/view', ['id' => $o['id']])) ?>" class="cursor-pointer">
          <td data-label="Order"><a class="cell-title" href="<?= e(url('orders/view', ['id' => $o['id']])) ?>"><?= e($o['order_number']) ?></a><?= (int)$o['installation_required'] ? '<span class="cell-sub"><i class="fa-solid fa-screwdriver-wrench"></i> Installation</span>' : '' ?></td>
          <td data-label="Customer"><?= e($o['bill_name']) ?><span class="cell-sub"><?= e($o['bill_company'] ?? '') ?></span></td>
          <td data-label="Date"><?= e(fdate($o['order_date'])) ?></td>
          <td data-label="Expected"><span class="<?= $late ? 'when overdue' : '' ?>"><?= e(fdate($o['expected_delivery_date'])) ?></span></td>
          <td data-label="Total" class="num"><strong><?= e(inr($o['grand_total'])) ?></strong></td>
          <td data-label="Balance" class="num <?= (float)$o['balance_due'] > 0 && $o['status'] !== 'cancelled' ? 'text-danger fw-600' : '' ?>"><?= e(inr($o['balance_due'])) ?></td>
          <td data-label="Status"><?= badge('order_status', $o['status']) ?></td>
          <td data-label="Owner"><?= e($o['owner'] ?? '—') ?></td>
        </tr>
      <?php endforeach; ?>
      </tbody>
    </table>
  </div>
  <?php partial('pagination', ['p' => $page]); ?>
  <?php endif; ?>
</div>
