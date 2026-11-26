<?php
/** Shared date-range selector. @var string $key @var string $from @var string $to @var string $route */
require_once APP_ROOT . '/modules/dashboard/controller.php';
?>
<form class="page-actions" method="get">
  <?php if (!config('pretty_urls', true)): ?><input type="hidden" name="r" value="<?= e($route) ?>"><?php endif; ?>
  <?php foreach (($keep ?? []) as $k => $val): ?><input type="hidden" name="<?= e($k) ?>" value="<?= e($val) ?>"><?php endforeach; ?>
  <select name="range" class="form-select form-select-sm w-auto" data-range aria-label="Date range"><?= options(DashboardController::RANGES, $key) ?></select>
  <span class="d-flex gap-2 align-items-center" data-custom-range <?= $key === 'custom' ? '' : 'hidden' ?>>
    <input type="date" name="from" value="<?= e($from) ?>" class="form-control form-control-sm" aria-label="From">
    <input type="date" name="to" value="<?= e($to) ?>" class="form-control form-control-sm" aria-label="To">
    <button class="btn btn-sm btn-primary" type="submit">Apply</button>
  </span>
  <?= $extra ?? '' ?>
</form>
