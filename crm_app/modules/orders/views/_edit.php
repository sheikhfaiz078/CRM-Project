<form method="post" action="<?= e(url('orders/update')) ?>" data-ajax>
  <?= csrf_field() ?><input type="hidden" name="id" value="<?= (int)$o['id'] ?>">
  <div class="modal-header"><h5 class="modal-title">Delivery details · <?= e($o['order_number']) ?></h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>
  <div class="modal-body">
    <p class="small text-body-secondary">Prices, quantities and taxes are locked once the order is created. To change them, cancel and re-issue from a revised quotation.</p>
    <div class="row g-3">
      <div class="col-md-6"><label class="form-label">Expected delivery</label><input type="date" name="expected_delivery_date" class="form-control" value="<?= e($o['expected_delivery_date'] ?? '') ?>"></div>
      <div class="col-md-6"><label class="form-label">Warehouse</label><select name="warehouse_id" class="form-select"<?= $o['stock_state'] !== 'none' ? ' disabled title="Stock already reserved or deducted"' : '' ?>><?= options($warehouses, $o['warehouse_id']) ?></select></div>
      <?php if (Auth::can('leads.assign')): ?><div class="col-12"><label class="form-label">Sales owner</label><select name="assigned_to" class="form-select"><?= options($users, $o['assigned_to']) ?></select></div><?php endif; ?>
      <div class="col-12"><label class="form-label">Delivery / site address</label><textarea name="ship_address" class="form-control" rows="2"><?= e($o['ship_address'] ?? '') ?></textarea></div>
      <div class="col-12"><div class="form-check"><input class="form-check-input" type="checkbox" name="installation_required" value="1" id="oeIns"<?= checked($o['installation_required']) ?>><label class="form-check-label" for="oeIns">Installation required</label></div></div>
      <div class="col-12"><label class="form-label">Installation notes</label><textarea name="installation_notes" class="form-control" rows="2"><?= e($o['installation_notes'] ?? '') ?></textarea></div>
      <div class="col-12"><label class="form-label">Order notes</label><textarea name="notes" class="form-control" rows="2"><?= e($o['notes'] ?? '') ?></textarea></div>
    </div>
  </div>
  <div class="modal-footer"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button type="submit" class="btn btn-primary">Save</button></div>
</form>
