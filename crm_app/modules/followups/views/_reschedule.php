<form method="post" action="<?= e(url('followups/reschedule')) ?>" data-ajax>
  <?= csrf_field() ?><input type="hidden" name="id" value="<?= (int)$f['id'] ?>">
  <div class="modal-header">
    <div><h5 class="modal-title">Reschedule follow-up</h5><small class="text-body-secondary"><?= e($f['lead_name'] ?: $f['customer_name']) ?> · currently <?= e(fdatetime($f['scheduled_at'])) ?></small></div>
    <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
  </div>
  <div class="modal-body">
    <div class="mb-3"><label class="form-label">New date &amp; time <span class="req">*</span></label><input type="datetime-local" name="scheduled_at" class="form-control" required value="<?= e(date('Y-m-d\TH:i', max(time() + 3600, strtotime($f['scheduled_at']) + 86400))) ?>"></div>
    <div><label class="form-label">Reason</label><input name="reason" class="form-control" maxlength="255" placeholder="e.g. Customer asked to call next week"></div>
    <p class="small text-body-secondary mt-3 mb-0">The original follow-up is kept as “Rescheduled” in the history.</p>
  </div>
  <div class="modal-footer">
    <button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button>
    <button type="submit" class="btn btn-primary">Reschedule</button>
  </div>
</form>
