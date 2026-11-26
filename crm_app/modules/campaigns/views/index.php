<?php
$fmtRatio = fn($v, $kind) => $v === null ? '<span class="text-body-secondary">—</span>' : e($kind === 'inr' ? inr($v, true, 0) : ($kind === 'x' ? $v . '×' : $v . '%'));
$tot = ['spend' => 0, 'leads' => 0, 'orders' => 0, 'revenue' => 0, 'clicks' => 0];
foreach ($m as $x) { foreach ($tot as $k => $_) { $tot[$k] += $x[$k]; } }
$chart = ['labels' => [], 'leads' => [], 'spend' => [], 'revenue' => [], 'cpl' => []];
foreach ($rows as $r) { $x = $m[(int)$r['id']]; if (!$x['leads'] && !$x['spend']) continue; $chart['labels'][] = $r['name']; $chart['leads'][] = $x['leads']; $chart['spend'][] = $x['spend']; $chart['revenue'][] = $x['revenue']; $chart['cpl'][] = $x['cpl'] ?? 0; }
?>
<div class="page-head">
  <div><h1 class="page-title">Marketing campaigns</h1><p class="page-sub">Spend is entered manually per day; leads, orders and revenue come from the CRM. Ratios appear only when the data exists.</p></div>
  <div class="page-actions"><?php if (Auth::can('campaigns.manage')): ?><button class="btn btn-primary" data-modal="<?= e(url('campaigns/form')) ?>" data-modal-size="lg"><i class="fa-solid fa-plus"></i> New campaign</button><?php endif; ?></div>
</div>
<div class="alert alert-soft small d-flex flex-wrap gap-3 align-items-center">
  <span><span class="status-light <?= ($integrations['meta_lead_ads'] ?? '') === 'connected' ? 'on' : '' ?>"></span>Meta Lead Ads: <?= ($integrations['meta_lead_ads'] ?? '') === 'connected' ? 'connected (new leads arrive automatically)' : 'not connected – manual entry' ?></span>
  <span><span class="status-light <?= ($integrations['google_ads'] ?? '') === 'connected' ? 'on' : '' ?>"></span>Google Ads: <?= ($integrations['google_ads'] ?? '') === 'connected' ? 'connected' : 'not connected – manual entry' ?></span>
  <?php if (Auth::can('integrations.manage')): ?><a href="<?= e(url('settings/integrations')) ?>" class="ms-auto">Integrations →</a><?php endif; ?>
</div>
<section class="kpi-grid section-gap">
  <div class="kpi"><div class="kpi-label"><i class="fa-solid fa-indian-rupee-sign"></i>Total spend</div><div class="kpi-value"><?= e(inr_short($tot['spend'])) ?></div></div>
  <div class="kpi"><div class="kpi-label"><i class="fa-solid fa-user-plus"></i>Leads</div><div class="kpi-value"><?= num($tot['leads']) ?></div><div class="kpi-hint">CPL <?= $tot['leads'] && $tot['spend'] ? e(inr($tot['spend'] / $tot['leads'], true, 0)) : '—' ?></div></div>
  <div class="kpi tone-success"><div class="kpi-label"><i class="fa-solid fa-box"></i>Orders</div><div class="kpi-value"><?= num($tot['orders']) ?></div><div class="kpi-hint">CPA <?= $tot['orders'] && $tot['spend'] ? e(inr($tot['spend'] / $tot['orders'], true, 0)) : '—' ?></div></div>
  <div class="kpi feature"><div class="kpi-label"><i class="fa-solid fa-chart-line"></i>Revenue</div><div class="kpi-value"><?= e(inr_short($tot['revenue'])) ?></div><div class="kpi-hint">ROAS <?= $tot['spend'] ? e(round($tot['revenue'] / $tot['spend'], 2)) . '×' : '—' ?></div></div>
</section>
<?php if ($chart['labels']): ?>
<div class="row g-4 section-gap">
  <div class="col-xl-6"><div class="card h-100"><div class="card-header"><h6>Leads vs spend</h6></div><div class="card-body"><div class="chart-box"><canvas id="cLeads"></canvas></div></div></div></div>
  <div class="col-xl-6"><div class="card h-100"><div class="card-header"><h6>Revenue vs spend</h6></div><div class="card-body"><div class="chart-box"><canvas id="cRev"></canvas></div></div></div></div>
