<form method="post" action="<?= e(url('followups/save')) ?>" data-ajax>
  <?= csrf_field() ?>
  <div class="modal-header">
    <div><h5 class="modal-title">Schedule follow-up</h5><?php if ($target): ?><small class="text-body-secondary"><?= e($target['label']) ?></small><?php endif; ?></div>
    <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
  </div>
  <div class="modal-body">
    <?php if ($leadId): ?><input type="hidden" name="lead_id" value="<?= (int)$leadId ?>">
    <?php elseif ($customerId): ?><input type="hidden" name="customer_id" value="<?= (int)$customerId ?>">
    <?php else: ?>
      <div class="mb-3"><label class="form-label">Lead <span class="req">*</span></label><select name="lead_id" data-remote="<?= e(url('leads/lookup')) ?>" placeholder="Search lead by name or mobile"></select></div>
    <?php endif; ?>
    <label class="form-label">Type</label>
    <div class="d-flex flex-wrap gap-2 mb-3">
      <?php foreach (lists('followup_type') as $k => $label): ?>
        <input type="radio" class="btn-check" name="followup_type" id="fut_<?= e($k) ?>" value="<?= e($k) ?>"<?= $k === 'call' ? ' checked' : '' ?>>
        <label class="btn btn-sm btn-light" for="fut_<?= e($k) ?>"><i class="<?= e(followup_icon($k)) ?>"></i> <?= e($label) ?></label>
      <?php endforeach; ?>
    </div>
    <div class="row g-3">
      <div class="col-md-7"><label class="form-label">Date &amp; time <span class="req">*</span></label><input type="datetime-local" name="scheduled_at" class="form-control" required value="<?= e(date('Y-m-d\TH:i', strtotime('tomorrow 11:00'))) ?>"></div>
      <div class="col-md-5"><label class="form-label">Reminder</label><select name="remind_before_min" class="form-select"><?= options(['0' => 'At the time', '15' => '15 min before', '30' => '30 min before', '60' => '1 hour before', '1440' => '1 day before'], '15') ?></select></div>
      <div class="col-12">
        <div class="d-flex gap-2 flex-wrap small">
          <span class="text-body-secondary">Quick:</span>
          <a href="#" data-quick="+2 hours">In 2 hours</a><a href="#" data-quick="tomorrow 11:00">Tomorrow 11 AM</a><a href="#" data-quick="+3 days 11:00">In 3 days</a><a href="#" data-quick="next monday 11:00">Next Monday</a>
        </div>
      </div>
      <div class="col-12"><label class="form-label">Purpose</label><input name="purpose" class="form-control" maxlength="255" placeholder="e.g. Share revised quotation, confirm site visit"></div>
      <div class="col-12"><label class="form-label">Assign to</label><select name="assigned_to" class="form-select"><?= options($users, $target['assigned_to'] ?? Auth::id()) ?></select></div>
    </div>
  </div>
  <div class="modal-footer">
    <button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button>
    <button type="submit" class="btn btn-primary"><i class="fa-regular fa-calendar-check"></i> Schedule</button>
  </div>
</form>
<script data-inline>
(function () {
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  var fmt = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  document.querySelectorAll('#ajaxModal [data-quick]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      e.preventDefault();
      var d = new Date(), q = a.dataset.quick;
      if (q === '+2 hours') d.setHours(d.getHours() + 2);
      else if (q === 'tomorrow 11:00') { d.setDate(d.getDate() + 1); d.setHours(11, 0); }
      else if (q === '+3 days 11:00') { d.setDate(d.getDate() + 3); d.setHours(11, 0); }
      else if (q === 'next monday 11:00') { d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); d.setHours(11, 0); }
      document.querySelector('#ajaxModal [name="scheduled_at"]').value = fmt(d);
    });
  });
})();
</script>
