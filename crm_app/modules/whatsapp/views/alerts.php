<?php
/** @var array $page @var array $counts @var ?string $status */
include __DIR__ . '/_tabs.php';
$tone = ['pending' => 'warning', 'sent' => 'success', 'failed' => 'danger', 'cancelled' => 'neutral'];
$label = ['pending' => 'Waiting', 'sent' => 'Sent', 'failed' => 'Failed', 'cancelled' => 'Cancelled'];
?>
<div class="d-flex justify-content-between align-items-start flex-wrap gap-3 mb-3">
  <p class="text-body-secondary mb-0 wa-intro">WhatsApp alerts to team leaders and managers when a lead has no recorded first call. Alerts that cannot be sent are tried again after 1, 5, 15 and 60 minutes. Delivered and read ticks come from Meta.</p>
  <?php if (Auth::can('whatsapp.manage') && !empty($counts['failed'])): ?>
  <button class="btn btn-sm btn-primary" data-post="<?= e(url('whatsapp/alert-retry')) ?>" data-confirm="Send all <?= num($counts['failed']) ?> failed alerts again?" data-confirm-text="Retry"><i class="fa-solid fa-rotate-right"></i> Retry all failed</button>
  <?php endif; ?>
</div>
<div class="card">
<div class="filter-chips">
  <a class="chip<?= !$status ? ' active' : '' ?>" href="<?= e(url('whatsapp/alerts')) ?>">All <span class="count"><?= num(array_sum($counts)) ?></span></a>
  <?php foreach ($label as $k => $l): ?><a class="chip<?= $status === $k ? ' active' : '' ?>" href="<?= e(url('whatsapp/alerts', ['status' => $k])) ?>"><?= e($l) ?> <span class="count"><?= num($counts[$k] ?? 0) ?></span></a><?php endforeach; ?>
</div>
  <?php if (!$page['rows']): ?>
    <?= empty_state('No team alerts yet', 'Alerts appear here when a lead passes its first-call deadline without a recorded call.', 'fa-regular fa-bell') ?>
  <?php else: ?>
  <div class="table-responsive"><table class="table table-stack align-middle mb-0">
    <thead><tr><th>Queued</th><th>Recipient</th><th>Lead</th><th>Template</th><th>Status</th><th>Meta delivery</th><th class="num">Tries</th><th>Details</th><th></th></tr></thead>
    <tbody><?php foreach ($page['rows'] as $r): ?><tr>
      <td data-label="Queued" class="text-nowrap small"><?= e(fdatetime($r['created_at'])) ?></td>
      <td data-label="Recipient"><?= e($r['recipient'] ?? '—') ?><small class="d-block text-body-secondary"><?= e($r['phone']) ?></small></td>
      <td data-label="Lead"><?php if ($r['lead_id']): ?><a href="<?= e(url('leads/view', ['id' => $r['lead_id']])) ?>"><?= e($r['lead_code']) ?></a><small class="d-block text-body-secondary"><?= e($r['lead_name']) ?></small><?php else: ?>—<?php endif; ?></td>
      <td data-label="Template" class="small"><code><?= e($r['template_name']) ?></code></td>
      <td data-label="Status"><span class="badge-soft tone-<?= e($tone[$r['status']] ?? 'neutral') ?>"><?= e($label[$r['status']] ?? $r['status']) ?></span><?php if ($r['sent_at']): ?><small class="d-block text-body-secondary"><?= e(fdatetime($r['sent_at'])) ?></small><?php endif; ?></td>
      <td data-label="Meta delivery" class="small"><?= $r['delivery'] ? e(ucfirst($r['delivery'])) . ($r['delivery_at'] ? '<small class="d-block text-body-secondary">' . e(fdatetime($r['delivery_at'])) . '</small>' : '') : '<span class="text-body-secondary">—</span>' ?></td>
      <td data-label="Tries" class="num"><?= (int)$r['attempts'] ?></td>
      <td data-label="Details" class="small">
        <?php if ($r['wa_message_id']): ?><span class="text-body-secondary">Message ID</span> <code class="text-break"><?= e($r['wa_message_id']) ?></code><?php endif; ?>
        <?php if ($r['last_error'] || $r['delivery_error']): ?><div class="text-danger"><?= e($r['delivery_error'] ?: $r['last_error']) ?></div><?php endif; ?>
        <?php if ($r['status'] === 'pending'): ?><div class="text-body-secondary">Next try <?= e(fdatetime($r['next_attempt_at'])) ?></div><?php endif; ?>
      </td>
      <td class="col-actions"><?php if ($r['status'] === 'failed' && Auth::can('whatsapp.manage')): ?><button class="icon-btn" title="Retry" aria-label="Retry this alert" data-post="<?= e(url('whatsapp/alert-retry')) ?>" data-params='<?= e(json_encode(['id' => (int)$r['id']])) ?>'><i class="fa-solid fa-rotate-right"></i></button><?php endif; ?></td>
    </tr><?php endforeach; ?></tbody>
  </table></div>
  <?= partial('pagination', ['p' => $page]) ?>
  <?php endif; ?>
</div>
