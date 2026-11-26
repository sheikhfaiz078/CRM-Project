<?php
$id = (int)$c['id'];
$r = fn($v, $k) => $v === null ? '—' : ($k === 'inr' ? inr($v, true, 0) : ($k === 'x' ? $v . '×' : $v . '%'));
$days = [];
foreach ($daily as $d) { $days[$d['metric_date']] = ['spend' => (float)$d['spend'], 'clicks' => (int)$d['clicks']]; }
foreach ($leadsByDay as $d => $n) { $days[$d] = ($days[$d] ?? ['spend' => 0, 'clicks' => 0]) + ['leads' => (int)$n]; }
ksort($days);
?>
<div class="page-head">
  <div><div class="crumbs"><a href="<?= e(url('campaigns')) ?>">Campaigns</a><i class="fa-solid fa-chevron-right"></i><?= e($c['platform']) ?></div>
  <h1 class="page-title"><?= e($c['name']) ?> <?= badge('campaign_status', $c['status']) ?></h1>
  <p class="page-sub"><?= e($c['objective'] ?? '') ?> · <?= e(fdate($c['start_date'])) ?><?= $c['end_date'] ? ' – ' . e(fdate($c['end_date'])) : '' ?> · budget <?= e(inr($c['budget'], true, 0)) ?><?= $c['utm_campaign'] ? ' · utm_campaign=' . e($c['utm_campaign']) : '' ?></p></div>
  <div class="page-actions"><?php if (Auth::can('campaigns.manage')): ?>
    <button class="btn btn-primary" data-modal="<?= e(url('campaigns/form', ['id' => $id])) ?>" data-modal-size="lg"><i class="fa-solid fa-pen"></i> Edit</button>
    <button class="btn btn-outline-danger" data-post="<?= e(url('campaigns/delete')) ?>" data-params='<?= e(json_encode(['id' => $id])) ?>' data-confirm="Delete this campaign and its daily metrics? Leads are kept." data-danger><i class="fa-solid fa-trash"></i></button>
  <?php endif; ?></div>
</div>
<section class="kpi-grid section-gap">
  <div class="kpi"><div class="kpi-label">Spend</div><div class="kpi-value"><?= e(inr_short($m['spend'])) ?></div><div class="kpi-hint"><?= (float)$c['budget'] > 0 ? round($m['spend'] / (float)$c['budget'] * 100) . '% of budget' : '' ?></div></div>
  <div class="kpi"><div class="kpi-label">Impressions / clicks</div><div class="kpi-value"><?= num($m['clicks']) ?></div><div class="kpi-hint"><?= num($m['impressions']) ?> impressions · CTR <?= e($r($m['ctr'], '%')) ?></div></div>
  <div class="kpi"><div class="kpi-label">Leads (CRM)</div><div class="kpi-value"><?= num($m['leads']) ?></div><div class="kpi-hint"><?= num($m['reported']) ?> reported by platform · <?= num($m['qualified']) ?> qualified</div></div>
  <div class="kpi"><div class="kpi-label">Cost per lead</div><div class="kpi-value"><?= e($r($m['cpl'], 'inr')) ?></div><div class="kpi-hint">CPC <?= e($r($m['cpc'], 'inr')) ?></div></div>
  <div class="kpi tone-success"><div class="kpi-label">Orders</div><div class="kpi-value"><?= num($m['orders']) ?></div><div class="kpi-hint">CPA <?= e($r($m['cpa'], 'inr')) ?> · lead→customer <?= e($r($m['lead_to_customer'], '%')) ?></div></div>
  <div class="kpi feature"><div class="kpi-label">Revenue · ROAS</div><div class="kpi-value"><?= e(inr_short($m['revenue'])) ?></div><div class="kpi-hint">ROAS <?= e($r($m['roas'], 'x')) ?> · click→lead <?= e($r($m['conversion_rate'], '%')) ?></div></div>
