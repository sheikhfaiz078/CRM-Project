<?php
$id = (int)$lead['id'];
$pendingFu = array_values(array_filter($followups, fn($f) => $f['status'] === 'pending'));
$isClosed = in_array($lead['status_slug'], ['won', 'lost'], true);
$dl = function (string $label, $value) {
    echo '<div><dt>' . e($label) . '</dt><dd>' . ($value !== null && $value !== '' ? e($value) : '<span class="text-body-secondary">—</span>') . '</dd></div>';
};
?>
<div class="page-head">
  <div class="profile-head">
    <?= avatar($lead['full_name'], 'lg') ?>
    <div>
      <div class="crumbs"><a href="<?= e(url('leads')) ?>">Leads</a><i class="fa-solid fa-chevron-right"></i><?= e($lead['lead_code']) ?></div>
      <h2><?= e($lead['full_name']) ?> <?= color_badge($lead['status_name'], $lead['status_color']) ?> <?= in_array($lead['priority'], ['high', 'hot'], true) ? badge('priority', $lead['priority']) : '' ?></h2>
      <div class="meta-row">
        <?php if ($lead['company_name']): ?><span><i class="fa-solid fa-building"></i><?= e($lead['company_name']) ?></span><?php endif; ?>
        <span><i class="fa-solid fa-phone"></i><a href="tel:<?= e($lead['mobile']) ?>"><?= e($lead['mobile']) ?></a></span>
        <?php if ($lead['email']): ?><span><i class="fa-solid fa-envelope"></i><a href="mailto:<?= e($lead['email']) ?>"><?= e($lead['email']) ?></a></span><?php endif; ?>
        <?php if ($lead['city']): ?><span><i class="fa-solid fa-location-dot"></i><?= e($lead['city']) ?><?= $lead['state'] ? ', ' . e($lead['state']) : '' ?></span><?php endif; ?>
        <span><i class="fa-regular fa-clock"></i>Created <?= e(fdate($lead['created_at'])) ?></span>
        <?php if ((int)$calls['attempts'] > 0): ?><span><i class="fa-solid fa-phone-volume"></i><?= num($calls['attempts']) ?> call<?= (int)$calls['attempts'] === 1 ? '' : 's' ?>, <?= num($calls['talks']) ?> answered</span><?php endif; ?>
      </div>
      <?php if ($sla): $late = $sla['status'] === 'overdue' || strtotime($sla['due_at']) <= time(); ?>
      <div class="sla-chip <?= $late ? 'is-late' : '' ?>" role="status">
        <i class="fa-solid fa-stopwatch"></i>
        <?php if ($late): ?>First call overdue: no call recorded since <?= e(fdatetime($sla['assigned_at'])) ?>. Call now and record it below.
        <?php else: ?>First call due by <?= e(fdatetime($sla['due_at'])) ?>.<?php endif; ?>
      </div>
      <?php endif; ?>
    </div>
  </div>
  <div class="page-actions">
    <a href="tel:<?= e($lead['mobile']) ?>" class="btn btn-light"><i class="fa-solid fa-phone"></i> Call</a>
    <?php if (Auth::can('whatsapp.use')): ?><button class="btn btn-whatsapp" data-modal="<?= e(url('whatsapp/compose', ['lead_id' => $id])) ?>"><i class="fa-brands fa-whatsapp"></i> WhatsApp</button><?php endif; ?>
    <?php if (Auth::can('followups.manage')): ?><button class="btn btn-light" data-modal="<?= e(url('followups/form', ['lead_id' => $id])) ?>"><i class="fa-regular fa-calendar-plus"></i> Follow-up</button><?php endif; ?>
    <?php if (Auth::can('quotations.create')): ?><a class="btn btn-light" href="<?= e(url('quotations/create', ['lead_id' => $id])) ?>"><i class="fa-solid fa-file-invoice"></i> Quotation</a><?php endif; ?>
    <div class="dropdown">
      <button class="btn btn-light" data-bs-toggle="dropdown" type="button" aria-label="More actions"><i class="fa-solid fa-ellipsis"></i></button>
      <ul class="dropdown-menu dropdown-menu-end">
        <?php if (Auth::can('leads.edit')): ?><li><a class="dropdown-item" href="<?= e(url('leads/edit', ['id' => $id])) ?>"><i class="fa-solid fa-pen"></i> Edit lead</a></li><?php endif; ?>
        <?php if (Auth::can('customers.create') && !$lead['customer_id']): ?><li><a class="dropdown-item" href="#" data-post="<?= e(url('leads/convert')) ?>" data-params='<?= e(json_encode(['id' => $id])) ?>' data-confirm="Create a customer profile from this lead? The full lead history stays linked." data-confirm-text="Convert"><i class="fa-solid fa-handshake"></i> Convert to customer</a></li><?php endif; ?>
        <?php if (Auth::can('tasks.manage')): ?><li><a class="dropdown-item" href="#" data-modal="<?= e(url('tasks/form', ['related_type' => 'lead', 'related_id' => $id])) ?>"><i class="fa-solid fa-list-check"></i> Add task</a></li><?php endif; ?>
        <?php if (Auth::can('leads.delete')): ?><li><hr class="dropdown-divider"></li><li><a class="dropdown-item text-danger" href="#" data-post="<?= e(url('leads/delete')) ?>" data-params='<?= e(json_encode(['id' => $id])) ?>' data-confirm="Delete this lead? It will be hidden from all lists; the audit log keeps a record." data-danger data-confirm-text="Delete"><i class="fa-solid fa-trash"></i> Delete lead</a></li><?php endif; ?>
      </ul>
    </div>
  </div>
