<div class="page-head">
  <div><h1 class="page-title">Sales team</h1><p class="page-sub">Performance from <?= e(fdate($from)) ?> to <?= e(fdate($to)) ?>, calculated from actual leads, calls, quotations and orders.</p></div>
  <?php ob_start(); ?>
    <?php if (Auth::can('team.performance')): ?><a href="<?= e(url('team/performance', ['range' => $key, 'from' => $from, 'to' => $to])) ?>" class="btn btn-sm btn-light"><i class="fa-solid fa-chart-column"></i> Compare</a><?php endif; ?>
    <?php if (Auth::can('users.manage')): ?><button type="button" class="btn btn-sm btn-primary" data-modal="<?= e(url('team/form')) ?>" data-modal-size="lg"><i class="fa-solid fa-user-plus"></i> Add user</button><?php endif; ?>
  <?php $extra = ob_get_clean(); partial('range_filter', ['key' => $key, 'from' => $from, 'to' => $to, 'route' => 'team', 'extra' => $extra, 'keep' => array_filter(['show' => input('show'), 'role_id' => input('role_id')])]); ?>
</div>
<div class="card">
  <form method="get" class="filters">
    <?php if (!config('pretty_urls', true)): ?><input type="hidden" name="r" value="team"><?php endif; ?>
    <input type="hidden" name="range" value="<?= e($key) ?>"><input type="hidden" name="from" value="<?= e($from) ?>"><input type="hidden" name="to" value="<?= e($to) ?>">
    <div class="f-item"><label>Role</label><select name="role_id" class="form-select form-select-sm" data-autosubmit><?= options($roles, input('role_id'), 'All roles') ?></select></div>
    <div class="f-item"><label>Show</label><select name="show" class="form-select form-select-sm" data-autosubmit><?= options(['all' => 'Active and inactive'], input('show'), 'Active only') ?></select></div>
  </form>
  <div class="table-responsive">
    <table class="table table-hover table-stack align-middle">
      <thead><tr><th>Employee</th><th>Role</th><th class="num" title="Leads assigned (created in period)">Assigned</th><th class="num">Contacted</th><th class="num">Calls</th><th class="num">Interested</th><th class="num">Quotes</th><th class="num">Orders</th><th class="num">Revenue</th><th class="num">Conv.</th><th class="num" title="Pending / overdue follow-ups">Follow-ups</th><th class="num">Lost</th><th class="col-actions"></th></tr></thead>
      <tbody>
      <?php foreach ($users as $u): $m = $stats[(int)$u['id']]; ?>
        <tr class="<?= $u['is_active'] ? '' : 'text-body-secondary' ?>">
          <td data-label="Employee"><div class="d-flex align-items-center gap-2"><?= avatar($u['name']) ?><div class="min-w-0"><a class="cell-title" href="<?= e(url('team/view', ['id' => $u['id'], 'range' => $key, 'from' => $from, 'to' => $to])) ?>"><?= e($u['name']) ?></a><span class="cell-sub"><?= e($u['employee_code'] ?? '') ?> · <?= e($u['designation'] ?? '') ?><?= !empty($u['territory']) ? ' · ' . e($u['territory']) : '' ?><?= $u['in_round_robin'] ? ' · <i class="fa-solid fa-rotate" title="In round-robin pool"></i>' : '' ?></span></div></div></td>
          <td data-label="Role"><?= e($u['role_name']) ?><?= $u['is_active'] ? '' : ' <span class="badge-soft tone-muted">Inactive</span>' ?></td>
          <td data-label="Assigned" class="num"><?= num($m['assigned']) ?></td>
          <td data-label="Contacted" class="num"><?= num($m['contacted']) ?></td>
          <td data-label="Calls" class="num"><?= num($m['calls']) ?></td>
          <td data-label="Interested" class="num"><?= num($m['interested']) ?></td>
          <td data-label="Quotes" class="num"><?= num($m['quotations']) ?></td>
          <td data-label="Orders" class="num"><?= num($m['orders']) ?></td>
          <td data-label="Revenue" class="num fw-600"><?= e(inr_short($m['revenue'])) ?></td>
          <td data-label="Conversion" class="num"><?= e($m['conversion']) ?>%</td>
          <td data-label="Follow-ups" class="num"><?= num($m['pending_fu']) ?><?= $m['overdue_fu'] ? ' / <span class="text-danger fw-600">' . num($m['overdue_fu']) . '</span>' : '' ?></td>
          <td data-label="Lost" class="num"><?= num($m['lost']) ?></td>
          <td class="col-actions">
            <?php if (Auth::can('users.manage')): ?>
              <button class="icon-btn" data-modal="<?= e(url('team/form', ['id' => $u['id']])) ?>" data-modal-size="lg" title="Edit"><i class="fa-solid fa-pen"></i></button>
              <?php if ((int)$u['id'] !== Auth::id()): ?><button class="icon-btn <?= $u['is_active'] ? 'danger' : '' ?>" data-post="<?= e(url('team/toggle')) ?>" data-params='<?= e(json_encode(['id' => $u['id']])) ?>' data-confirm="<?= $u['is_active'] ? 'Deactivate ' . e($u['name']) . '? They will be signed out and cannot sign in.' : 'Activate ' . e($u['name']) . '?' ?>"<?= $u['is_active'] ? ' data-danger' : '' ?> title="<?= $u['is_active'] ? 'Deactivate' : 'Activate' ?>"><i class="fa-solid <?= $u['is_active'] ? 'fa-user-slash' : 'fa-user-check' ?>"></i></button><?php endif; ?>
            <?php endif; ?>
          </td>
        </tr>
      <?php endforeach; ?>
      </tbody>
    </table>
  </div>
</div>
