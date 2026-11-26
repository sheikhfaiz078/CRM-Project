<?php
$labels = array_map(fn($u) => $u['name'], $users);
$series = [];
foreach (array_keys(TeamStats::METRICS) as $k) {
    $series[$k] = array_map(fn($u) => $stats[(int)$u['id']][$k], $users);
}
?>
<div class="page-head">
  <div><div class="crumbs"><a href="<?= e(url('team')) ?>">Sales team</a><i class="fa-solid fa-chevron-right"></i>Compare</div><h1 class="page-title">Employee performance</h1><p class="page-sub"><?= e(fdate($from)) ?> – <?= e(fdate($to)) ?> · sales executives and managers</p></div>
  <?php partial('range_filter', ['key' => $key, 'from' => $from, 'to' => $to, 'route' => 'team/performance']); ?>
</div>
<?php if (!$users): ?><div class="card"><?= empty_state('No sales users', 'Add users with the Sales Executive or Sales Manager role.', 'fa-solid fa-users') ?></div><?php else: ?>
<div class="row g-4 section-gap">
  <div class="col-xl-6"><div class="card h-100"><div class="card-header"><h6>Revenue &amp; orders</h6></div><div class="card-body"><div class="chart-box"><canvas id="pRevenue"></canvas></div></div></div></div>
  <div class="col-xl-6"><div class="card h-100"><div class="card-header"><h6>Activity: contacted, calls, quotations</h6></div><div class="card-body"><div class="chart-box"><canvas id="pActivity"></canvas></div></div></div></div>
  <div class="col-xl-6"><div class="card h-100"><div class="card-header"><h6>Conversion %</h6></div><div class="card-body"><div class="chart-box"><canvas id="pConv"></canvas></div></div></div></div>
  <div class="col-xl-6"><div class="card h-100"><div class="card-header"><h6>Follow-up discipline</h6><span class="sub">Pending vs overdue right now</span></div><div class="card-body"><div class="chart-box"><canvas id="pFollow"></canvas></div></div></div></div>
</div>
<div class="card">
  <div class="table-responsive"><table class="table table-stack">
    <thead><tr><th>Metric</th><?php foreach ($users as $u): ?><th class="num"><?= e($u['name']) ?></th><?php endforeach; ?></tr></thead>
    <tbody><?php foreach (TeamStats::METRICS as $k => $label): $vals = $series[$k]; $best = max($vals); ?>
      <tr><td data-label="Metric"><strong><?= e($label) ?></strong></td><?php foreach ($vals as $i => $val): ?><td data-label="<?= e($labels[$i]) ?>" class="num <?= $val == $best && $best > 0 && !in_array($k, ['overdue_fu', 'lost', 'pending_fu'], true) ? 'fw-600 text-success' : '' ?>"><?= $k === 'revenue' ? e(inr_short($val)) : ($k === 'conversion' ? e($val) . '%' : num($val)) ?></td><?php endforeach; ?></tr>
    <?php endforeach; ?></tbody>
  </table></div>
</div>
<script>
document.addEventListener('DOMContentLoaded', function () {
  if (!window.Chart) return;
  Chart.defaults.font.family = "'Manrope', system-ui, sans-serif"; Chart.defaults.color = '#8F8A80'; Chart.defaults.maintainAspectRatio = false;
  Chart.defaults.plugins.legend.labels.usePointStyle = true; Chart.defaults.plugins.legend.labels.boxWidth = 8;
  var L = <?= json_encode($labels, JSON_HEX_TAG) ?>, S = <?= json_encode($series, JSON_HEX_TAG) ?>;
  var grid = { color: '#F1ECE3' }, nog = { display: false };
  var inr = function (v) { return '₹' + (v >= 1e5 ? (v / 1e5).toFixed(1) + ' L' : Math.round(v).toLocaleString('en-IN')); };
  new Chart(document.getElementById('pRevenue'), { type: 'bar', data: { labels: L, datasets: [
    { label: 'Revenue', data: S.revenue, backgroundColor: '#B99B72', borderRadius: 6, yAxisID: 'y', maxBarThickness: 30 },
    { label: 'Orders', data: S.orders, type: 'line', borderColor: '#66866A', backgroundColor: '#66866A', yAxisID: 'y1', tension: .3 }] },
    options: { scales: { x: { grid: nog }, y: { beginAtZero: true, grid: grid, ticks: { callback: inr } }, y1: { beginAtZero: true, position: 'right', grid: nog, ticks: { precision: 0 } } } } });
  new Chart(document.getElementById('pActivity'), { type: 'bar', data: { labels: L, datasets: [
    { label: 'Leads contacted', data: S.contacted, backgroundColor: '#8295A5', borderRadius: 6 },
    { label: 'Calls', data: S.calls, backgroundColor: '#D8C6A5', borderRadius: 6 },
    { label: 'Quotations', data: S.quotations, backgroundColor: '#B99B72', borderRadius: 6 }] },
    options: { scales: { x: { grid: nog }, y: { beginAtZero: true, grid: grid, ticks: { precision: 0 } } } } });
  new Chart(document.getElementById('pConv'), { type: 'bar', data: { labels: L, datasets: [{ label: 'Conversion %', data: S.conversion, backgroundColor: '#66866A', borderRadius: 6, maxBarThickness: 30 }] },
    options: { indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, max: 100, grid: grid }, y: { grid: nog } } } });
  new Chart(document.getElementById('pFollow'), { type: 'bar', data: { labels: L, datasets: [
    { label: 'Pending', data: S.pending_fu, backgroundColor: '#D8C6A5', borderRadius: 6, stack: 's' },
    { label: 'Overdue', data: S.overdue_fu, backgroundColor: '#C86E65', borderRadius: 6, stack: 's' }] },
    options: { scales: { x: { grid: nog, stacked: true }, y: { beginAtZero: true, stacked: true, grid: grid, ticks: { precision: 0 } } } } });
});
</script>
<?php endif; ?>
