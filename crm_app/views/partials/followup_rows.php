<?php /** @var array $rows */ ?>
<div class="table-responsive">
  <table class="table table-stack align-middle">
    <thead><tr><th>When</th><th>Type</th><th>Purpose / outcome</th><th>Assigned</th><th>Status</th><th class="col-actions"></th></tr></thead>
    <tbody>
    <?php foreach ($rows as $f):
        $over = $f['status'] === 'pending' && strtotime($f['scheduled_at']) < time(); ?>
      <tr>
        <td data-label="When"><span class="when <?= $over ? 'overdue' : '' ?>"><?= e(fdatetime($f['scheduled_at'])) ?></span><?= $over ? '<span class="cell-sub text-danger">Overdue ' . e(human_span(time() - strtotime($f['scheduled_at']))) . '</span>' : '' ?></td>
        <td data-label="Type"><i class="<?= e(followup_icon($f['followup_type'])) ?> text-accent me-1"></i><?= e(lists('followup_type')[$f['followup_type']] ?? '') ?></td>
        <td data-label="Purpose"><?= e($f['purpose'] ?? '') ?><?php if ($f['outcome'] || $f['completion_notes']): ?><span class="cell-sub"><?= e(trim(($f['outcome'] ?? '') . ' ' . ($f['completion_notes'] ? '– ' . $f['completion_notes'] : ''))) ?></span><?php endif; ?></td>
        <td data-label="Assigned"><?= e($f['assignee'] ?? '—') ?></td>
        <td data-label="Status"><?= $over ? '<span class="badge-soft tone-danger">Overdue</span>' : badge('followup_status', $f['status']) ?></td>
        <td class="col-actions">
          <?php if ($f['status'] === 'pending' && Auth::can('followups.manage')): ?>
            <button class="btn btn-xs btn-primary" data-modal="<?= e(url('followups/complete', ['id' => $f['id']])) ?>"><i class="fa-solid fa-check"></i> Done</button>
            <button class="btn btn-xs btn-light" data-modal="<?= e(url('followups/reschedule-form', ['id' => $f['id']])) ?>">Reschedule</button>
            <button class="icon-btn danger" data-post="<?= e(url('followups/cancel')) ?>" data-params='<?= e(json_encode(['id' => $f['id']])) ?>' data-prompt="Reason for cancelling" data-confirm-title="Cancel follow-up" data-danger title="Cancel"><i class="fa-solid fa-xmark"></i></button>
          <?php endif; ?>
        </td>
      </tr>
    <?php endforeach; ?>
    </tbody>
  </table>
</div>
