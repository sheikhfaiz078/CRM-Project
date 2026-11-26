<!-- Confirmation dialog (used instead of window.confirm) -->
<div class="modal fade" id="confirmModal" tabindex="-1" aria-hidden="true">
  <div class="modal-dialog modal-dialog-centered modal-sm-md">
    <div class="modal-content">
      <div class="modal-body p-4">
        <div class="confirm-icon" id="confirmIcon"><i class="fa-solid fa-circle-question"></i></div>
        <h5 class="modal-title mb-2" id="confirmTitle">Are you sure?</h5>
        <p class="text-body-secondary mb-3" id="confirmMessage"></p>
        <div id="confirmExtra"></div>
        <div class="d-flex gap-2 justify-content-end mt-3">
          <button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button>
          <button type="button" class="btn btn-primary" id="confirmOk">Confirm</button>
        </div>
      </div>
    </div>
  </div>
</div>

<!-- Remote modal: content loaded from the server (forms, previews) -->
<div class="modal fade" id="ajaxModal" tabindex="-1" aria-hidden="true">
  <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
    <div class="modal-content" id="ajaxModalContent"></div>
  </div>
</div>

<?php if (Auth::can('leads.create')):
    $qlSources = DB::pairs('SELECT id, name FROM lead_sources WHERE is_active = 1 ORDER BY sort_order, name'); ?>
<div class="modal fade" id="quickLeadModal" tabindex="-1" aria-labelledby="quickLeadTitle" aria-hidden="true">
  <div class="modal-dialog modal-dialog-centered modal-lg">
    <form class="modal-content" method="post" action="<?= e(url('leads/save')) ?>" data-ajax data-reset>
      <?= csrf_field() ?>
      <input type="hidden" name="quick" value="1">
      <div class="modal-header">
        <div><h5 class="modal-title" id="quickLeadTitle">Quick lead</h5><small class="text-body-secondary">Capture the essentials now, add details later.</small></div>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
      </div>
      <div class="modal-body">
        <div class="row g-3">
          <div class="col-md-6"><label class="form-label">Full name <span class="req">*</span></label><input name="full_name" class="form-control" required maxlength="150"></div>
          <div class="col-md-6"><label class="form-label">Mobile <span class="req">*</span></label><input name="mobile" class="form-control" required inputmode="tel" maxlength="20" data-dup-check></div>
          <div class="col-md-6"><label class="form-label">Email</label><input name="email" type="email" class="form-control" maxlength="150" data-dup-check></div>
          <div class="col-md-6"><label class="form-label">Company / gym name</label><input name="company_name" class="form-control" maxlength="150"></div>
          <div class="col-md-4"><label class="form-label">City</label><input name="city" class="form-control" maxlength="80"></div>
          <div class="col-md-4"><label class="form-label">Lead source</label><select name="source_id" class="form-select"><?= options($qlSources, null, 'Select source') ?></select></div>
          <div class="col-md-4"><label class="form-label">Customer category</label><select name="customer_category" class="form-select"><?= options(lists('customer_category'), null, 'Select') ?></select></div>
          <div class="col-md-6"><label class="form-label">Estimated budget (₹)</label><input name="estimated_budget" class="form-control" inputmode="decimal"></div>
          <div class="col-md-6"><label class="form-label">Next follow-up</label><input name="followup_at" type="datetime-local" class="form-control"></div>
          <?php if (Auth::can('leads.assign')): ?>
          <div class="col-md-6"><label class="form-label">Assign to</label><select name="assigned_to" class="form-select"><?= options(sales_users(), null, setting('assignment_mode', 'manual') === 'round_robin' ? 'Round-robin (automatic)' : 'Unassigned') ?></select></div>
          <?php endif; ?>
          <div class="col-12"><label class="form-label">Requirement</label><textarea name="requirement" class="form-control" rows="2" maxlength="2000" placeholder="e.g. 2,500 sq ft commercial gym – 6 cardio, 10 strength stations"></textarea></div>
        </div>
        <div class="dup-warning mt-3" hidden></div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button>
        <button type="submit" class="btn btn-primary"><i class="fa-solid fa-check"></i> Save lead</button>
      </div>
    </form>
  </div>
</div>
<?php endif; ?>
