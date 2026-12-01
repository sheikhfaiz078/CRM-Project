<form method="post" action="<?= e(url('qr/save')) ?>" data-ajax>
  <?= csrf_field() ?>
  <?php if (!empty($qr['id'])): ?><input type="hidden" name="id" value="<?= (int)$qr['id'] ?>"><?php endif; ?>
  <div class="modal-header">
    <div><h5 class="modal-title"><?= empty($qr['id']) ? 'New QR code' : 'Edit QR code' ?></h5><small class="text-body-secondary">Printed codes keep working when you change these details.</small></div>
    <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
  </div>
  <div class="modal-body">
    <div class="row g-3">
      <div class="col-md-6"><label class="form-label" for="qrName">Name <span class="req">*</span></label><input id="qrName" name="name" class="form-control" required maxlength="150" value="<?= e($qr['name'] ?? '') ?>" placeholder="e.g. Fitness Expo stall"></div>
      <div class="col-md-6"><label class="form-label" for="qrLoc">Where it is shown</label><input id="qrLoc" name="location" class="form-control" maxlength="150" value="<?= e($qr['location'] ?? '') ?>" placeholder="e.g. Pune, Hall 2"></div>
      <div class="col-md-6"><label class="form-label" for="qrCamp">Marketing campaign</label><select id="qrCamp" name="campaign_id" class="form-select"><?= options($campaigns, $qr['campaign_id'] ?? null, 'None') ?></select></div>
      <div class="col-md-6"><label class="form-label" for="qrSource">Lead source</label><select id="qrSource" name="source_id" class="form-select"><?= options($sources, $qr['source_id'] ?? null, 'QR Code') ?></select></div>
      <div class="col-12"><label class="form-label" for="qrAssign">Assign new leads to</label><select id="qrAssign" name="assign_to" class="form-select"><?= options($users, $qr['assign_to'] ?? null, setting('assignment_mode', 'manual') === 'round_robin' ? 'Round-robin (automatic)' : 'Leave unassigned') ?></select></div>
      <div class="col-12"><label class="form-label" for="qrHead">Form headline</label><input id="qrHead" name="headline" class="form-control" maxlength="150" value="<?= e($qr['headline'] ?? '') ?>"></div>
      <div class="col-12"><label class="form-label" for="qrIntro">Form text</label><textarea id="qrIntro" name="intro" class="form-control" rows="2" maxlength="500"><?= e($qr['intro'] ?? '') ?></textarea></div>
      <div class="col-12"><label class="form-label" for="qrThanks">Thank-you message</label><textarea id="qrThanks" name="thank_you" class="form-control" rows="2" maxlength="500"><?= e($qr['thank_you'] ?? '') ?></textarea></div>
      <div class="col-12"><div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="qrActive" name="is_active" value="1"<?= !empty($qr['is_active']) ? ' checked' : '' ?>><label class="form-check-label" for="qrActive">Accepting enquiries</label></div></div>
    </div>
  </div>
  <div class="modal-footer">
    <button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button>
    <button type="submit" class="btn btn-primary"><?= empty($qr['id']) ? 'Create QR code' : 'Save' ?></button>
  </div>
</form>
