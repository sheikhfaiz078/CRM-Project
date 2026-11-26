<?php
/** @var array $p result of paginate() */
$page = $p['page'];
$pages = $p['pages'];
$from = $p['total'] ? ($page - 1) * $p['per_page'] + 1 : 0;
$to = min($p['total'], $page * $p['per_page']);
?>
<div class="pager">
  <span class="pager-info">Showing <strong><?= num($from) ?>–<?= num($to) ?></strong> of <strong><?= num($p['total']) ?></strong></span>
  <?php if ($pages > 1): ?>
  <nav aria-label="Pagination"><ul class="pagination pagination-sm mb-0">
    <li class="page-item<?= $page <= 1 ? ' disabled' : '' ?>"><a class="page-link" href="<?= e(query_with(['page' => max(1, $page - 1)])) ?>" aria-label="Previous">&lsaquo;</a></li>
    <?php
    $window = array_unique(array_filter([1, $page - 2, $page - 1, $page, $page + 1, $page + 2, $pages], fn($n) => $n >= 1 && $n <= $pages));
    sort($window);
    $prev = 0;
    foreach ($window as $n):
        if ($prev && $n > $prev + 1): ?><li class="page-item disabled"><span class="page-link">…</span></li><?php endif; ?>
      <li class="page-item<?= $n === $page ? ' active' : '' ?>"><a class="page-link" href="<?= e(query_with(['page' => $n])) ?>"><?= $n ?></a></li>
    <?php $prev = $n; endforeach; ?>
    <li class="page-item<?= $page >= $pages ? ' disabled' : '' ?>"><a class="page-link" href="<?= e(query_with(['page' => min($pages, $page + 1)])) ?>" aria-label="Next">&rsaquo;</a></li>
  </ul></nav>
  <?php endif; ?>
  <form method="get" class="pager-size">
    <?php foreach ($_GET as $k => $v): if (in_array($k, ['per_page', 'page', 'r'], true) || is_array($v)) continue; ?>
      <input type="hidden" name="<?= e($k) ?>" value="<?= e($v) ?>">
    <?php endforeach; ?>
    <?php if (isset($_GET['r'])): ?><input type="hidden" name="r" value="<?= e($_GET['r']) ?>"><?php endif; ?>
    <select name="per_page" class="form-select form-select-sm" onchange="this.form.submit()" aria-label="Rows per page">
      <?php foreach ([25, 50, 100] as $n): ?><option value="<?= $n ?>"<?= selected($n, $p['per_page']) ?>><?= $n ?> / page</option><?php endforeach; ?>
    </select>
  </form>
</div>
