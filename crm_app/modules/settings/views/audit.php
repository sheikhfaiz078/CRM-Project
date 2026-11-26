<?php include __DIR__ . '/_nav.php'; ?>
<div class="card">
  <div class="card-header"><h6>Audit log</h6><span class="sub">Financial records, deletions, permissions, settings, exports and sign-in events</span></div>
  <form method="get" class="filters">
    <?php if (!config('pretty_urls', true)): ?><input type="hidden" name="r" value="settings/audit"><?php endif; ?>
    <div class="f-item"><label>Record type</label><select name="entity" class="form-select form-select-sm"><?= options(array_combine($entities, $entities) ?: [], input('entity'), 'All') ?></select></div>
    <div class="f-item"><label>Action</label><select name="action_name" class="form-select form-select-sm"><?= options(array_combine($actions, $actions) ?: [], input('action_name'), 'All') ?></select></div>
    <div class="f-item"><label>User</label><select name="user_id" class="form-select form-select-sm"><?= options($users, input('user_id'), 'Anyone') ?></select></div>
    <div class="f-item"><label>From</label><input type="date" name="from" value="<?= e(input('from', '')) ?>" class="form-control form-control-sm"></div>
    <div class="f-item"><label>To</label><input type="date" name="to" value="<?= e(input('to', '')) ?>" class="form-control form-control-sm"></div>
    <div class="ms-auto"><button class="btn btn-sm btn-primary" type="submit">Apply</button></div>
  </form>
  <?php if (!$page['rows']): ?><?= empty_state('No audit entries', '', 'fa-solid fa-clipboard-list') ?><?php else: ?>
  <div class="table-responsive"><table class="table table-stack align-middle">
    <thead><tr><th>When</th><th>User</th><th>Action</th><th>Record</th><th>Change</th><th>IP</th></tr></thead>
    <tbody><?php foreach ($page['rows'] as $a): $old = $a['old_values'] ? json_decode($a['old_values'], true) : null; $new = $a['new_values'] ? json_decode($a['new_values'], true) : null; ?>
      <tr>
        <td data-label="When" class="text-nowrap"><?= e(fdatetime($a['created_at'])) ?></td>
        <td data-label="User"><?= e($a['user_name'] ?? 'System') ?></td>
        <td data-label="Action"><span class="badge-soft tone-<?= in_array($a['action'], ['delete', 'void', 'cancel'], true) ? 'danger' : 'neutral' ?>"><?= e($a['action']) ?></span></td>
        <td data-label="Record"><?= e($a['entity_type']) ?><?= $a['entity_id'] ? ' #' . (int)$a['entity_id'] : '' ?></td>
        <td data-label="Change" class="small" style="max-width:420px">
          <?php if ($old): ?><div class="text-danger text-truncate-2" title="<?= e(json_encode($old, JSON_UNESCAPED_UNICODE)) ?>">− <?= e(str_limit(json_encode($old, JSON_UNESCAPED_UNICODE), 180)) ?></div><?php endif; ?>
          <?php if ($new): ?><div class="text-success text-truncate-2" title="<?= e(json_encode($new, JSON_UNESCAPED_UNICODE)) ?>">+ <?= e(str_limit(json_encode($new, JSON_UNESCAPED_UNICODE), 180)) ?></div><?php endif; ?>
        </td>
        <td data-label="IP" class="small"><?= e($a['ip_address'] ?? '') ?></td>
      </tr>
    <?php endforeach; ?></tbody>
  </table></div>
  <?php partial('pagination', ['p' => $page]); ?>
  <?php endif; ?>
</div>
</div></div>
