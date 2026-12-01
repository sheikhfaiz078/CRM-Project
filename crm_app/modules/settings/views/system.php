<?php include __DIR__ . '/_nav.php'; ?>
<div class="card mb-4">
  <div class="card-header"><h6>Server checks</h6></div>
  <div class="table-responsive"><table class="table align-middle">
    <tbody><?php foreach ($checks as $k => $v): $bad = str_contains((string)$v, 'Missing') || str_contains((string)$v, 'YES') || str_contains((string)$v, 'ON') || str_starts_with((string)$v, 'No'); ?>
      <tr><th class="fw-600 text-ink" style="width:40%"><?= e($k) ?></th><td class="<?= $bad ? 'text-danger fw-600' : '' ?>"><?= e($v) ?></td></tr>
    <?php endforeach; ?>
      <tr><th class="fw-600 text-ink">Reminder cron last ran</th><td class="<?= !$cronLast || strtotime($cronLast) < time() - 3600 ? 'text-danger fw-600' : '' ?>"><?= $cronLast ? e(fdatetime($cronLast)) . ' (' . e(time_ago($cronLast)) . ')' : 'Never. Set up the cron job (docs/HOSTINGER_CRON_SETUP.md)' ?></td></tr>
    </tbody>
  </table></div>
</div>
<div class="card mb-4">
  <div class="card-header"><h6>Scheduled jobs</h6><span class="sub">Hostinger → Advanced → Cron Jobs → every minute</span></div>
  <div class="card-body border-bottom small">
    <label class="form-label small mb-1" for="cronCmd">Cron command</label>
    <div class="input-group input-group-sm"><input id="cronCmd" class="form-control" readonly value="<?= e($cronCommand) ?>"><button class="btn btn-light" type="button" data-copy="<?= e($cronCommand) ?>" aria-label="Copy cron command"><i class="fa-regular fa-copy"></i></button></div>
    <div class="form-text">If hPanel shows a different PHP path, use that one. Full steps: docs/HOSTINGER_CRON_SETUP.md.</div>
  </div>
  <div class="table-responsive"><table class="table table-stack align-middle mb-0">
    <thead><tr><th>Job</th><th>Runs every</th><th>Last run</th><th>Result</th><th>Last success</th></tr></thead>
    <tbody><?php foreach ($jobs as $name => $j): $last = $j['last']; ?><tr>
      <td data-label="Job"><code><?= e($name) ?></code><span class="cell-sub"><?= e($j['desc']) ?></span></td>
      <td data-label="Runs every" class="small"><?= $j['every'] >= 86400 ? 'day' : ($j['every'] >= 3600 ? ($j['every'] / 3600) . ' h' : ($j['every'] / 60) . ' min') ?></td>
      <td data-label="Last run" class="small"><?= $last ? e(fdatetime($last['started_at'])) : 'Never' ?></td>
      <td data-label="Result"><?php if ($last): ?><span class="badge-soft tone-<?= ['ok' => 'success', 'failed' => 'danger', 'running' => 'info', 'skipped' => 'neutral'][$last['status']] ?? 'neutral' ?>"><?= e($last['status']) ?></span><?php if ($last['error']): ?><span class="cell-sub text-danger"><?= e(str_limit((string)$last['error'], 120)) ?></span><?php endif; ?><?php else: ?>—<?php endif; ?></td>
      <td data-label="Last success" class="small <?= $j['late'] ? 'text-danger fw-600' : '' ?>"><?= $j['last_ok'] ? e(time_ago((string)$j['last_ok'])) : 'Never' ?><?= $j['late'] ? ' · not running on time' : '' ?></td>
    </tr><?php endforeach; ?></tbody>
  </table></div>
</div>
<div class="card"><div class="card-header"><h6>Records</h6></div><div class="card-body"><div class="stat-strip border rounded-3">
  <?php foreach ($counts as $k => $v): ?><div><small><?= e(ucfirst($k)) ?></small><strong><?= num($v) ?></strong></div><?php endforeach; ?>
</div><p class="small text-body-secondary mt-3 mb-0">Avon Fitness CRM v<?= e(APP_VERSION) ?> · PHP <?= e(PHP_VERSION) ?></p></div></div>
</div></div>
