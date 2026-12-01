<?php
$methods = ['manual' => 'Manual', 'bulk' => 'Bulk transfer', 'round_robin' => 'Round-robin', 'import' => 'Import', 'api' => 'Website / API', 'system' => 'Automatic'];
$hasFilters = (bool)array_filter(array_diff_key($_GET, ['r' => 1, 'page' => 1, 'per_page' => 1]));
?>
<div class="page-head">
  <div>
    <div class="crumbs"><a href="<?= e(url('leads')) ?>">Leads</a><i class="fa-solid fa-chevron-right"></i>Transfer history</div>
    <p class="brand-kicker mb-1">Sales &amp; CRM</p>
    <h1 class="page-title">Lead transfer history</h1>
    <p class="page-sub">Every assignment and transfer with who made it and why. Each lead keeps its notes, follow-ups and quotations when it moves.</p>
  </div>
  <div class="page-actions">
    <?php if (Auth::can('leads.assign')): ?><a href="<?= e(url('leads')) ?>" class="btn btn-primary"><i class="fa-solid fa-right-left"></i> Transfer leads</a><?php endif; ?>
  </div>
</div>

<div class="card">
  <form class="filters" method="get" action="<?= e(url('leads/transfers')) ?>">
    <?php if (!config('pretty_urls', true)): ?><input type="hidden" name="r" value="leads/transfers"><?php endif; ?>
    <div class="f-search"><label for="tq">Lead</label><input id="tq" type="search" name="q" class="form-control form-control-sm" value="<?= e((string)input('q', '')) ?>" placeholder="Name, lead ID or mobile"></div>
    <div class="f-item"><label for="tu">Executive (from or to)</label><select id="tu" name="user_id" class="form-select form-select-sm"><?= options($users, input('user_id'), 'Anyone') ?></select></div>
    <div class="f-item"><label for="tm">How</label><select id="tm" name="method" class="form-select form-select-sm"><?= options($methods, input('method'), 'Any') ?></select></div>
    <div class="f-item"><label for="tf">From</label><input id="tf" type="date" name="from" class="form-control form-control-sm" value="<?= e((string)input('from', '')) ?>"></div>
    <div class="f-item"><label for="tt">To</label><input id="tt" type="date" name="to" class="form-control form-control-sm" value="<?= e((string)input('to', '')) ?>"></div>
    <div class="f-item f-actions">
      <button class="btn btn-sm btn-primary" type="submit"><i class="fa-solid fa-magnifying-glass"></i> Apply</button>
      <?php if ($hasFilters): ?><a class="btn btn-sm btn-light" href="<?= e(url('leads/transfers')) ?>">Reset</a><?php endif; ?>
    </div>
  </form>

  <?php if (!$page['rows']): ?>
    <?= empty_state($hasFilters ? 'No transfers match these filters' : 'No transfers yet', $hasFilters ? 'Try a wider date range or another executive.' : 'When leads are assigned or moved between executives, each move is listed here.', 'fa-solid fa-right-left') ?>
  <?php else: ?>
  <div class="table-responsive">
    <table class="table table-stack align-middle">
      <thead><tr><th>When</th><th>Lead</th><th>From</th><th>To</th><th>By</th><th>How</th><th>Reason</th></tr></thead>
      <tbody>
      <?php foreach ($page['rows'] as $r): ?>
        <tr>
          <td data-label="When" class="text-nowrap"><?= e(fdatetime($r['created_at'])) ?></td>
          <td data-label="Lead">
            <a class="cell-title" href="<?= e(url('leads/view', ['id' => $r['lead_id']])) ?>"><?= e($r['full_name']) ?></a>
            <span class="cell-sub"><?= e($r['lead_code']) ?><?= $r['company_name'] ? ' · ' . e($r['company_name']) : '' ?></span>
          </td>
          <td data-label="From"><?= e($r['from_name'] ?? 'Unassigned') ?></td>
          <td data-label="To"><?= e($r['to_name'] ?? 'Unassigned') ?></td>
          <td data-label="By"><?= e($r['by_name'] ?? 'System') ?></td>
          <td data-label="How"><span class="badge text-bg-light"><?= e($methods[$r['method']] ?? $r['method']) ?></span></td>
          <td data-label="Reason"><?= $r['note'] ? e($r['note']) : '<span class="text-body-secondary">None given</span>' ?></td>
        </tr>
      <?php endforeach; ?>
      </tbody>
    </table>
  </div>
  <?php partial('pagination', ['p' => $page]); ?>
  <?php endif; ?>
</div>
