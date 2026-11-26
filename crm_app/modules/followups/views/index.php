<?php $tabs = ['today' => "Today's follow-ups", 'upcoming' => 'Upcoming', 'overdue' => 'Overdue', 'completed' => 'Completed', 'all' => 'All']; ?>
<div class="page-head">
  <div>
    <h1 class="page-title">Follow-ups</h1>
    <p class="page-sub">Calls, WhatsApp, e-mails, demos and meetings. Missed follow-ups stay overdue until someone records what happened.</p>
  </div>
  <div class="page-actions">
    <?php if (Auth::can('followups.manage')): ?><button class="btn btn-primary" data-modal="<?= e(url('followups/form')) ?>"><i class="fa-regular fa-calendar-plus"></i> Schedule follow-up</button><?php endif; ?>
  </div>
</div>

<section class="kpi-grid section-gap">
  <a class="kpi tone-warning" href="<?= e(url('followups', ['tab' => 'today'])) ?>"><div class="kpi-label"><i class="fa-regular fa-calendar"></i>Due today</div><div class="kpi-value"><?= num($counts['today']) ?></div></a>
  <a class="kpi tone-danger" href="<?= e(url('followups', ['tab' => 'overdue'])) ?>"><div class="kpi-label"><i class="fa-solid fa-clock-rotate-left"></i>Overdue</div><div class="kpi-value"><?= num($counts['overdue']) ?></div></a>
  <a class="kpi tone-info" href="<?= e(url('followups', ['tab' => 'upcoming'])) ?>"><div class="kpi-label"><i class="fa-regular fa-calendar-days"></i>Upcoming</div><div class="kpi-value"><?= num($counts['upcoming']) ?></div></a>
</section>

<div class="card">
  <div class="card-header pb-0 border-0">
    <ul class="nav nav-tabs-line w-100">
      <?php foreach ($tabs as $k => $label): ?>
        <li class="nav-item"><a class="nav-link<?= $tab === $k ? ' active' : '' ?>" href="<?= e(url('followups', array_filter(['tab' => $k, 'assigned_to' => input('assigned_to'), 'type' => input('type')]))) ?>"><?= e($label) ?><?php if (isset($counts[$k])): ?> <span class="pill-count"><?= (int)$counts[$k] ?></span><?php endif; ?></a></li>
      <?php endforeach; ?>
    </ul>
  </div>
  <form method="get" class="filters">
    <?php if (!config('pretty_urls', true)): ?><input type="hidden" name="r" value="followups"><?php endif; ?>
    <input type="hidden" name="tab" value="<?= e($tab) ?>">
    <div class="f-item"><label>Type</label><select name="type" class="form-select form-select-sm" data-autosubmit><?= options(lists('followup_type'), input('type'), 'All types') ?></select></div>
    <?php if (Auth::can('followups.view_all')): ?><div class="f-item"><label>Assigned to</label><select name="assigned_to" class="form-select form-select-sm" data-autosubmit><?= options($users, input('assigned_to'), 'Everyone') ?></select></div><?php endif; ?>
  </form>
  <?php if (!$page['rows']): ?>
    <?= empty_state($tab === 'overdue' ? 'No overdue follow-ups' : 'Nothing here', $tab === 'today' ? 'No follow-ups are due today.' : '', 'fa-regular fa-calendar-check') ?>
  <?php else: ?>
  <div class="table-responsive">
    <table class="table table-hover table-stack align-middle">
      <thead><tr><th>When</th><th>Lead / customer</th><th>Type</th><th>Purpose / outcome</th><th>Assigned</th><th>Status</th><th class="col-actions"></th></tr></thead>
      <tbody>
      <?php foreach ($page['rows'] as $f):
          $name = $f['lead_name'] ?: $f['customer_name'];
          $phone = $f['lead_mobile'] ?: $f['customer_mobile'];
          $link = $f['lead_id'] ? url('leads/view', ['id' => $f['lead_id']]) : url('customers/view', ['id' => $f['customer_id']]);
          $over = $f['status'] === 'pending' && strtotime($f['scheduled_at']) < time(); ?>
        <tr>
          <td data-label="When"><span class="when <?= $over ? 'overdue' : (date('Y-m-d', strtotime($f['scheduled_at'])) === today() ? 'today' : '') ?>"><?= e(fdatetime($f['scheduled_at'])) ?></span><?= $over ? '<span class="cell-sub text-danger">' . e(human_span(time() - strtotime($f['scheduled_at']))) . ' late</span>' : '' ?></td>
          <td data-label="Lead / customer"><a href="<?= e($link) ?>" class="cell-title"><?= e($name) ?></a><span class="cell-sub"><?= e($f['lead_code'] ?? 'Customer') ?> · <?= e($phone) ?></span></td>
          <td data-label="Type"><i class="<?= e(followup_icon($f['followup_type'])) ?> text-accent me-1"></i><?= e(lists('followup_type')[$f['followup_type']]) ?></td>
          <td data-label="Purpose"><?= e($f['purpose'] ?? '') ?><?php if ($f['outcome']): ?><span class="cell-sub"><?= e($f['outcome']) ?><?= $f['completion_notes'] ? ' – ' . e(str_limit($f['completion_notes'], 80)) : '' ?></span><?php endif; ?></td>
          <td data-label="Assigned"><?= e($f['assignee'] ?? '—') ?></td>
          <td data-label="Status"><?= $over ? '<span class="badge-soft tone-danger">Overdue</span>' : badge('followup_status', $f['status']) ?></td>
          <td class="col-actions">
            <?php if ($phone): ?><a class="icon-btn" href="tel:<?= e($phone) ?>" title="Call"><i class="fa-solid fa-phone"></i></a><?php endif; ?>
            <?php if (Auth::can('whatsapp.use')): ?><button class="icon-btn wa" data-modal="<?= e(url('whatsapp/compose', $f['lead_id'] ? ['lead_id' => $f['lead_id'], 'followup_id' => $f['id'], 'category' => 'followup'] : ['customer_id' => $f['customer_id'], 'followup_id' => $f['id'], 'category' => 'followup'])) ?>" title="WhatsApp"><i class="fa-brands fa-whatsapp"></i></button><?php endif; ?>
            <?php if ($f['status'] === 'pending' && Auth::can('followups.manage')): ?>
              <button class="btn btn-xs btn-primary" data-modal="<?= e(url('followups/complete', ['id' => $f['id']])) ?>"><i class="fa-solid fa-check"></i> Done</button>
              <button class="btn btn-xs btn-light" data-modal="<?= e(url('followups/reschedule-form', ['id' => $f['id']])) ?>">Reschedule</button>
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
