<?php
/** @var array $focus role dashboard data (admin, manager or team_leader) */
$k = $focus['kind'];
$light = fn(array $s) => '<span class="status-light ' . ($s[0] === 'on' ? 'on' : ($s[0] === 'err' ? 'err' : '')) . '"></span>' . e($s[1]);
$leadsUrl = fn(array $q = []) => e(url('leads', $q));
?>
<?php if ($k === 'admin'): ?>
<section class="kpi-grid section-gap" aria-label="Admin overview">
  <a class="kpi feature" href="<?= $leadsUrl() ?>"><div class="kpi-label"><i class="fa-solid fa-users-viewfinder"></i>Total leads</div><div class="kpi-value"><?= num($focus['total']) ?></div><div class="kpi-hint">All time</div></a>
  <a class="kpi tone-info" href="<?= $leadsUrl(['created_from' => today(), 'created_to' => today()]) ?>"><div class="kpi-label"><i class="fa-solid fa-sun"></i>Today’s leads</div><div class="kpi-value"><?= num($focus['today']) ?></div><div class="kpi-hint">Since midnight</div></a>
  <a class="kpi" href="<?= $leadsUrl(['source_id' => DB::val("SELECT id FROM lead_sources WHERE name = 'Facebook Ads'")]) ?>"><div class="kpi-label"><i class="fa-brands fa-facebook"></i>Facebook leads</div><div class="kpi-value"><?= num($focus['facebook']) ?></div><div class="kpi-hint">All time</div></a>
  <a class="kpi" href="<?= $leadsUrl(['source_id' => DB::val("SELECT id FROM lead_sources WHERE name = 'Instagram Ads'")]) ?>"><div class="kpi-label"><i class="fa-brands fa-instagram"></i>Instagram leads</div><div class="kpi-value"><?= num($focus['instagram']) ?></div><div class="kpi-hint">All time</div></a>
  <a class="kpi" href="<?= $leadsUrl(['source_id' => DB::val("SELECT id FROM lead_sources WHERE name = 'Website'")]) ?>"><div class="kpi-label"><i class="fa-solid fa-globe"></i>Website leads</div><div class="kpi-value"><?= num($focus['website']) ?></div><div class="kpi-hint">All time</div></a>
  <a class="kpi <?= $focus['unassigned'] ? 'tone-warning' : '' ?>" href="<?= $leadsUrl(['assigned_to' => 'none', 'status_group' => 'open']) ?>"><div class="kpi-label"><i class="fa-solid fa-user-slash"></i>Unassigned leads</div><div class="kpi-value"><?= num($focus['unassigned']) ?></div><div class="kpi-hint">Open, nobody owns them</div></a>
  <a class="kpi" href="<?= e(url('team')) ?>"><div class="kpi-label"><i class="fa-solid fa-user-tie"></i>Executives</div><div class="kpi-value"><?= num($focus['executives']) ?></div><div class="kpi-hint">Active sales executives</div></a>
  <a class="kpi <?= $focus['overdue_calls'] ? 'tone-danger' : 'tone-success' ?>" href="<?= $leadsUrl(['first_call' => 'overdue']) ?>"><div class="kpi-label"><i class="fa-solid fa-stopwatch"></i>Overdue first calls</div><div class="kpi-value"><?= num($focus['overdue_calls']) ?></div><div class="kpi-hint"><?= num($focus['pending_calls']) ?> waiting for a first call</div></a>
</section>
<div class="card section-gap"><div class="card-body d-flex flex-wrap gap-4 small">
  <a href="<?= e(url('whatsapp/setup')) ?>" class="text-reset"><i class="fa-brands fa-whatsapp me-1"></i><strong>WhatsApp:</strong> <?= $light($focus['whatsapp']) ?></a>
  <a href="<?= e(url('meta')) ?>" class="text-reset"><i class="fa-brands fa-meta me-1"></i><strong>Meta Lead Ads:</strong> <?= $light($focus['meta']) ?></a>
  <a href="<?= e(url('settings/system')) ?>" class="text-reset"><i class="fa-solid fa-clock-rotate-left me-1"></i><strong>Scheduled jobs:</strong> <?= $focus['jobs_late'] ? '<span class="status-light err"></span>Not running: ' . e(implode(', ', $focus['jobs_late'])) : '<span class="status-light on"></span>Running on time' ?></a>
</div></div>

