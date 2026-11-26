<?php $tabs = ['mine' => 'My open tasks', 'open' => 'All open', 'overdue' => 'Overdue', 'done' => 'Completed', 'all' => 'All']; ?>
<div class="page-head">
  <div><h1 class="page-title">Tasks</h1><p class="page-sub">Internal to-dos linked to leads, customers, quotations, orders and service jobs.</p></div>
  <div class="page-actions"><?php if (Auth::can('tasks.manage')): ?><button class="btn btn-primary" data-modal="<?= e(url('tasks/form')) ?>"><i class="fa-solid fa-plus"></i> New task</button><?php endif; ?></div>
</div>
<div class="card">
  <div class="card-header pb-0 border-0">
    <ul class="nav nav-tabs-line w-100">
      <?php foreach ($tabs as $k => $label): ?><li class="nav-item"><a class="nav-link<?= $tab === $k ? ' active' : '' ?>" href="<?= e(url('tasks', ['tab' => $k])) ?>"><?= e($label) ?></a></li><?php endforeach; ?>
    </ul>
  </div>
  <form method="get" class="filters">
    <?php if (!config('pretty_urls', true)): ?><input type="hidden" name="r" value="tasks"><?php endif; ?>
    <input type="hidden" name="tab" value="<?= e($tab) ?>">
    <div class="f-item"><label>Priority</label><select name="priority" class="form-select form-select-sm" data-autosubmit><?= options(lists('task_priority'), input('priority'), 'Any') ?></select></div>
    <?php if (Auth::can('tasks.view_all')): ?><div class="f-item"><label>Assigned to</label><select name="assigned_to" class="form-select form-select-sm" data-autosubmit><?= options($users, input('assigned_to'), 'Everyone') ?></select></div><?php endif; ?>
  </form>
  <?php if (!$page['rows']): ?>
    <?= empty_state('No tasks here', 'Create tasks for layouts, site visits, approvals and anything else your team must not forget.', 'fa-solid fa-list-check') ?>
  <?php else: ?>
  <div class="table-responsive">
    <table class="table table-hover table-stack align-middle">
      <thead><tr><th class="col-check"></th><th>Task</th><th>Related to</th><th>Priority</th><th>Due</th><th>Assigned</th><th>Status</th><th class="col-actions"></th></tr></thead>
      <tbody>
      <?php foreach ($page['rows'] as $t): $late = in_array($t['status'], ['open', 'in_progress'], true) && $t['due_at'] && strtotime($t['due_at']) < time(); ?>
        <tr>
          <td class="col-check"><?php if (Auth::can('tasks.manage') && $t['status'] !== 'done'): ?><button class="icon-btn" data-post="<?= e(url('tasks/status')) ?>" data-params='<?= e(json_encode(['id' => $t['id'], 'status' => 'done'])) ?>' title="Mark done"><i class="fa-regular fa-circle"></i></button><?php elseif ($t['status'] === 'done'): ?><span class="icon-btn text-success"><i class="fa-solid fa-circle-check"></i></span><?php endif; ?></td>
          <td data-label="Task"><span class="cell-title<?= $t['status'] === 'done' ? ' text-decoration-line-through' : '' ?>"><?= e($t['title']) ?></span><?= $t['description'] ? '<span class="cell-sub">' . e(str_limit($t['description'], 90)) . '</span>' : '' ?></td>
          <td data-label="Related"><?= $t['related'] ? '<a href="' . e($t['related'][1]) . '">' . e($t['related'][0]) . '</a>' : '—' ?></td>
          <td data-label="Priority"><?= badge('task_priority', $t['priority']) ?></td>
          <td data-label="Due"><span class="when <?= $late ? 'overdue' : '' ?>"><?= $t['due_at'] ? e(fdatetime($t['due_at'])) : '—' ?></span></td>
          <td data-label="Assigned"><?= e($t['assignee'] ?? '—') ?></td>
          <td data-label="Status"><?= badge('task_status', $t['status']) ?></td>
          <td class="col-actions">
            <?php if (Auth::can('tasks.manage')): ?>
              <?php if ($t['status'] === 'open'): ?><button class="btn btn-xs btn-light" data-post="<?= e(url('tasks/status')) ?>" data-params='<?= e(json_encode(['id' => $t['id'], 'status' => 'in_progress'])) ?>'>Start</button><?php endif; ?>
              <button class="icon-btn" data-modal="<?= e(url('tasks/form', ['id' => $t['id']])) ?>" title="Edit"><i class="fa-solid fa-pen"></i></button>
              <button class="icon-btn danger" data-post="<?= e(url('tasks/delete')) ?>" data-params='<?= e(json_encode(['id' => $t['id']])) ?>' data-confirm="Delete this task?" data-danger title="Delete"><i class="fa-solid fa-trash"></i></button>
            <?php endif; ?>
          </td>
        </tr>
      <?php endforeach; ?>
      </tbody>
    </table>
  </div>
  <?php partial('pagination', ['p' => $page]); ?>
  <?php endif; ?>
</div>
