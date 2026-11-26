<form method="post" action="<?= e(url('campaigns/save')) ?>" data-ajax>
  <?= csrf_field() ?><?php if (!empty($c['id'])): ?><input type="hidden" name="id" value="<?= (int)$c['id'] ?>"><?php endif; ?>
  <div class="modal-header"><h5 class="modal-title"><?= empty($c['id']) ? 'New campaign' : 'Edit campaign' ?></h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>
  <div class="modal-body">
    <div class="row g-3">
      <div class="col-md-8"><label class="form-label">Campaign name <span class="req">*</span></label><input name="name" class="form-control" value="<?= e($c['name'] ?? '') ?>" required maxlength="150"></div>
      <div class="col-md-4"><label class="form-label">Platform <span class="req">*</span></label><select name="platform" class="form-select" required><?= options(lists('campaign_platform'), $c['platform'] ?? '', 'Select') ?></select></div>
      <div class="col-md-6"><label class="form-label">Objective</label><input name="objective" class="form-control" value="<?= e($c['objective'] ?? '') ?>" maxlength="80" placeholder="e.g. Lead generation – gym owners"></div>
      <div class="col-md-3"><label class="form-label">Start</label><input type="date" name="start_date" class="form-control" value="<?= e($c['start_date'] ?? '') ?>"></div>
      <div class="col-md-3"><label class="form-label">End</label><input type="date" name="end_date" class="form-control" value="<?= e($c['end_date'] ?? '') ?>"></div>
      <div class="col-md-4"><label class="form-label">Budget (₹)</label><input name="budget" class="form-control" value="<?= e($c['budget'] ?? '') ?>" inputmode="decimal"></div>
      <div class="col-md-4"><label class="form-label">Status</label><select name="status" class="form-select"><?= options(lists('campaign_status'), $c['status'] ?? 'active') ?></select></div>
      <div class="col-md-4"><label class="form-label">UTM campaign value</label><input name="utm_campaign" class="form-control" value="<?= e($c['utm_campaign'] ?? '') ?>" maxlength="150"><div class="form-text">Leads arriving with this utm_campaign are linked automatically.</div></div>
      <div class="col-md-6"><label class="form-label">Ad platform campaign ID</label><input name="external_id" class="form-control" value="<?= e($c['external_id'] ?? '') ?>" maxlength="100"><div class="form-text">For future API sync. Not used until an integration is connected.</div></div>
      <div class="col-md-6"><label class="form-label">Notes</label><textarea name="notes" class="form-control" rows="2"><?= e($c['notes'] ?? '') ?></textarea></div>
    </div>
  </div>
  <div class="modal-footer"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button type="submit" class="btn btn-primary">Save campaign</button></div>
</form>
