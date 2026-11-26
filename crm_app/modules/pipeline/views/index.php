<?php
$grandCount = array_sum(array_map(fn($t) => (int)$t['n'], $totals));
$grandValue = array_sum(array_map(fn($t) => (float)$t['v'], $totals));
?>
<div class="page-head">
  <div>
    <h1 class="page-title">Sales pipeline</h1>
    <p class="page-sub"><?= num($grandCount) ?> leads · <?= e(inr_short($grandValue)) ?> estimated budget<?= $canMove ? ' · drag a card to change its stage' : '' ?></p>
  </div>
  <form method="get" class="page-actions">
    <?php if (!config('pretty_urls', true)): ?><input type="hidden" name="r" value="pipeline"><?php endif; ?>
    <input type="search" name="q" value="<?= e(input('q', '')) ?>" class="form-control form-control-sm w-auto" placeholder="Filter cards…" aria-label="Filter cards">
    <select name="assigned_to" class="form-select form-select-sm w-auto" data-autosubmit aria-label="Assigned to"><?= options(['me' => 'My leads'] + $users, input('assigned_to'), 'Everyone') ?></select>
    <select name="source_id" class="form-select form-select-sm w-auto" data-autosubmit aria-label="Source"><?= options($sources, input('source_id'), 'All sources') ?></select>
    <select name="priority" class="form-select form-select-sm w-auto" data-autosubmit aria-label="Priority"><?= options(lists('priority'), input('priority'), 'Any priority') ?></select>
    <label class="form-check small mb-0 d-flex align-items-center gap-2"><input type="checkbox" class="form-check-input mt-0" name="show_closed" value="1" data-autosubmit<?= checked(input('show_closed')) ?>> Older won / lost</label>
  </form>
</div>

<div class="kanban" id="kanban" data-move-url="<?= e(url('pipeline/move')) ?>" data-can-move="<?= $canMove ? '1' : '0' ?>">
  <?php foreach ($statuses as $st):
      $sid = (int)$st['id'];
      $t = $totals[$sid] ?? ['n' => 0, 'v' => 0]; ?>
  <section class="kanban-col" aria-label="<?= e($st['name']) ?>">
    <header class="kanban-head">
      <div class="kh-title"><i style="background:<?= e($st['color']) ?>"></i><?= e($st['name']) ?></div>
      <div class="kh-meta"><span><strong class="text-ink" data-count><?= num($t['n']) ?></strong> leads</span><span data-value data-raw="<?= (float)$t['v'] ?>"><?= e(inr_short($t['v'])) ?></span></div>
    </header>
    <div class="kanban-list" data-status="<?= $sid ?>" data-slug="<?= e($st['slug']) ?>">
      <?php if (!$cards[$sid]): ?><div class="kanban-empty">No leads in this stage</div><?php endif; ?>
      <?php foreach ($cards[$sid] as $c):
          $fu = $c['next_followup_at'];
          $over = $fu && strtotime($fu) < time(); ?>
      <article class="kanban-card" data-id="<?= (int)$c['id'] ?>" data-value="<?= (float)$c['estimated_budget'] ?>">
        <a class="kc-name" href="<?= e(url('leads/view', ['id' => $c['id']])) ?>"><?= e($c['full_name']) ?></a>
        <span class="kc-sub"><?= e($c['company_name'] ?: $c['lead_code']) ?><?= $c['city'] ? ' · ' . e($c['city']) : '' ?></span>
        <div class="kc-foot">
          <span class="fw-600 text-ink tnum"><?= $c['estimated_budget'] !== null ? e(inr_short($c['estimated_budget'])) : '—' ?></span>
          <span class="d-flex align-items-center gap-1">
            <?php if (in_array($c['priority'], ['hot', 'high'], true)): ?><?= badge('priority', $c['priority']) ?><?php endif; ?>
            <?php if ($fu): ?><span class="when <?= $over ? 'overdue' : '' ?>" title="Next follow-up"><i class="fa-regular fa-clock"></i> <?= e(date('d M', strtotime($fu))) ?></span><?php endif; ?>
            <?php if ($c['assignee']): ?><?= avatar($c['assignee'], 'sm') ?><?php endif; ?>
          </span>
        </div>
      </article>
      <?php endforeach; ?>
    </div>
    <?php if ((int)$t['n'] > $perColumn): ?><div class="kanban-more"><a href="<?= e(url('leads', ['status' => $st['slug']])) ?>">View all <?= num($t['n']) ?> in list</a></div><?php endif; ?>
  </section>
  <?php endforeach; ?>
</div>