</section>
<div class="row g-4">
  <div class="col-xl-7">
    <?php if ($days): ?><div class="card mb-4"><div class="card-header"><h6>Daily spend and leads</h6></div><div class="card-body"><div class="chart-box"><canvas id="cDaily"></canvas></div></div></div><?php endif; ?>
    <div class="card">
      <div class="card-header"><h6>Leads from this campaign</h6><a href="<?= e(url('leads', ['campaign_id' => $id])) ?>" class="btn btn-sm btn-light">All in Leads</a></div>
      <?php if (!$leads): ?><?= empty_state('No leads linked yet', 'Select this campaign on a lead, import leads with the campaign name, or set the UTM value.', 'fa-solid fa-user-plus') ?><?php else: ?>
      <ul class="list-rows"><?php foreach ($leads as $l): ?><li><div class="lr-main"><a class="lr-title" href="<?= e(url('leads/view', ['id' => $l['id']])) ?>"><?= e($l['full_name']) ?></a><span class="lr-sub"><?= e($l['lead_code']) ?> · <?= e($l['city'] ?? '') ?> · <?= e(fdate($l['created_at'])) ?> · <?= e($l['assignee'] ?? 'Unassigned') ?></span></div><?= color_badge($l['status'], $l['color']) ?></li><?php endforeach; ?></ul>
      <?php endif; ?>
    </div>
  </div>
  <div class="col-xl-5">
    <?php if (Auth::can('campaigns.manage')): ?>
    <form class="card mb-4" method="post" action="<?= e(url('campaigns/metric-save')) ?>" data-ajax>
      <?= csrf_field() ?><input type="hidden" name="campaign_id" value="<?= $id ?>">
      <div class="card-header"><h6>Enter daily figures</h6><span class="sub">From Ads Manager / Google Ads</span></div>
      <div class="card-body"><div class="row g-2">
        <div class="col-6"><label class="form-label">Date</label><input type="date" name="metric_date" class="form-control form-control-sm" value="<?= e(today()) ?>" max="<?= e(today()) ?>" required></div>
        <div class="col-6"><label class="form-label">Spend (₹)</label><input name="spend" class="form-control form-control-sm" inputmode="decimal"></div>
        <div class="col-4"><label class="form-label">Impressions</label><input name="impressions" class="form-control form-control-sm" inputmode="numeric"></div>
        <div class="col-4"><label class="form-label">Clicks</label><input name="clicks" class="form-control form-control-sm" inputmode="numeric"></div>
        <div class="col-4"><label class="form-label">Leads reported</label><input name="leads_reported" class="form-control form-control-sm" inputmode="numeric"></div>
      </div><p class="small text-body-secondary mt-2 mb-0">Saving the same date again overwrites that day.</p></div>
      <div class="card-footer text-end"><button class="btn btn-sm btn-primary" type="submit">Save figures</button></div>
    </form>
    <?php endif; ?>
    <div class="card">
      <div class="card-header"><h6>Daily entries</h6></div>
      <?php if (!$daily): ?><?= empty_state('No figures yet', '', 'fa-solid fa-table') ?><?php else: ?>
      <div class="table-responsive"><table class="table table-sm">
        <thead><tr><th>Date</th><th class="num">Spend</th><th class="num">Impr.</th><th class="num">Clicks</th><th class="num">Leads</th><th></th></tr></thead>
        <tbody><?php foreach ($daily as $d): ?><tr><td><?= e(fdate($d['metric_date'])) ?></td><td class="num"><?= e(inr($d['spend'], true, 0)) ?></td><td class="num"><?= num($d['impressions']) ?></td><td class="num"><?= num($d['clicks']) ?></td><td class="num"><?= num($d['leads_reported']) ?></td>
          <td class="col-actions"><?php if (Auth::can('campaigns.manage')): ?><button class="icon-btn danger" data-post="<?= e(url('campaigns/metric-delete')) ?>" data-params='<?= e(json_encode(['id' => $d['id']])) ?>' data-confirm="Remove this day’s figures?" title="Remove"><i class="fa-solid fa-xmark"></i></button><?php endif; ?></td></tr><?php endforeach; ?></tbody>
      </table></div><?php endif; ?>
    </div>
  </div>
</div>
<?php if ($days): ?>
<script>
document.addEventListener('DOMContentLoaded', function () {
  if (!window.Chart) return;
  Chart.defaults.font.family = "'Manrope', system-ui, sans-serif"; Chart.defaults.color = '#8F8A80'; Chart.defaults.maintainAspectRatio = false;
  var D = <?= json_encode(['labels' => array_map(fn($d) => date('d M', strtotime($d)), array_keys($days)), 'spend' => array_map(fn($v) => $v['spend'] ?? 0, array_values($days)), 'leads' => array_map(fn($v) => $v['leads'] ?? 0, array_values($days))], JSON_HEX_TAG) ?>;
  new Chart(document.getElementById('cDaily'), { type: 'bar', data: { labels: D.labels, datasets: [
    { label: 'Spend', data: D.spend, backgroundColor: '#D8C6A5', borderRadius: 4, yAxisID: 'y' },
    { label: 'Leads', data: D.leads, type: 'line', borderColor: '#B99B72', backgroundColor: '#B99B72', yAxisID: 'y1', tension: .3 }] },
    options: { scales: { x: { grid: { display: false } }, y: { beginAtZero: true, grid: { color: '#F1ECE3' } }, y1: { beginAtZero: true, position: 'right', grid: { display: false }, ticks: { precision: 0 } } } } });
});
</script>
<?php endif; ?>
