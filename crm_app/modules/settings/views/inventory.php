<?php include __DIR__ . '/_nav.php'; ?>
<form class="card" method="post" action="<?= e(url('settings/save')) ?>" data-ajax>
  <?= csrf_field() ?><input type="hidden" name="section" value="inventory">
  <div class="card-header"><h6>Fulfilment policy</h6></div>
  <div class="card-body">
    <div class="form-check form-switch mb-3"><input class="form-check-input" type="checkbox" name="reserve_on_order" value="1" id="resv"<?= checked(setting('reserve_on_order', '1') === '1') ?>><label class="form-check-label" for="resv">Reserve stock when an order is confirmed</label></div>
    <div class="mb-3" style="max-width:360px"><label class="form-label">Default warehouse for new orders</label><select name="default_warehouse_id" class="form-select"><?= options($warehouses, setting('default_warehouse_id', '1')) ?></select></div>
    <div class="alert alert-soft small mb-0">
      <strong>How stock moves:</strong> order confirmed → quantities <em>reserved</em> (available stock drops, physical stock unchanged) → order <em>dispatched</em> → stock <em>deducted</em>.
      Physical stock can never go below zero unless a user with the “Authorise negative stock” permission explicitly allows it.
      Cancelling an order releases its reservation; returning already-dispatched goods needs the “Adjust stock” permission.
    </div>
  </div>
  <div class="card-footer text-end"><button class="btn btn-primary" type="submit">Save</button></div>
</form>
</div></div>
