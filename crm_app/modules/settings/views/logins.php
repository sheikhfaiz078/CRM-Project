<?php include __DIR__ . '/_nav.php'; ?>
<?php if ($locked): ?>
<div class="card mb-4"><div class="card-header"><h6>Temporarily locked accounts</h6></div><ul class="list-rows">
  <?php foreach ($locked as $l): ?><li><div class="lr-main"><span class="lr-title"><?= e($l['name']) ?></span><span class="lr-sub"><?= e($l['email']) ?> · locked until <?= e(fdatetime($l['locked_until'])) ?></span></div><?php if (Auth::can('users.manage')): ?><button class="btn btn-sm btn-light" data-post="<?= e(url('settings/unlock')) ?>" data-params='<?= e(json_encode(['id' => $l['id']])) ?>'>Unlock</button><?php endif; ?></li><?php endforeach; ?>
</ul></div>
<?php endif; ?>
<div class="card">
  <div class="card-header"><h6>Login history</h6><span class="sub">Every sign-in attempt, successful or not</span></div>
  <form method="get" class="filters">
    <?php if (!config('pretty_urls', true)): ?><input type="hidden" name="r" value="settings/logins"><?php endif; ?>
    <div class="f-search"><label>Email or IP</label><input type="search" name="q" value="<?= e(input('q', '')) ?>" class="form-control form-control-sm"></div>
    <div class="f-item"><label>Result</label><select name="result" class="form-select form-select-sm" data-autosubmit><?= options(['failed' => 'Failed only'], input('result'), 'All') ?></select></div>
  </form>
  <div class="table-responsive"><table class="table table-stack">
    <thead><tr><th>When</th><th>Email</th><th>User</th><th>IP address</th><th>Result</th><th>Browser</th></tr></thead>
    <tbody><?php foreach ($page['rows'] as $h): ?><tr>
      <td data-label="When" class="text-nowrap"><?= e(fdatetime($h['created_at'])) ?></td><td data-label="Email"><?= e($h['email']) ?></td><td data-label="User"><?= e($h['name'] ?? '—') ?></td><td data-label="IP"><?= e($h['ip_address']) ?></td>
      <td data-label="Result"><?= $h['success'] ? '<span class="badge-soft tone-success">Success</span>' : '<span class="badge-soft tone-danger">' . e(str_replace('_', ' ', (string)$h['reason'])) . '</span>' ?></td>
      <td data-label="Browser" class="small text-body-secondary"><?= e(str_limit($h['user_agent'] ?? '', 60)) ?></td>
    </tr><?php endforeach; ?></tbody>
  </table></div>
  <?php partial('pagination', ['p' => $page]); ?>
</div>
</div></div>
