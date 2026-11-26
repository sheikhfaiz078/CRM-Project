<form method="post" action="<?= e(url('services/delivery-save')) ?>" data-ajax>
  <?= csrf_field() ?><input type="hidden" name="order_id" value="<?= (int)$o['id'] ?>"><?php if (!empty($d['id'])): ?><input type="hidden" name="id" value="<?= (int)$d['id'] ?>"><?php endif; ?>
  <div class="modal-header"><div><h5 class="modal-title"><?= empty($d['id']) ? 'Schedule delivery' : 'Update delivery' ?></h5><small class="text-body-secondary"><?= e($o['order_number']) ?> · <?= e($o['bill_name']) ?></small></div><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>
  <div class="modal-body">
    <div class="row g-3">
      <div class="col-md-4"><label class="form-label">Status</label><select name="status" class="form-select"><?= options(lists('delivery_status'), $d['status']) ?></select></div>
      <div class="col-md-4"><label class="form-label">Scheduled date</label><input type="date" name="scheduled_date" class="form-control" value="<?= e($d['scheduled_date'] ?? '') ?>"></div>
      <div class="col-md-4"><label class="form-label">Delivery team</label><select name="team_id" class="form-select"><?= options($teams, $d['team_id'] ?? '', 'None / transporter') ?></select></div>
      <div class="col-md-4"><label class="form-label">Delivery person</label><input name="delivery_person" class="form-control" value="<?= e($d['delivery_person'] ?? '') ?>"></div>
      <div class="col-md-4"><label class="form-label">Site contact phone</label><input name="contact_phone" class="form-control" value="<?= e($d['contact_phone'] ?? '') ?>"></div>
      <div class="col-md-4"><label class="form-label">Vehicle no.</label><input name="vehicle_no" class="form-control" value="<?= e($d['vehicle_no'] ?? '') ?>"></div>
      <div class="col-md-6"><label class="form-label">Transporter</label><input name="transporter" class="form-control" value="<?= e($d['transporter'] ?? '') ?>"></div>
      <div class="col-md-6"><label class="form-label">LR / tracking no.</label><input name="tracking_no" class="form-control" value="<?= e($d['tracking_no'] ?? '') ?>"></div>
      <div class="col-12"><label class="form-label">Site address</label><textarea name="site_address" class="form-control" rows="2"><?= e($d['site_address'] ?? '') ?></textarea></div>
      <div class="col-md-6"><label class="form-label">Received by (name at site)</label><input name="received_by" class="form-control" value="<?= e($d['received_by'] ?? '') ?>" placeholder="Required when delivered"></div>
      <div class="col-md-6"><label class="form-label">Notes</label><input name="notes" class="form-control" value="<?= e($d['notes'] ?? '') ?>"></div>
    </div>
    <p class="small text-body-secondary mt-3 mb-0">Marking the delivery Dispatched or Delivered moves the order forward (dispatch deducts stock).</p>
  </div>
  <div class="modal-footer"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button type="submit" class="btn btn-primary">Save delivery</button></div>
</form>
