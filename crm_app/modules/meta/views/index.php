<?php
/** @var array $page @var array $stats @var array $cfg @var array $forms @var array $logs @var ?string $status */
$q = fn(array $c) => e(url('meta', array_filter(array_merge(['status' => input('status'), 'via' => input('via'), 'platform' => input('platform'), 'form_id' => input('form_id'), 'from' => input('from'), 'to' => input('to')], $c), fn($v) => $v !== null && $v !== '')));
$connected = $cfg['status'] === 'connected' && $cfg['enabled'];
$tone = ['pending' => 'warning', 'processing' => 'info', 'imported' => 'success', 'duplicate' => 'neutral', 'failed' => 'danger'];
$label = ['pending' => 'Waiting', 'processing' => 'Importing', 'imported' => 'Imported', 'duplicate' => 'Already in CRM', 'failed' => 'Failed'];
$viaLabel = ['webhook' => 'Webhook', 'reconcile' => 'Missed-lead check', 'manual' => 'Manual', 'test' => 'Test'];
?>
<div class="page-head">
  <div>
    <p class="brand-kicker mb-1">Communication</p>
    <h1 class="page-title"><i class="fa-brands fa-meta"></i> Meta Lead Ads</h1>
    <p class="page-sub"><span class="status-light <?= $connected ? 'on' : ($cfg['status'] === 'error' ? 'err' : '') ?>"></span>
      <?= $connected ? 'Connected: Facebook and Instagram form leads arrive automatically.' : ($cfg['status'] === 'error' ? 'Connection test failed: ' . e(str_limit((string)$cfg['last_error'], 140)) : 'Not connected yet.') ?>
      <?php if ($cfg['last_synced_at']): ?> Last lead imported <?= e(fdatetime($cfg['last_synced_at'])) ?>.<?php endif; ?></p>
  </div>
  <div class="page-actions">
    <?php if (Auth::can('integrations.manage')): ?>
      <?php if ($stats['failed']): ?><button class="btn btn-light" data-post="<?= e(url('meta/retry')) ?>" data-confirm="Try all <?= num($stats['failed']) ?> failed leads again now?" data-confirm-text="Retry"><i class="fa-solid fa-rotate-right"></i> Retry failed</button><?php endif; ?>
      <a class="btn btn-primary" href="<?= e(url('meta/setup')) ?>"><i class="fa-solid fa-plug"></i> Setup</a>
    <?php endif; ?>
  </div>
</div>

<section class="kpi-grid section-gap" aria-label="Meta lead figures">
  <a class="kpi feature" href="<?= $q(['status' => 'imported', 'platform' => null]) ?>"><div class="kpi-label"><i class="fa-brands fa-meta"></i>Meta leads</div><div class="kpi-value"><?= num($stats['total']) ?></div><div class="kpi-hint"><?= num($stats['today']) ?> today</div></a>
  <a class="kpi tone-info" href="<?= $q(['platform' => 'facebook']) ?>"><div class="kpi-label"><i class="fa-brands fa-facebook"></i>Facebook</div><div class="kpi-value"><?= num($stats['facebook']) ?></div><div class="kpi-hint">Imported</div></a>
  <a class="kpi tone-info" href="<?= $q(['platform' => 'instagram']) ?>"><div class="kpi-label"><i class="fa-brands fa-instagram"></i>Instagram</div><div class="kpi-value"><?= num($stats['instagram']) ?></div><div class="kpi-hint">Imported</div></a>
  <a class="kpi tone-warning" href="<?= $q(['status' => 'pending']) ?>"><div class="kpi-label"><i class="fa-regular fa-hourglass-half"></i>Waiting</div><div class="kpi-value"><?= num($stats['waiting']) ?></div><div class="kpi-hint">In the import queue</div></a>
  <a class="kpi" href="<?= $q(['status' => 'duplicate']) ?>"><div class="kpi-label"><i class="fa-regular fa-clone"></i>Repeat enquiries</div><div class="kpi-value"><?= num($stats['duplicates']) ?></div><div class="kpi-hint">Already in the CRM</div></a>
  <a class="kpi tone-danger" href="<?= $q(['status' => 'failed']) ?>"><div class="kpi-label"><i class="fa-solid fa-triangle-exclamation"></i>Failed</div><div class="kpi-value"><?= num($stats['failed']) ?></div><div class="kpi-hint">Need attention</div></a>
</section>
<p class="small text-body-secondary mb-3">Last lead: <?= $stats['last_lead'] ? e(fdatetime($stats['last_lead'])) : 'none yet' ?> · Last check for missed leads: <?= $stats['last_reconcile'] ? e(fdatetime($stats['last_reconcile'])) : 'not run yet' ?></p>

