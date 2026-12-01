<div class="page-head">
  <div class="profile-head">
    <?= avatar($u['name'], 'lg') ?>
    <div>
      <div class="crumbs"><a href="<?= e(url('team')) ?>">Sales team</a><i class="fa-solid fa-chevron-right"></i><?= e($u['employee_code'] ?? '') ?></div>
      <h2><?= e($u['name']) ?> <?= badge('active', (string)$u['is_active']) ?></h2>
      <div class="meta-row">
        <span><i class="fa-solid fa-id-badge"></i><?= e($u['role_name']) ?><?= $u['designation'] ? ' · ' . e($u['designation']) : '' ?></span>
        <?php if ($u['department']): ?><span><i class="fa-solid fa-sitemap"></i><?= e($u['department']) ?></span><?php endif; ?>
        <?php if (!empty($u['territory'])): ?><span><i class="fa-solid fa-map-location-dot"></i><?= e($u['territory']) ?></span><?php endif; ?>
        <span><i class="fa-solid fa-envelope"></i><?= e($u['email']) ?></span>
        <?php if ($u['phone']): ?><span><i class="fa-solid fa-phone"></i><?= e($u['phone']) ?></span><?php endif; ?>
        <?php if ($u['manager']): ?><span><i class="fa-solid fa-user-tie"></i>Reports to <?= e($u['manager']) ?></span><?php endif; ?>
        <span><i class="fa-regular fa-calendar"></i>Joined <?= e(fdate($u['joining_date'])) ?></span>
      </div>
    </div>
  </div>
  <?php partial('range_filter', ['key' => $key, 'from' => $from, 'to' => $to, 'route' => 'team/view', 'keep' => ['id' => $u['id']]]); ?>
</div>
<section class="kpi-grid section-gap">
  <?php foreach (TeamStats::METRICS as $k => $label): ?>
  <div class="kpi <?= $k === 'overdue_fu' && $stats[$k] ? 'tone-danger' : ($k === 'revenue' ? 'feature' : '') ?>"><div class="kpi-label"><?= e($label) ?></div><div class="kpi-value"><?= $k === 'revenue' ? e(inr_short($stats[$k])) : ($k === 'conversion' ? e($stats[$k]) . '%' : num($stats[$k])) ?></div></div>
  <?php endforeach; ?>
</section>
<div class="row g-4">
  <div class="col-xl-7"><div class="card h-100"><div class="card-header"><h6>Recent activity</h6><a class="btn btn-sm btn-light" href="<?= e(url('leads', ['assigned_to' => $u['id']])) ?>">Their leads</a></div><div class="card-body">
    <?php if (!$activity): ?><?= empty_state('No activity yet', '', 'fa-solid fa-wave-square') ?><?php else: ?>
    <ul class="timeline"><?php foreach ($activity as $a): ?><li><span class="tl-icon"><i class="fa-solid <?= e(activity_icon($a['activity_type'])) ?>"></i></span><div class="tl-body"><?php if ($a['lead_id']): ?><a href="<?= e(url('leads/view', ['id' => $a['lead_id']])) ?>" class="fw-600"><?= e($a['lead_name']) ?></a> · <?php endif; ?><?= e(str_limit($a['description'], 140)) ?></div><div class="tl-meta"><?= e(fdatetime($a['created_at'])) ?></div></li><?php endforeach; ?></ul>
    <?php endif; ?>
  </div></div></div>
  <div class="col-xl-5">
    <?php if ($team): ?><div class="card mb-4"><div class="card-header"><h6>Team members</h6></div><ul class="list-rows"><?php foreach ($team as $t): ?><li><?= avatar($t['name'], 'sm') ?><div class="lr-main"><a class="lr-title" href="<?= e(url('team/view', ['id' => $t['id']])) ?>"><?= e($t['name']) ?></a><span class="lr-sub"><?= e($t['designation'] ?? '') ?></span></div></li><?php endforeach; ?></ul></div><?php endif; ?>
    <?php if ($logins): ?><div class="card"><div class="card-header"><h6>Login history</h6></div><div class="table-responsive"><table class="table table-sm">
      <thead><tr><th>When</th><th>IP</th><th>Result</th></tr></thead>
      <tbody><?php foreach ($logins as $l): ?><tr><td><?= e(fdatetime($l['created_at'])) ?></td><td><?= e($l['ip_address']) ?></td><td><?= $l['success'] ? '<span class="badge-soft tone-success">Success</span>' : '<span class="badge-soft tone-danger">' . e(str_replace('_', ' ', $l['reason'])) . '</span>' ?></td></tr><?php endforeach; ?></tbody>
    </table></div></div><?php endif; ?>
  </div>
</div>
