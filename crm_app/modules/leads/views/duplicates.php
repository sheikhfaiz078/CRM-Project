<div class="page-head">
  <div>
    <div class="crumbs"><a href="<?= e(url('leads')) ?>">Leads</a><i class="fa-solid fa-chevron-right"></i>Duplicate review</div>
    <h1 class="page-title">Duplicate review</h1>
    <p class="page-sub">New leads whose mobile number or e-mail matched an existing record. Decide each one so nothing is double-counted. Mode: <strong><?= e(ucfirst((string)setting('duplicate_mode', 'warn'))) ?></strong> (change in Settings → Leads).</p>
  </div>
</div>
<div class="card">
  <?php if (!$rows): ?>
    <?= empty_state('Queue is clear', 'No leads are waiting for duplicate review.', 'fa-solid fa-clone') ?>
  <?php else: ?>
  <div class="table-responsive">
    <table class="table table-stack align-middle">
      <thead><tr><th>New lead</th><th>Matches existing</th><th>Received</th><th class="col-actions">Decision</th></tr></thead>
      <tbody>
      <?php foreach ($rows as $r): ?>
        <tr>
          <td data-label="New lead">
            <a class="cell-title" href="<?= e(url('leads/view', ['id' => $r['id']])) ?>"><?= e($r['full_name']) ?></a>
            <span class="cell-sub"><?= e($r['lead_code']) ?> · <?= e($r['mobile']) ?><?= $r['email'] ? ' · ' . e($r['email']) : '' ?></span>
            <span class="cell-sub"><?= e($r['status_name']) ?> · <?= e($r['assignee'] ?? 'Unassigned') ?></span>
          </td>
          <td data-label="Matches">
            <?php if ($r['orig_code']): ?>
            <a class="cell-title" href="<?= e(url('leads/view', ['id' => $r['duplicate_of']])) ?>"><?= e($r['orig_name']) ?></a>
            <span class="cell-sub"><?= e($r['orig_code']) ?> · <?= e($r['orig_mobile']) ?><?= $r['orig_email'] ? ' · ' . e($r['orig_email']) : '' ?></span>
            <span class="cell-sub"><?= e($r['orig_status']) ?> · <?= e($r['orig_assignee'] ?? 'Unassigned') ?></span>
            <?php else: ?><span class="text-body-secondary">Matches an existing customer</span><?php endif; ?>
          </td>
          <td data-label="Received"><?= e(fdatetime($r['created_at'])) ?></td>
          <td class="col-actions">
            <div class="d-flex gap-1 flex-wrap justify-content-end">
              <?php if ($r['orig_code']): ?><button class="btn btn-xs btn-primary" data-post="<?= e(url('leads/duplicate-action')) ?>" data-params='<?= e(json_encode(['id' => $r['id'], 'action' => 'merge'])) ?>' data-confirm="Merge this lead into <?= e($r['orig_code']) ?>? Notes, follow-ups, quotations and files move to the original; empty fields on the original are filled in." data-confirm-text="Merge">Merge</button><?php endif; ?>
              <button class="btn btn-xs btn-light" data-post="<?= e(url('leads/duplicate-action')) ?>" data-params='<?= e(json_encode(['id' => $r['id'], 'action' => 'keep'])) ?>'>Not a duplicate</button>
              <button class="btn btn-xs btn-outline-danger" data-post="<?= e(url('leads/duplicate-action')) ?>" data-params='<?= e(json_encode(['id' => $r['id'], 'action' => 'lost'])) ?>' data-confirm="Close this lead as Lost with reason “Duplicate Lead”?" data-danger>Close as duplicate</button>
            </div>
          </td>
        </tr>
      <?php endforeach; ?>
      </tbody>
    </table>
  </div>
  <?php endif; ?>
</div>