<?php else: ?>
<section class="kpi-grid section-gap" aria-label="<?= $k === 'manager' ? 'Manager' : 'Team leader' ?> overview">
  <a class="kpi feature" href="<?= e(url('team')) ?>"><div class="kpi-label"><i class="fa-solid fa-users"></i><?= $k === 'manager' ? 'My team' : 'My executives' ?></div><div class="kpi-value"><?= num($k === 'manager' ? $focus['team_size'] : $focus['executives']) ?></div><div class="kpi-hint"><?= $k === 'manager' ? num($focus['executives']) . ' executives' : 'Reporting to you' ?></div></a>
  <?php if ($k === 'manager'): ?>
  <a class="kpi tone-info" href="<?= $leadsUrl(['status' => 'new']) ?>"><div class="kpi-label"><i class="fa-solid fa-star"></i>New leads</div><div class="kpi-value"><?= num($focus['new']) ?></div><div class="kpi-hint">Not contacted yet</div></a>
  <?php else: ?>
  <a class="kpi tone-info" href="<?= $leadsUrl(['status_group' => 'open']) ?>"><div class="kpi-label"><i class="fa-solid fa-user-check"></i>Assigned leads</div><div class="kpi-value"><?= num($focus['assigned']) ?></div><div class="kpi-hint">Open leads in your team</div></a>
  <?php endif; ?>
  <a class="kpi tone-warning" href="<?= $leadsUrl(['first_call' => 'pending']) ?>"><div class="kpi-label"><i class="fa-solid fa-phone"></i>Pending calls</div><div class="kpi-value"><?= num($focus['pending_calls']) ?></div><div class="kpi-hint">Waiting for a first call</div></a>
  <a class="kpi <?= $focus['overdue_calls'] ? 'tone-danger' : 'tone-success' ?>" href="<?= $leadsUrl(['first_call' => 'overdue']) ?>"><div class="kpi-label"><i class="fa-solid fa-stopwatch"></i><?= $k === 'manager' ? 'Overdue calls' : 'Overdue leads' ?></div><div class="kpi-value"><?= num($focus['overdue_calls']) ?></div><div class="kpi-hint">No call within <?= num(FirstCallSla::hours()) ?> hours</div></a>
  <?php if ($k === 'team_leader'): ?>
  <a class="kpi" href="<?= e(url('followups')) ?>"><div class="kpi-label"><i class="fa-regular fa-calendar-check"></i>Follow-ups due today</div><div class="kpi-value"><?= num($focus['followups_today']) ?></div><div class="kpi-hint">Including overdue</div></a>
  <?php endif; ?>
</section>

<div class="row g-4 section-gap">
  <div class="<?= $k === 'manager' ? 'col-xl-8' : 'col-12' ?>">
    <div class="card h-100">
      <div class="card-header"><h6><?= $k === 'manager' ? 'Executive performance' : 'My executives today' ?></h6><span class="sub">First calls and calls made today</span></div>
      <?php if (!$focus['performance']): ?><div class="card-body small text-body-secondary">No executives report to you yet. Set “Reports to” on each executive under Sales Team.</div><?php else: ?>
      <div class="table-responsive"><table class="table table-stack align-middle mb-0">
        <thead><tr><th>Executive</th><th class="num">Open leads</th><th class="num">First calls pending</th><th class="num">Overdue</th><th class="num">Calls today</th><th class="num">Answered</th><th class="num">Follow-ups due</th></tr></thead>
        <tbody><?php foreach ($focus['performance'] as $r): ?><tr>
          <td data-label="Executive"><a href="<?= e(url('team/view', ['id' => $r['id']])) ?>"><?= e($r['name']) ?></a></td>
          <td data-label="Open leads" class="num"><?= num($r['open_leads']) ?></td>
          <td data-label="First calls pending" class="num"><?= num($r['pending']) ?></td>
          <td data-label="Overdue" class="num"><?= (int)$r['overdue'] ? '<span class="badge-soft tone-danger">' . num($r['overdue']) . '</span>' : '0' ?></td>
          <td data-label="Calls today" class="num"><?= num($r['calls_today']) ?></td>
          <td data-label="Answered" class="num"><?= num($r['talks_today']) ?></td>
          <td data-label="Follow-ups due" class="num"><?= num($r['followups']) ?></td>
        </tr><?php endforeach; ?></tbody>
      </table></div>
      <?php endif; ?>
    </div>
  </div>
  <?php if ($k === 'manager'): ?>
  <div class="col-xl-4">
    <div class="card h-100">
      <div class="card-header"><h6>WhatsApp alert history</h6><a class="small" href="<?= e(url('whatsapp/alerts')) ?>">View all</a></div>
      <?php if (!$focus['alerts']): ?><div class="card-body small text-body-secondary">No overdue alerts sent to your team yet.</div><?php else: ?>
      <ul class="list-rows">
        <?php foreach ($focus['alerts'] as $a): ?><li class="small d-flex justify-content-between gap-2">
          <span><?= e($a['recipient'] ?? $a['phone']) ?> · <?= e($a['lead_code'] ?? '') ?><span class="d-block text-body-secondary"><?= e(fdatetime($a['created_at'])) ?></span></span>
          <span class="badge-soft tone-<?= ['sent' => 'success', 'failed' => 'danger', 'pending' => 'warning'][$a['status']] ?? 'neutral' ?> align-self-start"><?= e(['sent' => 'Sent', 'failed' => 'Failed', 'pending' => 'Waiting', 'cancelled' => 'Cancelled'][$a['status']] ?? $a['status']) ?></span>
        </li><?php endforeach; ?>
      </ul>
      <?php endif; ?>
    </div>
  </div>
  <?php endif; ?>
  <?php if ($focus['overdue_list']): ?>
  <div class="col-12">
    <div class="card border-danger-subtle">
      <div class="card-header"><h6 class="text-danger"><i class="fa-solid fa-stopwatch me-1"></i>First call overdue</h6><a class="small" href="<?= $leadsUrl(['first_call' => 'overdue']) ?>">All overdue leads</a></div>
      <ul class="list-rows">
        <?php foreach ($focus['overdue_list'] as $o): ?><li class="d-flex justify-content-between flex-wrap gap-2">
          <span><a href="<?= e(url('leads/view', ['id' => $o['id']])) ?>"><?= e($o['full_name']) ?></a> <small class="text-body-secondary"><?= e($o['lead_code']) ?> · <?= e($o['mobile']) ?></small></span>
          <span class="small"><?= e($o['owner'] ?? 'Unassigned') ?> · due <?= e(fdatetime($o['due_at'])) ?></span>
        </li><?php endforeach; ?>
      </ul>
    </div>
  </div>
  <?php endif; ?>
</div>
<?php endif; ?>
