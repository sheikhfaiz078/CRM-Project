<div class="page-head">
  <div><h1 class="page-title">Notifications</h1><p class="page-sub">Assignments, due follow-ups, approvals, orders, payments, stock and service alerts.</p></div>
  <div class="page-actions">
    <a href="<?= e(url('notifications/preferences')) ?>" class="btn btn-light"><i class="fa-solid fa-sliders"></i> Preferences</a>
    <button class="btn btn-primary" data-post="<?= e(url('notifications/read-all')) ?>" data-params='{"reload":1}'><i class="fa-solid fa-check-double"></i> Mark all read</button>
  </div>
</div>
<div class="card">
  <div class="filter-chips">
    <a class="chip<?= input('filter') !== 'unread' ? ' active' : '' ?>" href="<?= e(url('notifications')) ?>">All</a>
    <a class="chip<?= input('filter') === 'unread' ? ' active' : '' ?>" href="<?= e(url('notifications', ['filter' => 'unread'])) ?>">Unread</a>
  </div>
  <?php if (!$page['rows']): ?>
    <?= empty_state('All caught up', 'New alerts will appear here and in the bell menu.', 'fa-regular fa-bell') ?>
  <?php else: ?>
  <div>
    <?php foreach ($page['rows'] as $n): ?>
      <a class="notif-item<?= $n['is_read'] ? '' : ' unread' ?>" href="<?= e($n['link'] ? base_path() . $n['link'] : '#') ?>" data-nid="<?= (int)$n['id'] ?>">
        <span class="ni-icon"><i class="<?= e($icons[$n['type']] ?? 'fa-regular fa-bell') ?>"></i></span>
        <span class="min-w-0 flex-grow-1"><strong><?= e($n['title']) ?></strong><span class="d-block small"><?= e($n['message'] ?? '') ?></span><small><?= e(fdatetime($n['created_at'])) ?> · <?= e(lists('notification_types')[$n['type']] ?? $n['type']) ?></small></span>
        <?php if (!$n['is_read']): ?><span class="badge-soft tone-accent align-self-center">New</span><?php endif; ?>
      </a>
    <?php endforeach; ?>
  </div>
  <?php partial('pagination', ['p' => $page]); ?>
  <?php endif; ?>
</div>
