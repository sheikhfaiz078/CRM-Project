<div class="page-head">
  <div><h1 class="page-title">Search results</h1><p class="page-sub"><?= $q !== '' ? 'For “' . e($q) . '”' : 'Type at least two characters in the search bar.' ?></p></div>
</div>
<?php if (!$groups): ?>
  <div class="card"><?= empty_state('No matches', 'Search by name, mobile number, e-mail, company, Lead ID, SKU, quotation, order or invoice number.', 'fa-solid fa-magnifying-glass') ?></div>
<?php else: ?>
<div class="row g-4">
  <?php foreach ($groups as $g): ?>
  <div class="col-lg-6">
    <div class="card h-100">
      <div class="card-header"><h6><i class="<?= e($g['icon']) ?> text-accent me-2"></i><?= e($g['label']) ?></h6><span class="pill-count"><?= count($g['items']) ?></span></div>
      <ul class="list-rows">
        <?php foreach ($g['items'] as $it): ?><li><div class="lr-main"><a class="lr-title" href="<?= e($it['url']) ?>"><?= e($it['title']) ?></a><span class="lr-sub"><?= e($it['sub']) ?></span></div></li><?php endforeach; ?>
      </ul>
    </div>
  </div>
  <?php endforeach; ?>
</div>
<?php endif; ?>
