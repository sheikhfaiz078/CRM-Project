<form method="post" action="<?= e(url('quotations/convert')) ?>" data-ajax>
  <?= csrf_field() ?><input type="hidden" name="id" value="<?= (int)$q['id'] ?>">
  <div class="modal-header"><div><h5 class="modal-title">Convert to sales order</h5><small class="text-body-secondary"><?= e($q['quote_number']) ?> · <?= e(inr($q['grand_total'])) ?></small></div><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>
  <div class="modal-body">
    <p class="small">The order copies the approved items, prices, discounts and GST exactly. Optional items are not included.<?= setting('reserve_on_order', '1') === '1' ? ' Stock is reserved now and deducted at dispatch.' : '' ?></p>
    <div class="mb-3"><label class="form-label">Expected delivery date</label><input type="date" name="expected_delivery_date" class="form-control" value="<?= e(date('Y-m-d', strtotime('+21 days'))) ?>"></div>
    <div class="form-check mb-3"><input class="form-check-input" type="checkbox" name="advance_required" value="1" id="cvAdv" checked><label class="form-check-label" for="cvAdv">Advance payment is pending (order starts as “Advance Payment Pending”)</label></div>
    <div><label class="form-label">Order notes</label><textarea name="notes" class="form-control" rows="2" maxlength="2000"></textarea></div>
  </div>
  <div class="modal-footer"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button type="submit" class="btn btn-success"><i class="fa-solid fa-box"></i> Create order</button></div>
</form>
