<?php
$statuses = $f['lead_id'] ? DB::all('SELECT id, name, is_won, is_lost FROM lead_statuses WHERE is_active = 1 AND is_won = 0 ORDER BY sort_order') : [];
$lostReasons = DB::pairs('SELECT id, name FROM lost_reasons WHERE is_active = 1 ORDER BY sort_order');
$over = strtotime($f['scheduled_at']) < time();
?>
<form method="post" action="<?= e(url('followups/complete-save')) ?>" data-ajax>
  <?= csrf_field() ?><input type="hidden" name="id" value="<?= (int)$f['id'] ?>">
  <div class="modal-header">
    <div><h5 class="modal-title">Record follow-up outcome</h5><small class="text-body-secondary"><?= e($f['lead_name'] ?: $f['customer_name']) ?> · <?= e(lists('followup_type')[$f['followup_type']]) ?> · <?= e(fdatetime($f['scheduled_at'])) ?></small></div>
    <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
  </div>
  <div class="modal-body">
    <?php if ($over): ?><div class="alert alert-warning small"><i class="fa-solid fa-clock"></i> This follow-up was due <?= e(human_span(time() - strtotime($f['scheduled_at']))) ?> ago. The delay is recorded in the history.</div><?php endif; ?>
    <div class="mb-3"><label class="form-label">Outcome <span class="req">*</span></label><select name="outcome" class="form-select" required><?= options(lists('followup_outcome'), null, 'Select outcome') ?></select></div>
    <div class="mb-3"><label class="form-label">Notes</label><textarea name="notes" class="form-control" rows="3" maxlength="2000" placeholder="What was discussed? Objections? Next steps?"></textarea></div>
    <?php if ($statuses): ?>
    <div class="row g-3 mb-3">
      <div class="col-md-6"><label class="form-label">Update lead status</label><select name="lead_status_id" class="form-select" id="fcStatus"><option value="">Keep current status</option><?php foreach ($statuses as $s): ?><option value="<?= (int)$s['id'] ?>" data-lost="<?= (int)$s['is_lost'] ?>"><?= e($s['name']) ?></option><?php endforeach; ?></select></div>
      <div class="col-md-6" id="fcLost" hidden><label class="form-label">Lost reason</label><select name="lost_reason_id" class="form-select"><?= options($lostReasons, null, 'Select reason') ?></select></div>
    </div>
    <?php endif; ?>
    <div class="form-check form-switch mb-2">
      <input class="form-check-input" type="checkbox" name="schedule_next" value="1" id="fcNext" checked>
      <label class="form-check-label" for="fcNext">Schedule the next follow-up</label>
    </div>
    <div class="row g-3" id="fcNextBox">
      <div class="col-md-6"><label class="form-label">When</label><input type="datetime-local" name="next_at" class="form-control" value="<?= e(date('Y-m-d\TH:i', strtotime('+3 days 11:00'))) ?>"></div>
      <div class="col-md-6"><label class="form-label">Type</label><select name="next_type" class="form-select"><?= options(lists('followup_type'), $f['followup_type']) ?></select></div>
      <div class="col-12"><input name="next_purpose" class="form-control" maxlength="255" placeholder="Purpose of the next follow-up"></div>
    </div>
  </div>
  <div class="modal-footer">
    <button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button>
    <button type="submit" class="btn btn-primary"><i class="fa-solid fa-check"></i> Mark completed</button>
  </div>
</form>
<script data-inline>
(function () {
  var nx = document.getElementById('fcNext'), box = document.getElementById('fcNextBox');
  nx.addEventListener('change', function () { box.hidden = !nx.checked; });
  var st = document.getElementById('fcStatus');
  if (st) st.addEventListener('change', function () { document.getElementById('fcLost').hidden = (st.options[st.selectedIndex].dataset.lost !== '1'); });
})();
</script>