</div>

<?php if ($lead['duplicate_status'] === 'pending'): ?>
<div class="alert alert-warning d-flex justify-content-between align-items-center gap-3">
  <span><i class="fa-solid fa-clone me-1"></i> Flagged as a possible duplicate<?= $duplicateOf ? ' of <a href="' . e(url('leads/view', ['id' => $duplicateOf['id']])) . '">' . e($duplicateOf['lead_code'] . ' – ' . $duplicateOf['full_name']) . '</a>' : '' ?>.</span>
  <?php if (Auth::can('leads.duplicates')): ?><a href="<?= e(url('leads/duplicates')) ?>" class="btn btn-sm btn-light">Review</a><?php endif; ?>
</div>
<?php endif; ?>

<div class="row g-4">
  <div class="col-xl-8">
    <div class="card">
      <div class="card-header pb-0 border-0">
        <ul class="nav nav-tabs-line w-100" role="tablist">
          <li class="nav-item" role="presentation"><button class="nav-link active" data-bs-toggle="tab" data-bs-target="#tOverview" type="button" role="tab">Overview</button></li>
          <li class="nav-item" role="presentation"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#tActivity" type="button" role="tab">Activity <span class="pill-count"><?= count($activities) ?></span></button></li>
          <li class="nav-item" role="presentation"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#tFollow" type="button" role="tab">Follow-ups <span class="pill-count"><?= count($followups) ?></span></button></li>
          <li class="nav-item" role="presentation"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#tQuotes" type="button" role="tab">Quotations <span class="pill-count"><?= count($quotes) ?></span></button></li>
          <li class="nav-item" role="presentation"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#tWa" type="button" role="tab">WhatsApp</button></li>
          <li class="nav-item" role="presentation"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#tFiles" type="button" role="tab">Files <span class="pill-count"><?= count($attachments) ?></span></button></li>
          <li class="nav-item" role="presentation"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#tAssign" type="button" role="tab">Assignment</button></li>
        </ul>
      </div>
      <div class="tab-content">
        <div class="tab-pane fade show active card-body" id="tOverview" role="tabpanel">
          <h6 class="small-caps mb-3">Business information</h6>
          <dl class="dl-grid mb-4">
            <?php $dl('Customer type', lists('customer_type')[$lead['customer_type']] ?? $lead['customer_type']); $dl('Customer category', $lead['customer_category']); $dl('Business category', $lead['business_category']);
            $dl('Gym type', $lead['gym_type']); $dl('Business name', $lead['business_name']); $dl('New / existing', lists('project_type')[$lead['project_type'] ?? ''] ?? null);
            $dl('Business size', $lead['business_size']); $dl('Gym members', $lead['gym_members']); $dl('Estimated budget', $lead['estimated_budget'] !== null ? inr($lead['estimated_budget']) : null);
            $dl('Purchase timeline', $lead['purchase_timeline']); $dl('Current setup', $lead['current_setup']); ?>
          </dl>
          <?php if ($lead['requirement']): ?>
          <h6 class="small-caps mb-2">Project requirement</h6>
          <div class="alert alert-soft mb-4"><?= nl2br_e($lead['requirement']) ?></div>
          <?php endif; ?>
          <h6 class="small-caps mb-3">Contact &amp; address</h6>
          <dl class="dl-grid mb-4">
            <?php $dl('Mobile', $lead['mobile']); $dl('Alternate mobile', $lead['alt_mobile']); $dl('Email', $lead['email']); $dl('Address', $lead['address']);
            $dl('City', $lead['city']); $dl('State', $lead['state']); $dl('Country', $lead['country']); $dl('PIN code', $lead['pincode']); ?>
          </dl>
          <h6 class="small-caps mb-3">Acquisition</h6>
          <dl class="dl-grid">
            <?php $dl('Lead source', $lead['source_name']); $dl('Marketing channel', $lead['marketing_channel']); $dl('Platform', $lead['platform']);
            $dl('Campaign', $lead['campaign_label'] ?: $lead['campaign_name']); $dl('Ad set', $lead['adset_name']); $dl('Ad', $lead['ad_name']);
            $dl('Landing page', $lead['landing_page']); $dl('UTM source', $lead['utm_source']); $dl('UTM medium', $lead['utm_medium']); $dl('UTM campaign', $lead['utm_campaign']);
            $dl('Created by', $lead['creator'] ?? 'System / import'); $dl('Lead created', fdatetime($lead['created_at'])); ?>
          </dl>
          <?php if ($meta): ?>
          <h6 class="small-caps mt-4 mb-3">Meta lead ad</h6>
          <dl class="dl-grid">
            <?php $dl('Platform', ucfirst((string)$meta['platform'])); $dl('Meta lead ID', $meta['leadgen_id']); $dl('Form ID', $meta['form_id']); $dl('Page ID', $meta['page_id']);
            $dl('Campaign ID', $meta['campaign_id']); $dl('Ad set ID', $meta['adset_id']); $dl('Ad ID', $meta['ad_id']); $dl('Submitted on Meta', $meta['meta_created_at'] ? fdatetime($meta['meta_created_at']) : null); ?>
          </dl>
          <?php endif; ?>
        </div>

        <div class="tab-pane fade card-body" id="tActivity" role="tabpanel">
          <?php if (Auth::can('leads.edit') || Auth::can('followups.manage')): ?>
          <form method="post" action="<?= e(url('leads/note')) ?>" data-ajax data-reset class="mb-4">
            <?= csrf_field() ?><input type="hidden" name="id" value="<?= $id ?>">
            <div class="d-flex gap-2 mb-2 flex-wrap">
              <select name="note_type" class="form-select form-select-sm w-auto" aria-label="Type" data-call-toggle>
                <option value="note">Note</option><option value="call">Call</option><option value="whatsapp">WhatsApp chat</option><option value="email">E-mail</option><option value="meeting">Meeting</option>
              </select>
              <select name="call_outcome" class="form-select form-select-sm w-auto d-none" aria-label="Call outcome" data-call-outcome>
                <option value="">What happened?</option>
                <?php foreach (FirstCallSla::OUTCOMES as $k => $label): ?><option value="<?= e($k) ?>"><?= e($label) ?></option><?php endforeach; ?>
              </select>
              <span class="small text-body-secondary align-self-center">Logged interactions count towards employee performance.</span>
            </div>
            <textarea name="note" class="form-control mb-2" rows="2" placeholder="What was discussed? Next steps?" maxlength="4000" data-note-text required></textarea>
            <button class="btn btn-sm btn-primary" type="submit"><i class="fa-solid fa-plus"></i> Add to timeline</button>
          </form>
          <?php endif; ?>
          <?php if (!$activities): ?><?= empty_state('No activity yet', '', 'fa-solid fa-wave-square') ?><?php else: ?>
          <ul class="timeline">
            <?php foreach ($activities as $a):
                $tone = $a['activity_type'] === 'status_change' ? ($a['new_status'] === 'Lost' ? 'danger' : ($a['new_status'] === 'Won' ? 'success' : '')) : ($a['activity_type'] === 'payment' ? 'success' : ($a['activity_type'] === 'duplicate' ? 'warning' : '')); ?>
            <li>
              <span class="tl-icon <?= $tone ?>"><i class="fa-solid <?= e(activity_icon($a['activity_type'])) ?>"></i></span>
              <div class="tl-body"><?= nl2br_e($a['description']) ?></div>
              <div class="tl-meta"><?= e($a['user_name'] ?? 'System') ?> · <?= e(fdatetime($a['created_at'])) ?> · <?= e(ucwords(str_replace('_', ' ', $a['activity_type']))) ?></div>
            </li>
            <?php endforeach; ?>
          </ul>
          <?php endif; ?>
        </div>

        <div class="tab-pane fade" id="tFollow" role="tabpanel">
          <?php if (!$followups): ?>
            <?= empty_state('No follow-ups scheduled', 'Every lead should have a next follow-up date.', 'fa-regular fa-calendar', Auth::can('followups.manage') ? '<button class="btn btn-sm btn-primary" data-modal="' . e(url('followups/form', ['lead_id' => $id])) . '"><i class="fa-regular fa-calendar-plus"></i> Schedule</button>' : '') ?>
          <?php else: ?>
          <?php partial('followup_rows', ['rows' => $followups]); ?>
          <?php endif; ?>
        </div>

        <div class="tab-pane fade" id="tQuotes" role="tabpanel">
          <?php if (!$quotes): ?>
            <?= empty_state('No quotations yet', 'Build a GST-ready quotation for this lead.', 'fa-solid fa-file-invoice', Auth::can('quotations.create') ? '<a class="btn btn-sm btn-primary" href="' . e(url('quotations/create', ['lead_id' => $id])) . '"><i class="fa-solid fa-plus"></i> Create quotation</a>' : '') ?>
          <?php else: ?>
          <div class="table-responsive"><table class="table table-hover">
            <thead><tr><th>Number</th><th>Date</th><th class="num">Amount</th><th>Status</th></tr></thead>
            <tbody><?php foreach ($quotes as $q): ?>
              <tr data-href="<?= e(url('quotations/view', ['id' => $q['id']])) ?>" class="cursor-pointer"><td><a href="<?= e(url('quotations/view', ['id' => $q['id']])) ?>" class="cell-title"><?= e($q['quote_number']) ?></a></td><td><?= e(fdate($q['quote_date'])) ?></td><td class="num"><?= e(inr($q['grand_total'])) ?></td><td><?= badge('quote_status', $q['status']) ?></td></tr>
            <?php endforeach; ?></tbody>
          </table></div>
          <?php endif; ?>
        </div>

        <div class="tab-pane fade" id="tWa" role="tabpanel">
          <?php partial('whatsapp_log', ['messages' => $messages, 'composeUrl' => url('whatsapp/compose', ['lead_id' => $id])]); ?>
        </div>

        <div class="tab-pane fade card-body" id="tFiles" role="tabpanel">
          <?php partial('attachments', ['entityType' => 'lead', 'entityId' => $id, 'attachments' => $attachments, 'canUpload' => Auth::can('leads.edit')]); ?>
        </div>

        <div class="tab-pane fade" id="tAssign" role="tabpanel">
          <?php if (!$assignments): ?><?= empty_state('Never assigned', 'Assignment changes are logged here.', 'fa-solid fa-user-tag') ?><?php else: ?>
          <div class="table-responsive"><table class="table">
            <thead><tr><th>When</th><th>From</th><th>To</th><th>By</th><th>Method</th><th>Note</th></tr></thead>
            <tbody><?php foreach ($assignments as $as): ?>
              <tr><td><?= e(fdatetime($as['created_at'])) ?></td><td><?= e($as['from_name'] ?? '—') ?></td><td><strong><?= e($as['to_name'] ?? 'Unassigned') ?></strong></td><td><?= e($as['by_name'] ?? 'System') ?></td><td><?= e(ucwords(str_replace('_', ' ', $as['method']))) ?></td><td><?= e($as['note'] ?? '') ?></td></tr>
            <?php endforeach; ?></tbody>
          </table></div>
          <?php endif; ?>
        </div>
      </div>
    </div>
  </div>

  <div class="col-xl-4">
    <div class="card mb-4">
      <div class="card-header"><h6>Pipeline stage</h6><?php if (Auth::canAny('leads.edit', 'pipeline.move')): ?><button class="btn btn-sm btn-light" data-modal="<?= e(url('leads/status-form', ['id' => $id])) ?>">Change</button><?php endif; ?></div>
      <div class="card-body">
        <div class="d-flex flex-wrap gap-1 mb-3">
          <?php $reached = true; foreach ($statuses as $s): if ($s['is_lost'] || $s['slug'] === 'future_followup') continue;
              $cur = (int)$s['id'] === (int)$lead['status_id']; ?>
            <span class="badge-soft <?= $cur ? 'tone-accent' : ($reached && !$isClosed ? 'tone-success' : 'tone-muted') ?>" title="<?= e($s['name']) ?>"><?= $cur ? '<i class="fa-solid fa-location-dot"></i> ' : '' ?><?= e($s['name']) ?></span>
          <?php if ($cur) { $reached = false; } endforeach; ?>
        </div>
        <?php if ($lead['status_slug'] === 'lost'): ?>
          <div class="alert alert-danger small mb-0"><strong>Lost:</strong> <?= e($lead['lost_reason'] ?? 'No reason') ?><?= $lead['lost_note'] ? '<br>' . e($lead['lost_note']) : '' ?></div>
        <?php endif; ?>
        <?php if ($lead['customer_id']): ?>
          <div class="alert alert-success small mb-0 mt-2"><i class="fa-solid fa-handshake"></i> Converted <?= e(fdate($lead['converted_at'])) ?> → <a href="<?= e(url('customers/view', ['id' => $lead['customer_id']])) ?>"><?= e($lead['customer_code']) ?></a></div>
        <?php endif; ?>
      </div>
    </div>

    <div class="card mb-4">
      <div class="card-header"><h6>Next follow-up</h6><?php if (Auth::can('followups.manage')): ?><button class="btn btn-sm btn-light" data-modal="<?= e(url('followups/form', ['lead_id' => $id])) ?>"><i class="fa-solid fa-plus"></i></button><?php endif; ?></div>
      <div class="card-body">
        <?php if ($pendingFu):
            usort($pendingFu, fn($a, $b) => strcmp($a['scheduled_at'], $b['scheduled_at']));
            $n = $pendingFu[0]; $over = strtotime($n['scheduled_at']) < time(); ?>
          <div class="d-flex gap-3 align-items-start">
            <span class="avatar avatar-0"><i class="<?= e(followup_icon($n['followup_type'])) ?>"></i></span>
            <div class="flex-grow-1">
              <strong class="text-ink d-block"><?= e(lists('followup_type')[$n['followup_type']]) ?></strong>
              <span class="when <?= $over ? 'overdue' : '' ?>"><?= $over ? 'Overdue · ' : '' ?><?= e(fdatetime($n['scheduled_at'])) ?></span>
              <?php if ($n['purpose']): ?><div class="small text-body-secondary mt-1"><?= e($n['purpose']) ?></div><?php endif; ?>
            </div>
          </div>
          <?php if (Auth::can('followups.manage')): ?>
          <div class="d-flex gap-2 mt-3">
            <button class="btn btn-sm btn-primary flex-fill" data-modal="<?= e(url('followups/complete', ['id' => $n['id']])) ?>"><i class="fa-solid fa-check"></i> Record outcome</button>
            <button class="btn btn-sm btn-light" data-modal="<?= e(url('followups/reschedule-form', ['id' => $n['id']])) ?>">Reschedule</button>
          </div>
          <?php endif; ?>
        <?php elseif (!$isClosed): ?>
          <div class="alert alert-warning small mb-0"><i class="fa-solid fa-triangle-exclamation"></i> No follow-up scheduled. Every open lead should have one.</div>
        <?php else: ?>
          <p class="text-body-secondary small mb-0">Lead is closed.</p>
        <?php endif; ?>
      </div>
    </div>

    <div class="card">
      <div class="card-header"><h6>Ownership</h6></div>
      <div class="card-body">
        <div class="d-flex align-items-center gap-3 mb-3">
          <?= $lead['assignee'] ? avatar($lead['assignee']) : '<span class="avatar avatar-0"><i class="fa-solid fa-user-slash"></i></span>' ?>
          <div><strong class="text-ink d-block"><?= e($lead['assignee'] ?? 'Unassigned') ?></strong><small class="text-body-secondary"><?= $lead['assigned_at'] ? 'since ' . e(fdate($lead['assigned_at'])) : 'Not assigned yet' ?></small></div>
        </div>
        <?php if (Auth::can('leads.assign')): ?>
        <form method="post" action="<?= e(url('leads/assign')) ?>" data-ajax>
          <?= csrf_field() ?><input type="hidden" name="id" value="<?= $id ?>">
          <select name="assigned_to" class="form-select form-select-sm mb-2" data-search aria-label="Assign to"><?= options($users, $lead['assigned_to'], 'Unassigned') ?></select>
          <input name="note" class="form-control form-control-sm mb-2" placeholder="Reason (optional)" maxlength="255">
          <button class="btn btn-sm btn-light w-100" type="submit"><i class="fa-solid fa-user-tag"></i> <?= $lead['assigned_to'] ? 'Reassign' : 'Assign' ?></button>
        </form>
        <?php endif; ?>
        <hr class="hr-soft">
        <dl class="dl-grid">
          <div><dt>Last contacted</dt><dd><?= e($lead['last_contacted_at'] ? time_ago($lead['last_contacted_at']) : 'Never') ?></dd></div>
          <div><dt>Last updated</dt><dd><?= e(time_ago($lead['updated_at'] ?: $lead['created_at'])) ?></dd></div>
        </dl>
      </div>
    </div>
  </div>
</div>
