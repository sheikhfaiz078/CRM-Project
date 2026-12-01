<form method="post" action="<?= e(url('payments/proforma-create')) ?>" data-ajax>
  <?= csrf_field() ?><input type="hidden" name="order_id" value="<?= (int)$o['id'] ?>">
  <div class="modal-header"><div><h5 class="modal-title">Issue proforma invoice</h5><small class="text-body-secondary"><?= e($o['order_number']) ?> · <?= e(inr($o['grand_total'])) ?></small></div><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>
  <div class="modal-body">
    <p class="small">A proforma invoice is a frozen copy of this order's items, prices and GST, usually sent to collect an advance. It is not a tax invoice and does not change any balance.</p>
    <div class="row g-3">
      <div class="col-md-6"><label class="form-label" for="piDate">Proforma date</label><input id="piDate" type="date" name="proforma_date" class="form-control" value="<?= e(today()) ?>"></div>
      <div class="col-md-6"><label class="form-label" for="piValid">Valid until</label><input id="piValid" type="date" name="valid_until" class="form-control" value="<?= e(date('Y-m-d', strtotime('+15 days'))) ?>"></div>
      <div class="col-12"><label class="form-label" for="piNotes">Notes</label><textarea id="piNotes" name="notes" class="form-control" rows="2" maxlength="2000" placeholder="e.g. 50% advance with purchase order"></textarea></div>
    </div>
  </div>
  <div class="modal-footer"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button type="submit" class="btn btn-primary"><i class="fa-solid fa-file-invoice"></i> Issue proforma</button></div>
</form>
