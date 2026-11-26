<form method="post" action="<?= e(url('services/installation-save')) ?>" data-ajax>
  <?= csrf_field() ?><input type="hidden" name="order_id" value="<?= (int)$o['id'] ?>"><?php if (!empty($i['id'])): ?><input type="hidden" name="id" value="<?= (int)$i['id'] ?>"><?php endif; ?>
  <div class="modal-header"><div><h5 class="modal-title">Installation</h5><small class="text-body-secondary"><?= e($o['order_number']) ?> · <?= e($o['bill_name']) ?></small></div><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>
  <div class="modal-body">
    <div class="row g-3">
      <div class="col-md-4"><label class="form-label">Status</label><select name="status" class="form-select"><?= options(lists('install_status'), $i['status']) ?></select></div>
      <div class="col-md-4"><label class="form-label">Installation date</label><input type="date" name="scheduled_date" class="form-control" value="<?= e($i['scheduled_date'] ?? '') ?>"></div>
      <div class="col-md-4"><label class="form-label">Installation team</label><select name="team_id" class="form-select"><?= options($teams, $i['team_id'] ?? '', 'Select team') ?></select></div>
      <div class="col-md-6"><label class="form-label">Lead technician</label><input name="technician_name" class="form-control" value="<?= e($i['technician_name'] ?? '') ?>"></div>
      <div class="col-md-6"><label class="form-label">Technician phone</label><input name="technician_phone" class="form-control" value="<?= e($i['technician_phone'] ?? '') ?>"></div>
      <div class="col-12"><label class="form-label">Site address</label><textarea name="site_address" class="form-control" rows="2"><?= e($i['site_address'] ?? '') ?></textarea></div>
      <div class="col-12"><label class="form-label">Technician notes</label><textarea name="technician_notes" class="form-control" rows="3" placeholder="Work done, serial numbers, pending items, site readiness…"><?= e($i['technician_notes'] ?? '') ?></textarea></div>
      <div class="col-12"><div class="alert alert-soft small mb-0"><strong>Customer acknowledgement</strong> – required to complete the installation. The warranty starts on the date below.</div></div>
      <div class="col-md-4 d-flex align-items-end"><div class="form-check"><input class="form-check-input" type="checkbox" name="customer_acknowledged" value="1" id="inAck"<?= checked($i['customer_acknowledged'] ?? 0) ?>><label class="form-check-label" for="inAck">Customer accepted the installation</label></div></div>
      <div class="col-md-4"><label class="form-label">Accepted by (name)</label><input name="acknowledged_by" class="form-control" value="<?= e($i['acknowledged_by'] ?? '') ?>"></div>
      <div class="col-md-4"><label class="form-label">Warranty start date</label><input type="date" name="warranty_start_date" class="form-control" value="<?= e($i['warranty_start_date'] ?? '') ?>"></div>
    </div>
  </div>
  <div class="modal-footer"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button type="submit" class="btn btn-primary">Save installation</button></div>
</form>
