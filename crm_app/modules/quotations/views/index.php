<?php $st = (string)input('status', ''); ?>
<div class="page-head">
  <div><h1 class="page-title">Quotations</h1><p class="page-sub"><?= num($sum['n']) ?> quotation<?= (int)$sum['n'] === 1 ? '' : 's' ?> · <?= e(inr($sum['total'])) ?> total value</p></div>
  <div class="page-actions"><?php if (Auth::can('quotations.create')): ?><a href="<?= e(url('quotations/create')) ?>" class="btn btn-primary"><i class="fa-solid fa-plus"></i> New quotation</a><?php endif; ?></div>
</div>
<div class="card">
  <div class="filter-chips">
    <a class="chip<?= $st === '' ? ' active' : '' ?>" href="<?= e(query_with(['status' => null, 'page' => null])) ?>">All</a>
    <a class="chip<?= $st === 'open' ? ' active' : '' ?>" href="<?= e(query_with(['status' => 'open', 'page' => null])) ?>">Open</a>
    <?php foreach (lists('quote_status') as $k => $label): ?><a class="chip<?= $st === $k ? ' active' : '' ?>" href="<?= e(query_with(['status' => $k, 'page' => null])) ?>"><?= e($label) ?> <span class="count"><?= num($counts[$k] ?? 0) ?></span></a><?php endforeach; ?>
  </div>
  <form method="get" class="filters">
    <?php if (!config('pretty_urls', true)): ?><input type="hidden" name="r" value="quotations"><?php endif; ?>
    <?php if ($st !== ''): ?><input type="hidden" name="status" value="<?= e($st) ?>"><?php endif; ?>
    <div class="f-search"><label>Search</label><input type="search" name="q" value="<?= e(input('q', '')) ?>" class="form-control form-control-sm" placeholder="Number, customer, phone, subject"></div>
    <?php if (Auth::can('quotations.view_all')): ?><div class="f-item"><label>Owner</label><select name="assigned_to" class="form-select form-select-sm"><?= options($users, input('assigned_to'), 'Anyone') ?></select></div><?php endif; ?>
    <div class="f-item"><label>From</label><input type="date" name="from" value="<?= e(input('from', '')) ?>" class="form-control form-control-sm"></div>
    <div class="f-item"><label>To</label><input type="date" name="to" value="<?= e(input('to', '')) ?>" class="form-control form-control-sm"></div>
    <div class="d-flex gap-2 ms-auto"><a href="<?= e(url('quotations')) ?>" class="btn btn-sm btn-light">Reset</a><button class="btn btn-sm btn-primary" type="submit">Apply</button></div>
  </form>
  <?php if (!$page['rows']): ?>
    <?= empty_state('No quotations found', 'Create a quotation from a lead, a customer, or here.', 'fa-solid fa-file-invoice') ?>
  <?php else: ?>
  <div class="table-responsive">
    <table class="table table-hover table-stack align-middle">
      <thead><tr><th>Quotation</th><th>Customer</th><th>Date</th><th>Valid until</th><th class="num">Amount</th><th>Status</th><th>Owner</th><th class="col-actions"></th></tr></thead>
      <tbody>
      <?php foreach ($page['rows'] as $q): $expiring = in_array($q['status'], ['sent', 'viewed', 'negotiation'], true) && $q['valid_until'] < date('Y-m-d', strtotime('+3 days')); ?>
        <tr data-href="<?= e(url('quotations/view', ['id' => $q['id']])) ?>" class="cursor-pointer">
          <td data-label="Quotation"><a class="cell-title" href="<?= e(url('quotations/view', ['id' => $q['id']])) ?>"><?= e($q['quote_number']) ?></a><span class="cell-sub"><?= e(str_limit($q['subject'] ?? '', 40)) ?></span></td>
          <td data-label="Customer"><?= e($q['bill_name']) ?><span class="cell-sub"><?= e($q['bill_company'] ?? '') ?></span></td>
          <td data-label="Date"><?= e(fdate($q['quote_date'])) ?></td>
          <td data-label="Valid until"><span class="<?= $expiring ? 'when overdue' : '' ?>"><?= e(fdate($q['valid_until'])) ?></span></td>
          <td data-label="Amount" class="num"><strong><?= e(inr($q['grand_total'])) ?></strong></td>
          <td data-label="Status"><?= badge('quote_status', $q['status']) ?><?= $q['view_count'] ? '<span class="cell-sub"><i class="fa-regular fa-eye"></i> ' . (int)$q['view_count'] . '</span>' : '' ?></td>
          <td data-label="Owner"><?= e($q['owner'] ?? '—') ?></td>
          <td class="col-actions"><a class="icon-btn" href="<?= e(url('quotations/pdf', ['id' => $q['id']])) ?>" title="PDF / print" target="_blank"><i class="fa-regular fa-file-pdf"></i></a></td>
        </tr>
      <?php endforeach; ?>
      </tbody>
    </table>
  </div>
  <?php partial('pagination', ['p' => $page]); ?>
  <?php endif; ?>
</div>
