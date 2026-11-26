<form method="post" action="<?= e(url('leads/status')) ?>" data-ajax id="statusForm">
  <?= csrf_field() ?>
  <input type="hidden" name="id" value="<?= (int)$lead['id'] ?>">
  <div class="modal-header">
    <div><h5 class="modal-title">Update status</h5><small class="text-body-secondary"><?= e($lead['lead_code']) ?> · <?= e($lead['full_name']) ?></small></div>
    <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
  </div>
  <div class="modal-body">
    <label class="form-label">New status</label>
    <select name="status_id" class="form-select mb-3" id="sfStatus" required>
      <?php foreach ($statuses as $s): ?>
        <option value="<?= (int)$s['id'] ?>" data-won="<?= (int)$s['is_won'] ?>" data-lost="<?= (int)$s['is_lost'] ?>"<?= selected($s['id'], $preset ?: $lead['status_id']) ?>><?= e($s['name']) ?></option>
      <?php endforeach; ?>
    </select>
    <div id="sfLost" hidden>
      <label class="form-label">Lost reason <span class="req">*</span></label>
      <select name="lost_reason_id" class="form-select mb-2"><?= options($lostReasons, $lead['lost_reason_id'] ?? null, 'Select reason') ?></select>
      <textarea name="lost_note" class="form-control mb-3" rows="2" placeholder="What happened? (optional)" maxlength="2000"></textarea>
    </div>
    <div id="sfWon" class="alert alert-soft small" hidden>
      <?php if ($lead['customer_id']): ?>
        <i class="fa-solid fa-circle-check text-success"></i> Already converted to a customer.
      <?php else: ?>
        <div class="form-check">
          <input class="form-check-input" type="checkbox" name="convert" value="1" id="sfConvert" checked>
          <label class="form-check-label" for="sfConvert">Convert to a customer now (required for Won). The lead history is preserved.</label>
        </div>
      <?php endif; ?>
    </div>
    <label class="form-label">Note (optional)</label>
    <input name="note" class="form-control" maxlength="500" placeholder="Context for this change">
  </div>
  <div class="modal-footer">
    <button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button>
    <button type="submit" class="btn btn-primary">Update status</button>
  </div>
</form>
<script data-inline>
(function () {
  var sel = document.getElementById('sfStatus');
  var sync = function () {
    var o = sel.options[sel.selectedIndex];
    document.getElementById('sfLost').hidden = o.dataset.lost !== '1';
    document.getElementById('sfWon').hidden = o.dataset.won !== '1';
  };
  sel.addEventListener('change', sync); sync();
})();
</script>
