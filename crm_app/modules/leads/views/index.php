<?php
$activeStatus = (string)input('status', '');
$hasFilters = (bool)array_filter(array_diff_key($_GET, ['r' => 1, 'page' => 1, 'per_page' => 1, 'sort' => 1, 'dir' => 1, 'status' => 1]));
$sortLink = function (string $key, string $label) {
    $cur = input('sort', 'created');
    $dir = $cur === $key && input('dir') !== 'asc' ? 'asc' : 'desc';
    $icon = $cur === $key ? (input('dir') === 'asc' ? ' <i class="fa-solid fa-arrow-up-short-wide"></i>' : ' <i class="fa-solid fa-arrow-down-wide-short"></i>') : '';
    return '<a href="' . e(query_with(['sort' => $key, 'dir' => $dir, 'page' => null])) . '">' . e($label) . $icon . '</a>';
};
?>
<div class="page-head">
  <div>
    <h1 class="page-title">Leads</h1>
    <p class="page-sub"><?= num($page['total']) ?> lead<?= $page['total'] === 1 ? '' : 's' ?> match<?= $page['total'] === 1 ? 'es' : '' ?> your filters<?= Auth::can('leads.view_all') ? '' : ' · showing leads assigned to or created by you' ?></p>
  </div>
  <div class="page-actions">
    <?php if ($dupCount): ?><a href="<?= e(url('leads/duplicates')) ?>" class="btn btn-light"><i class="fa-solid fa-clone"></i> Duplicate review <span class="pill-count"><?= (int)$dupCount ?></span></a><?php endif; ?>
    <?php if (Auth::canAny('leads.assign', 'leads.view_all')): ?><a href="<?= e(url('leads/transfers')) ?>" class="btn btn-light"><i class="fa-solid fa-right-left"></i> Transfer history</a><?php endif; ?>
    <?php if (Auth::can('leads.import')): ?><a href="<?= e(url('leads/import')) ?>" class="btn btn-light"><i class="fa-solid fa-file-import"></i> Import</a><?php endif; ?>
    <?php if (Auth::can('leads.export')): ?>
    <div class="dropdown">
      <button class="btn btn-light dropdown-toggle" data-bs-toggle="dropdown" type="button"><i class="fa-solid fa-file-export"></i> Export</button>
      <ul class="dropdown-menu dropdown-menu-end">
        <li><a class="dropdown-item" href="<?= e(url('leads/export') . query_with(['format' => 'xlsx', 'page' => null])) ?>"><i class="fa-regular fa-file-excel"></i> Excel (.xlsx)</a></li>
        <li><a class="dropdown-item" href="<?= e(url('leads/export') . query_with(['format' => 'csv', 'page' => null])) ?>"><i class="fa-solid fa-file-csv"></i> CSV</a></li>
      </ul>
    </div>
    <?php endif; ?>
    <?php if (Auth::can('leads.create')): ?><a href="<?= e(url('leads/create')) ?>" class="btn btn-primary"><i class="fa-solid fa-plus"></i> Add lead</a><?php endif; ?>
  </div>
</div>

