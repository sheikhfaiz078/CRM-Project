<?php
/** @var array $focus @var array $followups */
$hour = (int)date('G');
$greet = $hour < 12 ? 'Good morning' : ($hour < 17 ? 'Good afternoon' : 'Good evening');
?>
<div class="page-head">
  <div>
    <p class="eyebrow mb-1"><?= e(date('l, d F Y')) ?></p>
    <h1 class="page-title"><?= e($greet) ?>, <?= e(explode(' ', Auth::user()['name'])[0]) ?></h1>
    <p class="page-sub">Your work for today.</p>
  </div>
  <div class="page-actions"><a class="btn btn-light btn-sm" href="<?= e(url('dashboard', ['view' => 'full'])) ?>">Full dashboard</a></div>
</div>

<section class="exec-cards section-gap" aria-label="Today">
  <a class="exec-card" href="<?= e(url('leads', ['status' => 'new', 'assigned_to' => 'me'])) ?>">
    <i class="fa-solid fa-user-plus" aria-hidden="true"></i>
    <span class="exec-card-value"><?= num($focus['new']) ?></span>
    <span class="exec-card-label">My new leads</span>
    <span class="exec-card-hint">Not contacted yet</span>
  </a>
  <a class="exec-card is-primary" href="#callList">
    <i class="fa-solid fa-phone" aria-hidden="true"></i>
    <span class="exec-card-value"><?= num($focus['to_call']) ?></span>
    <span class="exec-card-label">Call customers</span>
    <span class="exec-card-hint"><?= $focus['late'] ? num($focus['late']) . ' overdue, call these first' : 'First call within ' . num(FirstCallSla::hours()) . ' hours' ?></span>
  </a>
  <a class="exec-card" href="<?= e(url('followups')) ?>">
    <i class="fa-regular fa-calendar-check" aria-hidden="true"></i>
    <span class="exec-card-value"><?= num($focus['followups']) ?></span>
    <span class="exec-card-label">Follow-ups today</span>
    <span class="exec-card-hint">Including overdue</span>
  </a>
</section>

<div class="card section-gap" id="callList">
  <div class="card-header"><h6>Customers to call</h6><span class="sub">After each call, open the lead and record what happened</span></div>
  <?php if (!$focus['call_list']): ?>
    <?= empty_state('No first calls waiting', 'New leads assigned to you will appear here.', 'fa-solid fa-phone') ?>
  <?php else: ?>
  <ul class="list-rows">
    <?php foreach ($focus['call_list'] as $c): $late = $c['status'] === 'overdue' || strtotime((string)$c['due_at']) <= time(); ?>
    <li class="d-flex justify-content-between align-items-center flex-wrap gap-2">
      <span>
        <a href="<?= e(url('leads/view', ['id' => $c['id']])) ?>" class="fw-600"><?= e($c['full_name']) ?></a>
        <span class="d-block small text-body-secondary"><?= e($c['lead_code']) ?><?= $c['city'] ? ' · ' . e($c['city']) : '' ?><?= $c['source'] ? ' · ' . e($c['source']) : '' ?><?= $c['requirement'] ? ' · ' . e(str_limit((string)$c['requirement'], 60)) : '' ?></span>
      </span>
      <span class="d-flex align-items-center gap-2">
        <span class="badge-soft tone-<?= $late ? 'danger' : 'warning' ?>"><?= $late ? 'Overdue' : 'Call by ' . e(date('d M, h:i A', strtotime((string)$c['due_at']))) ?></span>
        <a class="btn btn-sm btn-primary" href="tel:<?= e($c['mobile']) ?>"><i class="fa-solid fa-phone"></i> <?= e($c['mobile']) ?></a>
        <a class="btn btn-sm btn-light" href="<?= e(url('leads/view', ['id' => $c['id']])) ?>#tActivity">Record call</a>
      </span>
    </li>
    <?php endforeach; ?>
  </ul>
  <?php endif; ?>
</div>

<div class="card">
  <div class="card-header"><h6>Follow-ups today</h6><a class="small" href="<?= e(url('followups')) ?>">All follow-ups</a></div>
  <?php if (!$followups): ?>
    <?= empty_state('Nothing due today', '', 'fa-regular fa-calendar-check') ?>
  <?php else: ?>
  <ul class="list-rows">
    <?php foreach ($followups as $f): $who = $f['lead_name'] ?: $f['customer_name']; $phone = $f['lead_mobile'] ?: $f['customer_mobile']; ?>
    <li class="d-flex justify-content-between align-items-center flex-wrap gap-2">
      <span><?php if ($f['lead_id']): ?><a href="<?= e(url('leads/view', ['id' => $f['lead_id']])) ?>"><?= e($who) ?></a><?php else: ?><?= e($who) ?><?php endif; ?>
        <span class="d-block small text-body-secondary"><?= e(lists('followup_type')[$f['followup_type']] ?? $f['followup_type']) ?><?= $f['purpose'] ? ' · ' . e($f['purpose']) : '' ?></span></span>
      <span class="d-flex align-items-center gap-2">
        <span class="badge-soft tone-<?= strtotime((string)$f['scheduled_at']) < time() ? 'danger' : 'info' ?>"><?= e(date('h:i A', strtotime((string)$f['scheduled_at']))) ?><?= date('Y-m-d', strtotime((string)$f['scheduled_at'])) < today() ? ' · ' . e(date('d M', strtotime((string)$f['scheduled_at']))) : '' ?></span>
        <?php if ($phone): ?><a class="btn btn-sm btn-light" href="tel:<?= e($phone) ?>" aria-label="Call <?= e($who) ?>"><i class="fa-solid fa-phone"></i></a><?php endif; ?>
      </span>
    </li>
    <?php endforeach; ?>
  </ul>
  <?php endif; ?>
</div>
