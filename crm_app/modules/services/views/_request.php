<form method="post" action="<?= e(url('services/request-save')) ?>" data-ajax>
  <?= csrf_field() ?><?php if (!empty($sr['id'])): ?><input type="hidden" name="id" value="<?= (int)$sr['id'] ?>"><?php endif; ?>
  <div class="modal-header"><h5 class="modal-title"><?= empty($sr['id']) ? 'New service request' : 'Edit ' . e($sr['request_number']) ?></h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>
  <div class="modal-body">
    <div class="row g-3">
      <div class="col-12"><label class="form-label">Customer <span class="req">*</span></label>
        <?php if ($customer): ?><input type="hidden" name="customer_id" value="<?= (int)$customer['id'] ?>"><div class="form-control bg-light"><?= e($customer['customer_code'] . ' · ' . $customer['name']) ?></div>
        <?php else: ?><select name="customer_id" data-remote="<?= e(url('customers/lookup')) ?>" placeholder="Search customer" required></select><div class="form-text">Open the request from the customer’s profile to pick their order and equipment.</div><?php endif; ?>
      </div>
      <?php if ($orders): ?><div class="col-md-6"><label class="form-label">Order</label><select name="order_id" class="form-select"><?= options($orders, $sr['order_id'] ?? '', 'Not linked') ?></select></div><?php endif; ?>
      <?php if ($products): ?><div class="col-md-6"><label class="form-label">Equipment</label><select name="product_id" class="form-select"><?= options($products, $sr['product_id'] ?? '', 'Select equipment') ?></select></div><?php endif; ?>
      <div class="col-md-4"><label class="form-label">Request type</label><select name="request_type" class="form-select"><?= options(lists('service_type'), $sr['request_type']) ?></select></div>
      <div class="col-md-4"><label class="form-label">Priority</label><select name="priority" class="form-select"><?= options(lists('task_priority'), $sr['priority']) ?></select></div>
      <div class="col-md-4"><label class="form-label">Serial no.</label><input name="serial_no" class="form-control" value="<?= e($sr['serial_no'] ?? '') ?>"></div>
      <div class="col-12"><label class="form-label">Problem description <span class="req">*</span></label><textarea name="description" class="form-control" rows="3" required><?= e($sr['description'] ?? '') ?></textarea></div>
      <div class="col-12"><label class="form-label">Site address</label><textarea name="site_address" class="form-control" rows="2"><?= e($sr['site_address'] ?? '') ?></textarea></div>
      <div class="col-md-4"><label class="form-label">Assign to (user)</label><select name="assigned_to" class="form-select"><?= options($users, $sr['assigned_to'] ?? '', 'Unassigned') ?></select></div>
      <div class="col-md-4"><label class="form-label">Service team</label><select name="team_id" class="form-select"><?= options($teams, $sr['team_id'] ?? '', 'None') ?></select></div>
      <div class="col-md-4"><label class="form-label">Technician</label><input name="technician_name" class="form-control" value="<?= e($sr['technician_name'] ?? '') ?>"></div>
      <div class="col-md-4"><label class="form-label">Visit date</label><input type="date" name="scheduled_date" class="form-control" value="<?= e($sr['scheduled_date'] ?? '') ?>"></div>
      <div class="col-md-4 d-flex align-items-end"><div class="form-check"><input class="form-check-input" type="checkbox" name="under_warranty" value="1" id="srW"<?= checked($sr['under_warranty'] ?? 0) ?>><label class="form-check-label" for="srW">Under warranty</label></div></div>
      <div class="col-md-4"><label class="form-label">Service charge (₹)</label><input name="service_charge" class="form-control" value="<?= e($sr['service_charge'] ?? '') ?>" inputmode="decimal"></div>
    </div>
    <p class="small text-body-secondary mt-3 mb-0">When an order and equipment are selected, warranty is checked automatically from the installation date and the product’s warranty period.</p>
  </div>
  <div class="modal-footer"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button type="submit" class="btn btn-primary">Save request</button></div>
</form>