<div class="card" data-bulk-scope>
  <div class="filter-chips">
    <a class="chip<?= $activeStatus === '' && !input('status_group') ? ' active' : '' ?>" href="<?= e(query_with(['status' => null, 'status_group' => null, 'page' => null])) ?>">All</a>
    <?php foreach ($statusCounts as $s): ?>
      <a class="chip<?= $activeStatus === $s['slug'] ? ' active' : '' ?>" href="<?= e(query_with(['status' => $s['slug'], 'status_group' => null, 'page' => null])) ?>">
        <span class="badge-dot p-0 border-0 bg-transparent"><i style="background:<?= e($s['color']) ?>"></i></span><?= e($s['name']) ?> <span class="count"><?= num($s['n']) ?></span>
      </a>
    <?php endforeach; ?>
  </div>

  <form method="get" class="filters" id="leadFilters">
    <?php if (!config('pretty_urls', true)): ?><input type="hidden" name="r" value="leads"><?php endif; ?>
    <?php if ($activeStatus !== ''): ?><input type="hidden" name="status" value="<?= e($activeStatus) ?>"><?php endif; ?>
    <div class="f-search"><label for="fq">Search</label><input id="fq" type="search" name="q" value="<?= e(input('q', '')) ?>" class="form-control form-control-sm" placeholder="Name, mobile, email, company, lead ID"></div>
    <div class="f-item"><label>Source</label><select name="source_id" class="form-select form-select-sm"><?= options($sources, input('source_id'), 'All sources') ?></select></div>
    <div class="f-item"><label>Assigned to</label><select name="assigned_to" class="form-select form-select-sm"><?= options(['me' => 'Me', 'none' => 'Unassigned'] + $users, input('assigned_to'), 'Anyone') ?></select></div>
    <div class="f-item"><label>Follow-up</label><select name="followup" class="form-select form-select-sm"><?= options(['overdue' => 'Overdue', 'today' => 'Due today', 'upcoming' => 'Upcoming', 'none' => 'Not scheduled'], input('followup'), 'Any') ?></select></div>
    <div class="f-item"><label>Priority</label><select name="priority" class="form-select form-select-sm"><?= options(lists('priority'), input('priority'), 'Any') ?></select></div>
    <div class="collapse w-100<?= $hasFilters ? ' show' : '' ?>" id="moreFilters">
      <div class="d-flex flex-wrap gap-2 align-items-end">
        <div class="f-item"><label>Campaign</label><select name="campaign_id" class="form-select form-select-sm" data-search><?= options($campaigns, input('campaign_id'), 'All campaigns') ?></select></div>
        <div class="f-item"><label>City</label><select name="city" class="form-select form-select-sm" data-search><?= options(array_combine($cities, $cities) ?: [], input('city'), 'All cities') ?></select></div>
        <div class="f-item"><label>Customer category</label><select name="customer_category" class="form-select form-select-sm"><?= options(lists('customer_category'), input('customer_category'), 'All') ?></select></div>
        <div class="f-item"><label>Budget from (₹)</label><input name="budget_min" value="<?= e(input('budget_min', '')) ?>" class="form-control form-control-sm" inputmode="decimal"></div>
        <div class="f-item"><label>Budget to (₹)</label><input name="budget_max" value="<?= e(input('budget_max', '')) ?>" class="form-control form-control-sm" inputmode="decimal"></div>
        <div class="f-item"><label>Created from</label><input type="date" name="created_from" value="<?= e(input('created_from', '')) ?>" class="form-control form-control-sm"></div>
        <div class="f-item"><label>Created to</label><input type="date" name="created_to" value="<?= e(input('created_to', '')) ?>" class="form-control form-control-sm"></div>
        <div class="f-item"><label>Follow-up from</label><input type="date" name="followup_from" value="<?= e(input('followup_from', '')) ?>" class="form-control form-control-sm"></div>
        <div class="f-item"><label>Follow-up to</label><input type="date" name="followup_to" value="<?= e(input('followup_to', '')) ?>" class="form-control form-control-sm"></div>
      </div>
    </div>
    <div class="d-flex gap-2 ms-auto">
      <button type="button" class="btn btn-sm btn-light" data-bs-toggle="collapse" data-bs-target="#moreFilters" aria-expanded="<?= $hasFilters ? 'true' : 'false' ?>"><i class="fa-solid fa-sliders"></i> More</button>
      <a href="<?= e(url('leads')) ?>" class="btn btn-sm btn-light">Reset</a>
      <button class="btn btn-sm btn-primary" type="submit"><i class="fa-solid fa-magnifying-glass"></i> Apply</button>
    </div>
  </form>

  <form class="bulk-bar" method="post" action="<?= e(url('leads/bulk')) ?>" data-ajax id="bulkForm">
    <?= csrf_field() ?><input type="hidden" name="ids" value="">
    <strong><span data-bulk-count>0</span> selected</strong>
    <select name="bulk_action" class="form-select form-select-sm w-auto" id="bulkAction" required>
      <option value="">Choose action…</option>
      <?php if (Auth::can('leads.assign')): ?><option value="assign">Assign to…</option><option value="round_robin">Distribute round-robin</option><?php endif; ?>
      <?php if (Auth::can('leads.edit')): ?><option value="status">Change status…</option><option value="priority">Set priority…</option><?php endif; ?>
      <?php if (Auth::can('leads.delete')): ?><option value="delete">Delete</option><?php endif; ?>
    </select>
    <select name="assigned_to" class="form-select form-select-sm w-auto" data-bulk-field="assign" hidden><?= options($users, null, 'Unassign') ?></select>
    <input name="note" class="form-control form-control-sm w-auto" data-bulk-field="reason" maxlength="255" placeholder="Reason for the transfer (optional)" aria-label="Reason for the transfer" hidden>
    <select name="status_id" class="form-select form-select-sm w-auto" data-bulk-field="status" hidden><?= options($statusIds) ?></select>
    <select name="lost_reason_id" class="form-select form-select-sm w-auto" data-bulk-field="lost" hidden><?= options($lostReasons, null, 'Lost reason…') ?></select>
    <select name="priority" class="form-select form-select-sm w-auto" data-bulk-field="priority" hidden><?= options(lists('priority')) ?></select>
    <button class="btn btn-sm btn-primary" type="submit">Apply</button>
  </form>

  <?php if (!$page['rows']): ?>
    <?= empty_state($hasFilters || $activeStatus ? 'No leads match these filters' : 'No leads yet', $hasFilters || $activeStatus ? 'Try removing a filter or searching by mobile number.' : 'Add your first lead, import a file, or connect your website form.', 'fa-solid fa-user-plus',
        Auth::can('leads.create') ? '<a href="' . e(url('leads/create')) . '" class="btn btn-primary btn-sm"><i class="fa-solid fa-plus"></i> Add lead</a>' : '') ?>
  <?php else: ?>
  <div class="table-responsive">
    <table class="table table-hover table-stack align-middle">
      <thead><tr>
        <th class="col-check"><input type="checkbox" class="form-check-input" data-check-all aria-label="Select all"></th>
        <th><?= $sortLink('name', 'Lead') ?></th>
        <th>Contact</th>
        <th><?= $sortLink('status', 'Status') ?></th>
        <th>Source</th>
        <th class="num"><?= $sortLink('budget', 'Budget') ?></th>
        <th>Assigned</th>
        <th><?= $sortLink('followup', 'Next follow-up') ?></th>
        <th><?= $sortLink('created', 'Created') ?></th>
        <th class="col-actions"><span class="visually-hidden">Actions</span></th>
      </tr></thead>
      <tbody>
      <?php foreach ($page['rows'] as $l):
          $fu = $l['next_followup_at'];
          $fuClass = $fu ? (strtotime($fu) < time() ? 'overdue' : (date('Y-m-d', strtotime($fu)) === today() ? 'today' : '')) : ''; ?>
        <tr data-href="<?= e(url('leads/view', ['id' => $l['id']])) ?>" class="cursor-pointer">
          <td class="col-check"><input type="checkbox" class="form-check-input" data-row-check value="<?= (int)$l['id'] ?>" aria-label="Select <?= e($l['full_name']) ?>"></td>
          <td data-label="Lead">
            <a href="<?= e(url('leads/view', ['id' => $l['id']])) ?>" class="cell-title"><?= e($l['full_name']) ?></a>
            <?php if ($l['priority'] === 'hot' || $l['priority'] === 'high'): ?> <?= badge('priority', $l['priority']) ?><?php endif; ?>
            <?php if ($l['duplicate_status'] === 'pending'): ?> <span class="badge-soft tone-warning" title="Possible duplicate"><i class="fa-solid fa-clone"></i></span><?php endif; ?>
            <span class="cell-sub"><?= e($l['lead_code']) ?><?= $l['company_name'] ? ' · ' . e($l['company_name']) : '' ?><?= $l['city'] ? ' · ' . e($l['city']) : '' ?></span>
          </td>
          <td data-label="Contact"><span class="tnum"><?= e($l['mobile']) ?></span><span class="cell-sub"><?= e($l['email'] ?: '') ?></span></td>
          <td data-label="Status"><?= color_badge($l['status_name'], $l['status_color']) ?></td>
          <td data-label="Source"><?= e($l['source_name'] ?? '—') ?><?= $l['campaign_name'] ? '<span class="cell-sub">' . e(str_limit($l['campaign_name'], 28)) . '</span>' : '' ?></td>
          <td data-label="Budget" class="num"><?= $l['estimated_budget'] !== null ? e(inr_short($l['estimated_budget'])) : '—' ?></td>
          <td data-label="Assigned"><?= $l['assignee'] ? avatar($l['assignee'], 'sm') . ' <span class="small">' . e($l['assignee']) . '</span>' : '<span class="text-body-secondary small">Unassigned</span>' ?></td>
          <td data-label="Next follow-up"><span class="when <?= $fuClass ?>"><?= $fu ? e(date('d M, h:i A', strtotime($fu))) : '—' ?></span></td>
          <td data-label="Created"><span class="small"><?= e(fdate($l['created_at'])) ?></span></td>
          <td class="col-actions">
            <a class="icon-btn" href="tel:<?= e($l['mobile']) ?>" title="Call <?= e($l['mobile']) ?>"><i class="fa-solid fa-phone"></i></a>
            <?php if (Auth::can('whatsapp.use')): ?><button class="icon-btn wa" data-modal="<?= e(url('whatsapp/compose', ['lead_id' => $l['id']])) ?>" title="WhatsApp"><i class="fa-brands fa-whatsapp"></i></button><?php endif; ?>
            <?php if (Auth::can('followups.manage')): ?><button class="icon-btn" data-modal="<?= e(url('followups/form', ['lead_id' => $l['id']])) ?>" title="Schedule follow-up"><i class="fa-regular fa-calendar-plus"></i></button><?php endif; ?>
            <?php if (Auth::can('leads.edit')): ?><button class="icon-btn" data-modal="<?= e(url('leads/status-form', ['id' => $l['id']])) ?>" title="Change status"><i class="fa-solid fa-arrow-right-arrow-left"></i></button><?php endif; ?>
          </td>
        </tr>
      <?php endforeach; ?>
      </tbody>
    </table>
  </div>
  <?php partial('pagination', ['p' => $page]); ?>
  <?php endif; ?>
</div>

<script>
document.getElementById('bulkAction')?.addEventListener('change', function () {
  var v = this.value, f = this.form;
  f.querySelectorAll('[data-bulk-field]').forEach(function (el) { el.hidden = true; });
  if (v === 'assign') f.querySelector('[data-bulk-field="assign"]').hidden = false;
  if (v === 'assign' || v === 'round_robin') f.querySelector('[data-bulk-field="reason"]').hidden = false;
  if (v === 'status') { f.querySelector('[data-bulk-field="status"]').hidden = false; f.querySelector('[data-bulk-field="lost"]').hidden = false; }
  if (v === 'priority') f.querySelector('[data-bulk-field="priority"]').hidden = false;
  f.toggleAttribute('data-confirm', v === 'delete');
  if (v === 'delete') { f.setAttribute('data-confirm', 'Delete the selected leads? They are removed from lists but kept in the audit log.'); f.setAttribute('data-danger', ''); }
});
</script>