<div class="card mb-4">
  <form class="card-body border-bottom row g-2 align-items-end" method="get" action="<?= e(url('meta')) ?>">
    <div class="col-6 col-md-2"><label class="form-label small mb-1" for="fS">Status</label><select id="fS" name="status" class="form-select form-select-sm"><?= options(['' => 'All'] + $label, (string)input('status', '')) ?></select></div>
    <div class="col-6 col-md-2"><label class="form-label small mb-1" for="fP">Platform</label><select id="fP" name="platform" class="form-select form-select-sm"><?= options(['' => 'All', 'facebook' => 'Facebook', 'instagram' => 'Instagram'], (string)input('platform', '')) ?></select></div>
    <div class="col-6 col-md-2"><label class="form-label small mb-1" for="fV">Received by</label><select id="fV" name="via" class="form-select form-select-sm"><?= options(['' => 'All', 'webhook' => 'Webhook (instant)', 'reconcile' => 'Missed-lead check', 'test' => 'Test'], (string)input('via', '')) ?></select></div>
    <div class="col-6 col-md-2"><label class="form-label small mb-1" for="fF">Form</label><select id="fF" name="form_id" class="form-select form-select-sm"><?= options(['' => 'All'] + $forms, (string)input('form_id', '')) ?></select></div>
    <div class="col-6 col-md-1"><label class="form-label small mb-1" for="fA">From</label><input id="fA" type="date" name="from" class="form-control form-control-sm" value="<?= e((string)input('from', '')) ?>"></div>
    <div class="col-6 col-md-1"><label class="form-label small mb-1" for="fB">To</label><input id="fB" type="date" name="to" class="form-control form-control-sm" value="<?= e((string)input('to', '')) ?>"></div>
    <div class="col-12 col-md-2 d-flex gap-2"><button class="btn btn-sm btn-primary" type="submit">Filter</button><a class="btn btn-sm btn-light" href="<?= e(url('meta')) ?>">Clear</a></div>
  </form>
  <?php if (!$page['rows']): ?>
    <?= empty_state('No Meta leads yet', $connected ? 'New Facebook and Instagram form leads will appear here within a minute of submission.' : 'Connect Meta in Setup, subscribe your Page, then send a test lead.', 'fa-brands fa-meta') ?>
  <?php else: ?>
  <div class="table-responsive"><table class="table table-stack align-middle mb-0">
    <thead><tr><th>Received</th><th>Meta lead</th><th>Form</th><th class="col-wide">Status</th><th>CRM lead</th><th>Assigned to</th><th class="num">Tries</th><th class="col-actions"></th></tr></thead>
    <tbody><?php foreach ($page['rows'] as $r): ?><tr>
      <td data-label="Received" class="small text-nowrap"><?= e(fdatetime($r['received_at'])) ?><span class="cell-sub"><?= e($viaLabel[$r['via']] ?? $r['via']) ?></span></td>
      <td data-label="Meta lead" class="small"><code><?= e($r['leadgen_id']) ?></code><span class="cell-sub"><?= $r['platform'] ? '<i class="fa-brands fa-' . ($r['platform'] === 'instagram' ? 'instagram' : 'facebook') . '"></i> ' . e(ucfirst($r['platform'])) : '' ?><?= $r['campaign_name'] ? ' · ' . e($r['campaign_name']) : '' ?></span></td>
      <td data-label="Form" class="small"><?= e($r['form_name'] ?? ($r['form_id'] ?: '—')) ?></td>
      <td data-label="Status"><span class="badge-soft tone-<?= e($tone[$r['status']] ?? 'neutral') ?>"><?= e($label[$r['status']] ?? $r['status']) ?></span>
        <?php if ($r['last_error'] && $r['status'] !== 'imported'): ?><span class="cell-sub text-danger"><?= e(str_limit((string)$r['last_error'], 90)) ?></span><?php endif; ?>
        <?php if ($r['status'] === 'pending' && $r['attempts'] > 0): ?><span class="cell-sub">Next try <?= e(fdatetime($r['next_attempt_at'])) ?></span><?php endif; ?></td>
      <td data-label="CRM lead"><?php if ($r['lead_id']): ?><a href="<?= e(url('leads/view', ['id' => $r['lead_id']])) ?>"><?= e($r['lead_code']) ?></a><span class="cell-sub"><?= e($r['full_name']) ?></span><?php else: ?>—<?php endif; ?></td>
      <td data-label="Assigned to" class="small"><?= e($r['owner'] ?? '—') ?></td>
      <td data-label="Tries" class="num"><?= (int)$r['attempts'] ?></td>
      <td class="col-actions text-nowrap">
        <button class="icon-btn" title="Details" aria-label="Details" data-modal="<?= e(url('meta/event', ['id' => $r['id']])) ?>" data-modal-size="lg"><i class="fa-regular fa-eye"></i></button>
        <?php if ($r['status'] === 'failed' && Auth::can('integrations.manage')): ?><button class="icon-btn" title="Retry now" aria-label="Retry now" data-post="<?= e(url('meta/retry')) ?>" data-params='<?= e(json_encode(['id' => (int)$r['id']])) ?>'><i class="fa-solid fa-rotate-right"></i></button><?php endif; ?>
      </td>
    </tr><?php endforeach; ?></tbody>
  </table></div>
  <?= partial('pagination', ['p' => $page]) ?>
  <?php endif; ?>
</div>

<div class="card" id="logs">
  <div class="card-header"><h6>Integration log</h6><span class="sub">Webhook calls, imports and errors (latest 25)</span></div>
  <?php if (!$logs): ?><div class="card-body small text-body-secondary">Nothing logged yet.</div><?php else: ?>
  <div class="table-responsive"><table class="table table-stack align-middle mb-0">
    <thead><tr><th>When</th><th>Event</th><th>Result</th><th>Message</th></tr></thead>
    <tbody><?php foreach ($logs as $l): ?><tr>
      <td data-label="When" class="small text-nowrap"><?= e(fdatetime($l['created_at'])) ?></td>
      <td data-label="Event" class="small"><?= e($l['event']) ?></td>
      <td data-label="Result"><span class="badge-soft tone-<?= $l['status'] === 'ok' ? 'success' : ($l['status'] === 'denied' ? 'warning' : 'danger') ?>"><?= e($l['status']) ?></span></td>
      <td data-label="Message" class="small text-break"><?= e($l['message']) ?></td>
    </tr><?php endforeach; ?></tbody>
  </table></div>
  <?php endif; ?>
</div>
