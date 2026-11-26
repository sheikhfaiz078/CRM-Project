<?php
$isNew = empty($lead['id']);
$v = fn(string $k) => $lead[$k] ?? '';
?>
<div class="page-head">
  <div>
    <div class="crumbs"><a href="<?= e(url('leads')) ?>">Leads</a><i class="fa-solid fa-chevron-right"></i><?= $isNew ? 'New' : e($lead['lead_code']) ?></div>
    <h1 class="page-title"><?= $isNew ? 'Add a lead' : 'Edit ' . e($lead['full_name']) ?></h1>
    <p class="page-sub"><?= $isNew ? 'Only name and mobile are required. Duplicates are checked as you type.' : 'Changes are recorded in the lead’s activity history.' ?></p>
  </div>
</div>

<form method="post" action="<?= e(url('leads/save')) ?>" data-ajax novalidate>
  <?= csrf_field() ?>
  <?php if (!$isNew): ?><input type="hidden" name="id" value="<?= (int)$lead['id'] ?>"><?php endif; ?>
  <div class="row g-4">
    <div class="col-xl-8">
      <div class="card">
        <div class="form-section">
          <div class="form-section-title"><i class="fa-regular fa-id-card"></i> Contact details</div>
          <div class="row g-3">
            <div class="col-md-6"><label class="form-label">Full name <span class="req">*</span></label><input name="full_name" class="form-control" value="<?= e($v('full_name')) ?>" required maxlength="150" autofocus></div>
            <div class="col-md-6"><label class="form-label">Company name</label><input name="company_name" class="form-control" value="<?= e($v('company_name')) ?>" maxlength="150"></div>
            <div class="col-md-4"><label class="form-label">Mobile <span class="req">*</span></label><input name="mobile" class="form-control" value="<?= e($v('mobile')) ?>" required inputmode="tel" maxlength="20" data-dup-check></div>
            <div class="col-md-4"><label class="form-label">Alternate mobile</label><input name="alt_mobile" class="form-control" value="<?= e($v('alt_mobile')) ?>" inputmode="tel" maxlength="20"></div>
            <div class="col-md-4"><label class="form-label">Email</label><input name="email" type="email" class="form-control" value="<?= e($v('email')) ?>" maxlength="150" data-dup-check></div>
            <div class="col-12"><div class="dup-warning" hidden></div></div>
            <div class="col-12"><label class="form-label">Full address</label><textarea name="address" class="form-control" rows="2" maxlength="1000"><?= e($v('address')) ?></textarea></div>
            <div class="col-md-3"><label class="form-label">City</label><input name="city" class="form-control" value="<?= e($v('city')) ?>" maxlength="80"></div>
            <div class="col-md-3"><label class="form-label">State</label><select name="state" class="form-select" data-search><?= options(array_combine(array_values(indian_states()), array_values(indian_states())), $v('state'), 'Select state') ?></select></div>
            <div class="col-md-3"><label class="form-label">Country</label><input name="country" class="form-control" value="<?= e($v('country') ?: 'India') ?>" maxlength="60"></div>
            <div class="col-md-3"><label class="form-label">PIN code</label><input name="pincode" class="form-control" value="<?= e($v('pincode')) ?>" inputmode="numeric" maxlength="10"></div>
          </div>
        </div>
        <div class="form-section">
          <div class="form-section-title"><i class="fa-solid fa-dumbbell"></i> Business &amp; requirement</div>
          <div class="row g-3">
            <div class="col-md-4"><label class="form-label">Customer type</label><select name="customer_type" class="form-select"><?= options(lists('customer_type'), $v('customer_type') ?: 'B2B') ?></select></div>
            <div class="col-md-4"><label class="form-label">Customer category</label><select name="customer_category" class="form-select"><?= options(lists('customer_category'), $v('customer_category'), 'Select') ?></select></div>
            <div class="col-md-4"><label class="form-label">Business category</label><input name="business_category" class="form-control" value="<?= e($v('business_category')) ?>" maxlength="80" placeholder="e.g. Fitness, Hospitality, Real estate"></div>
            <div class="col-md-4"><label class="form-label">Gym type</label><select name="gym_type" class="form-select"><?= options(lists('gym_type'), $v('gym_type'), 'Select') ?></select></div>
            <div class="col-md-4"><label class="form-label">Business / gym name</label><input name="business_name" class="form-control" value="<?= e($v('business_name')) ?>" maxlength="150"></div>
            <div class="col-md-4"><label class="form-label">New or existing gym</label><select name="project_type" class="form-select"><?= options(lists('project_type'), $v('project_type'), 'Select') ?></select></div>
            <div class="col-md-4"><label class="form-label">Estimated business size</label><select name="business_size" class="form-select"><?= options(lists('business_size'), $v('business_size'), 'Select') ?></select></div>
            <div class="col-md-4"><label class="form-label">Number of gym members</label><input name="gym_members" class="form-control" value="<?= e($v('gym_members')) ?>" inputmode="numeric"></div>
            <div class="col-md-4"><label class="form-label">Purchase timeline</label><select name="purchase_timeline" class="form-select"><?= options(lists('purchase_timeline'), $v('purchase_timeline'), 'Select') ?></select></div>
            <div class="col-md-4"><label class="form-label">Estimated budget (₹)</label><input name="estimated_budget" class="form-control" value="<?= e($v('estimated_budget')) ?>" inputmode="decimal"></div>
            <div class="col-md-8"><label class="form-label">Current gym setup</label><input name="current_setup" class="form-control" value="<?= e($v('current_setup')) ?>" maxlength="1000" placeholder="Existing equipment, brands, condition"></div>
            <div class="col-12"><label class="form-label">Project requirement</label><textarea name="requirement" class="form-control" rows="3" maxlength="4000" placeholder="Area, zones, equipment list, flooring, installation needs…"><?= e($v('requirement')) ?></textarea></div>
          </div>
        </div>
        <div class="form-section">
          <div class="form-section-title"><i class="fa-solid fa-bullhorn"></i> Lead acquisition</div>
          <div class="row g-3">
            <div class="col-md-4"><label class="form-label">Lead source</label><select name="source_id" class="form-select"><?= options($sources, $v('source_id'), 'Select source') ?></select></div>
            <div class="col-md-4"><label class="form-label">Marketing channel</label><select name="marketing_channel" class="form-select"><?= options(lists('marketing_channel'), $v('marketing_channel'), 'Select') ?></select></div>
            <div class="col-md-4"><label class="form-label">Platform</label><select name="platform" class="form-select"><?= options(lists('platform'), $v('platform'), 'Select') ?></select></div>
            <div class="col-md-6"><label class="form-label">Campaign</label><select name="campaign_id" class="form-select" data-search><?= options($campaigns, $v('campaign_id'), 'Not linked') ?></select></div>
            <div class="col-md-6"><label class="form-label">Campaign name (as received)</label><input name="campaign_name" class="form-control" value="<?= e($v('campaign_name')) ?>" maxlength="150"></div>
            <div class="col-md-6"><label class="form-label">Ad set name</label><input name="adset_name" class="form-control" value="<?= e($v('adset_name')) ?>" maxlength="150"></div>
            <div class="col-md-6"><label class="form-label">Ad name</label><input name="ad_name" class="form-control" value="<?= e($v('ad_name')) ?>" maxlength="150"></div>
            <div class="col-12"><label class="form-label">Landing page</label><input name="landing_page" class="form-control" value="<?= e($v('landing_page')) ?>" maxlength="255" placeholder="https://"></div>
            <div class="col-md-4"><label class="form-label">UTM source</label><input name="utm_source" class="form-control" value="<?= e($v('utm_source')) ?>" maxlength="150"></div>
            <div class="col-md-4"><label class="form-label">UTM medium</label><input name="utm_medium" class="form-control" value="<?= e($v('utm_medium')) ?>" maxlength="150"></div>
            <div class="col-md-4"><label class="form-label">UTM campaign</label><input name="utm_campaign" class="form-control" value="<?= e($v('utm_campaign')) ?>" maxlength="150"></div>
          </div>
        </div>
      </div>
    </div>
    <div class="col-xl-4">
      <div class="card sticky-side">
        <div class="card-body">
          <div class="form-section-title"><i class="fa-solid fa-sliders"></i> Handling</div>
          <div class="mb-3"><label class="form-label">Priority</label><select name="priority" class="form-select"><?= options(lists('priority'), $v('priority') ?: 'medium') ?></select></div>
          <?php if (Auth::can('leads.assign')): ?>
          <div class="mb-3"><label class="form-label">Assigned to</label><select name="assigned_to" class="form-select" data-search><?= options($users, $v('assigned_to'), $isNew && setting('assignment_mode', 'manual') === 'round_robin' ? 'Round-robin (automatic)' : 'Unassigned') ?></select></div>
          <?php elseif ($isNew): ?>
          <p class="small text-body-secondary">This lead will be assigned to you<?= setting('assignment_mode', 'manual') === 'round_robin' ? ' or distributed by round-robin' : '' ?>.</p>
          <?php endif; ?>
          <?php if ($isNew): ?>
          <div class="mb-3"><label class="form-label">First follow-up</label><input type="datetime-local" name="followup_at" class="form-control" value="<?= e(date('Y-m-d\TH:i', strtotime('+1 hour'))) ?>"><div class="form-text">Every lead should have a next follow-up date.</div></div>
          <div class="mb-3"><label class="form-label">Initial note</label><textarea name="initial_note" class="form-control" rows="3" maxlength="2000"></textarea></div>
          <?php endif; ?>
          <div class="d-grid gap-2">
            <button type="submit" class="btn btn-primary"><i class="fa-solid fa-check"></i> <?= $isNew ? 'Create lead' : 'Save changes' ?></button>
            <a href="<?= e($isNew ? url('leads') : url('leads/view', ['id' => $lead['id']])) ?>" class="btn btn-light">Cancel</a>
          </div>
        </div>
      </div>
    </div>
  </div>
</form>
