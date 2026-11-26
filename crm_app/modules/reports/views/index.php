<?php $icons = ['leads' => 'fa-solid fa-user-plus', 'sales' => 'fa-solid fa-chart-line', 'financial' => 'fa-solid fa-indian-rupee-sign']; ?>
<div class="page-head">
  <div><h1 class="page-title">Reports &amp; analytics</h1><p class="page-sub">Every report runs live on your data for the period you choose, and exports to Excel, CSV or PDF.</p></div>
</div>
<?php if (!$groups): ?><div class="card"><?= empty_state('No reports available', 'Your role does not include report permissions.', 'fa-solid fa-lock') ?></div><?php endif; ?>
<div class="row g-4">
  <?php foreach ($groups as $g => $reports): ?>
  <div class="col-xl-4 col-lg-6">
    <div class="card h-100">
      <div class="card-header"><h6><i class="<?= e($icons[$g]) ?> text-accent me-2"></i><?= e($labels[$g]) ?></h6><span class="pill-count"><?= count($reports) ?></span></div>
      <ul class="list-rows">
        <?php foreach ($reports as $key => $r): ?>
        <li><div class="lr-main"><a class="lr-title" href="<?= e(url('reports/run', ['report' => $key, 'range' => 'this_month'])) ?>"><?= e($r[1]) ?></a><span class="lr-sub"><?= e($r[2]) ?></span></div><i class="fa-solid fa-chevron-right text-body-secondary small"></i></li>
        <?php endforeach; ?>
      </ul>
    </div>
  </div>
  <?php endforeach; ?>
</div>