</div>
<?php endif; ?>
<div class="card">
  <form method="get" class="filters">
    <?php if (!config('pretty_urls', true)): ?><input type="hidden" name="r" value="campaigns"><?php endif; ?>
    <div class="f-item"><label>Platform</label><select name="platform" class="form-select form-select-sm"><?= options(lists('campaign_platform'), input('platform'), 'All') ?></select></div>
    <div class="f-item"><label>Status</label><select name="status" class="form-select form-select-sm"><?= options(lists('campaign_status'), input('status'), 'All') ?></select></div>
    <div class="f-item"><label>Running from</label><input type="date" name="from" value="<?= e($from ?? '') ?>" class="form-control form-control-sm"></div>
    <div class="f-item"><label>to</label><input type="date" name="to" value="<?= e($to ?? '') ?>" class="form-control form-control-sm"></div>
    <div class="d-flex gap-2 ms-auto"><a href="<?= e(url('campaigns')) ?>" class="btn btn-sm btn-light">Reset</a><button class="btn btn-sm btn-primary" type="submit">Apply</button></div>
  </form>
  <?php if (!$rows): ?><?= empty_state('No campaigns yet', 'Create a campaign for each ad set or channel you want to measure.', 'fa-solid fa-bullhorn') ?><?php else: ?>
  <div class="table-responsive"><table class="table table-hover table-stack align-middle">
    <thead><tr><th>Campaign</th><th class="num">Spend</th><th class="num">Clicks</th><th class="num">Leads</th><th class="num">Qualified</th><th class="num">Orders</th><th class="num">Revenue</th><th class="num">CPL</th><th class="num">CPC</th><th class="num">Lead→cust.</th><th class="num">CPA</th><th class="num">ROAS</th></tr></thead>
    <tbody><?php foreach ($rows as $r): $x = $m[(int)$r['id']]; ?>
      <tr data-href="<?= e(url('campaigns/view', ['id' => $r['id']])) ?>" class="cursor-pointer">
        <td data-label="Campaign"><a class="cell-title" href="<?= e(url('campaigns/view', ['id' => $r['id']])) ?>"><?= e($r['name']) ?></a><span class="cell-sub"><?= e($r['platform']) ?> · <?= e(fdate($r['start_date'])) ?><?= $r['end_date'] ? ' – ' . e(fdate($r['end_date'])) : '' ?> · <?= badge('campaign_status', $r['status']) ?></span></td>
        <td data-label="Spend" class="num"><?= e(inr($x['spend'], true, 0)) ?><?= (float)$r['budget'] > 0 ? '<span class="cell-sub">of ' . e(inr_short($r['budget'])) . '</span>' : '' ?></td>
        <td data-label="Clicks" class="num"><?= num($x['clicks']) ?></td>
        <td data-label="Leads" class="num fw-600"><?= num($x['leads']) ?></td><td data-label="Qualified" class="num"><?= num($x['qualified']) ?></td>
        <td data-label="Orders" class="num"><?= num($x['orders']) ?></td><td data-label="Revenue" class="num"><?= e(inr_short($x['revenue'])) ?></td>
        <td data-label="CPL" class="num"><?= $fmtRatio($x['cpl'], 'inr') ?></td><td data-label="CPC" class="num"><?= $fmtRatio($x['cpc'], 'inr') ?></td>
        <td data-label="Lead→customer" class="num"><?= $fmtRatio($x['lead_to_customer'], '%') ?></td><td data-label="CPA" class="num"><?= $fmtRatio($x['cpa'], 'inr') ?></td>
        <td data-label="ROAS" class="num fw-600"><?= $fmtRatio($x['roas'], 'x') ?></td>
      </tr>
    <?php endforeach; ?></tbody>
  </table></div><?php endif; ?>
</div>
<?php if ($chart['labels']): ?>
<script>
document.addEventListener('DOMContentLoaded', function () {
  if (!window.Chart) return;
  Chart.defaults.font.family = "'Manrope', system-ui, sans-serif"; Chart.defaults.color = '#8F8A80'; Chart.defaults.maintainAspectRatio = false;
  Chart.defaults.plugins.legend.labels.usePointStyle = true; Chart.defaults.plugins.legend.labels.boxWidth = 8;
  var D = <?= json_encode($chart, JSON_HEX_TAG) ?>, grid = { color: '#F1ECE3' }, nog = { display: false };
  var inr = function (v) { return '₹' + (v >= 1e5 ? (v / 1e5).toFixed(1) + ' L' : Math.round(v).toLocaleString('en-IN')); };
  new Chart(document.getElementById('cLeads'), { type: 'bar', data: { labels: D.labels, datasets: [
    { label: 'Leads', data: D.leads, backgroundColor: '#B99B72', borderRadius: 6, yAxisID: 'y', maxBarThickness: 28 },
    { label: 'Spend', data: D.spend, backgroundColor: '#D8C6A5', borderRadius: 6, yAxisID: 'y1', maxBarThickness: 28 }] },
    options: { scales: { x: { grid: nog }, y: { beginAtZero: true, grid: grid, ticks: { precision: 0 } }, y1: { beginAtZero: true, position: 'right', grid: nog, ticks: { callback: inr } } } } });
  new Chart(document.getElementById('cRev'), { type: 'bar', data: { labels: D.labels, datasets: [
    { label: 'Revenue', data: D.revenue, backgroundColor: '#66866A', borderRadius: 6, maxBarThickness: 28 },
    { label: 'Spend', data: D.spend, backgroundColor: '#D8C6A5', borderRadius: 6, maxBarThickness: 28 }] },
    options: { scales: { x: { grid: nog }, y: { beginAtZero: true, grid: grid, ticks: { callback: inr } } } } });
});
</script>
<?php endif; ?>
