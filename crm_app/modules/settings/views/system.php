<?php include __DIR__ . '/_nav.php'; ?>
<div class="card mb-4">
  <div class="card-header"><h6>Server checks</h6></div>
  <div class="table-responsive"><table class="table align-middle">
    <tbody><?php foreach ($checks as $k => $v): $bad = str_contains((string)$v, 'Missing') || str_contains((string)$v, 'YES') || str_contains((string)$v, 'ON') || str_starts_with((string)$v, 'No'); ?>
      <tr><th class="fw-600 text-ink" style="width:40%"><?= e($k) ?></th><td class="<?= $bad ? 'text-danger fw-600' : '' ?>"><?= e($v) ?></td></tr>
    <?php endforeach; ?>
      <tr><th class="fw-600 text-ink">Reminder cron last ran</th><td class="<?= !$cronLast || strtotime($cronLast) < time() - 3600 ? 'text-danger fw-600' : '' ?>"><?= $cronLast ? e(fdatetime($cronLast)) . ' (' . e(time_ago($cronLast)) . ')' : 'Never – set up the cron job (docs/DEPLOYMENT-HOSTINGER.md, step 11)' ?></td></tr>
    </tbody>
  </table></div>
</div>
<div class="card"><div class="card-header"><h6>Records</h6></div><div class="card-body"><div class="stat-strip border rounded-3">
  <?php foreach ($counts as $k => $v): ?><div><small><?= e(ucfirst($k)) ?></small><strong><?= num($v) ?></strong></div><?php endforeach; ?>
</div><p class="small text-body-secondary mt-3 mb-0">GymSales CRM v<?= e(APP_VERSION) ?> · PHP <?= e(PHP_VERSION) ?></p></div></div>
</div></div>
