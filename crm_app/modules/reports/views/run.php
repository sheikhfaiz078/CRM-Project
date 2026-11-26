<?php
$fmt = function ($v, string $type) {
    if ($v === null || $v === '') {
        return '—';
    }
    return match ($type) {
        'money' => inr($v),
        'int' => num($v),
        'pct' => rtrim(rtrim(number_format((float)$v, 2), '0'), '.') . '%',
        'date' => fdate((string)$v),
        default => (string)$v,
    };
};
$labelKey = array_key_first($cols);
$chartLabels = array_map(fn($r) => (string)($r[$labelKey] ?? ''), array_slice($rows, 0, 24));
$chartData = array_map(fn($r) => (float)($r[$chartCol] ?? 0), array_slice($rows, 0, 24));
if (in_array($chartBy, ['date', 'month'], true)) {
    $chartLabels = array_reverse($chartLabels);
    $chartData = array_reverse($chartData);
}
$showChart = $rows && array_sum($chartData) > 0;
$isMoney = ($cols[$chartCol][1] ?? '') === 'money';
?>
<div class="page-head">
  <div>
    <div class="crumbs"><a href="<?= e(url('reports')) ?>">Reports</a><i class="fa-solid fa-chevron-right"></i><?= e(ucfirst($group)) ?></div>
    <h1 class="page-title"><?= e($title) ?></h1>
    <p class="page-sub"><?= e($desc) ?> · <?= e(fdate($from)) ?> – <?= e(fdate($to)) ?> · generated <?= e(date('d M Y, h:i A')) ?></p>
  </div>
  <?php ob_start(); ?>
    <div class="dropdown no-print"><button class="btn btn-sm btn-light dropdown-toggle" data-bs-toggle="dropdown" type="button"><i class="fa-solid fa-file-export"></i> Export</button>
      <ul class="dropdown-menu dropdown-menu-end">
        <li><a class="dropdown-item" href="<?= e(url('reports/run') . query_with(['format' => 'xlsx'])) ?>"><i class="fa-regular fa-file-excel"></i> Excel (.xlsx)</a></li>
        <li><a class="dropdown-item" href="<?= e(url('reports/run') . query_with(['format' => 'csv'])) ?>"><i class="fa-solid fa-file-csv"></i> CSV</a></li>
        <li><a class="dropdown-item" href="#" onclick="window.print();return false;"><i class="fa-regular fa-file-pdf"></i> Print / Save as PDF</a></li>
      </ul></div>
  <?php $extra = ob_get_clean(); partial('range_filter', ['key' => $rangeKey, 'from' => $from, 'to' => $to, 'route' => 'reports/run', 'keep' => ['report' => $key], 'extra' => $extra]); ?>
</div>
<?php if ($showChart): ?>
<div class="card section-gap"><div class="card-body"><div class="chart-box sm"><canvas id="rChart" aria-label="<?= e($title) ?> chart"></canvas></div></div></div>
<?php endif; ?>
<div class="card">
  <?php if (!$rows): ?><?= empty_state('No data for this period', 'Try a wider date range.', 'fa-solid fa-chart-simple') ?><?php else: ?>
  <div class="table-responsive"><table class="table table-hover table-stack align-middle">
    <thead><tr><?php foreach ($cols as $c => [$label, $type]): ?><th class="<?= in_array($type, ['int', 'money', 'pct'], true) ? 'num' : '' ?>"><?= e($label) ?></th><?php endforeach; ?></tr></thead>
    <tbody>
      <?php foreach ($rows as $r): ?><tr><?php foreach ($cols as $c => [$label, $type]): ?><td data-label="<?= e($label) ?>" class="<?= in_array($type, ['int', 'money', 'pct'], true) ? 'num' : '' ?><?= $c === $labelKey ? ' fw-600 text-ink' : '' ?>"><?= e($c === 'status' ? (lists('invoice_status')[$r[$c]] ?? $r[$c]) : ($c === 'label' && $key === 'fin_collected' ? (lists('payment_method')[$r[$c]] ?? $r[$c]) : $fmt($r[$c] ?? null, $type))) ?></td><?php endforeach; ?></tr><?php endforeach; ?>
    </tbody>
    <?php if ($totals): ?><tfoot><tr class="table-totals"><?php $first = true; foreach ($cols as $c => [$label, $type]): ?><td class="<?= isset($totals[$c]) ? 'num' : '' ?>" data-label="<?= e($label) ?>"><?= $first ? 'Total (' . num(count($rows)) . ' rows)' : (isset($totals[$c]) ? e($fmt($totals[$c], $type)) : '') ?></td><?php $first = false; endforeach; ?></tr></tfoot><?php endif; ?>
  </table></div>
  <?php endif; ?>
</div>
<?php if ($showChart): ?>
<script>
document.addEventListener('DOMContentLoaded', function () {
  if (!window.Chart) return;
  Chart.defaults.font.family = "'Manrope', system-ui, sans-serif"; Chart.defaults.color = '#8F8A80'; Chart.defaults.maintainAspectRatio = false;
  var money = <?= $isMoney ? 'true' : 'false' ?>;
  var fmt = function (v) { return money ? '₹' + (v >= 1e5 ? (v / 1e5).toFixed(1) + ' L' : Math.round(v).toLocaleString('en-IN')) : v; };
  new Chart(document.getElementById('rChart'), { type: <?= in_array($chartBy, ['date', 'month'], true) ? "'line'" : "'bar'" ?>,
    data: { labels: <?= json_encode($chartLabels, JSON_HEX_TAG) ?>, datasets: [{ label: <?= json_encode($cols[$chartCol][0] ?? '') ?>, data: <?= json_encode($chartData) ?>, backgroundColor: 'rgba(185,155,114,.85)', borderColor: '#B99B72', borderRadius: 6, maxBarThickness: 34, tension: .3, fill: false }] },
    options: { plugins: { legend: { display: false } }, scales: { x: { grid: { display: false } }, y: { beginAtZero: true, grid: { color: '#F1ECE3' }, ticks: { callback: fmt } } } } });
});
</script>
<?php endif; ?>
