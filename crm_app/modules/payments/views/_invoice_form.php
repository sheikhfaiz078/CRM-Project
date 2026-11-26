<form method="post" action="<?= e(url('payments/invoice-create')) ?>" data-ajax>
  <?= csrf_field() ?><input type="hidden" name="order_id" value="<?= (int)$o['id'] ?>">
  <div class="modal-header"><div><h5 class="modal-title">Generate tax invoice</h5><small class="text-body-secondary"><?= e($o['order_number']) ?> · <?= e(inr($o['grand_total'])) ?></small></div><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>
  <div class="modal-body">
    <p class="small">The invoice copies the order’s items, prices and GST exactly. Payments already received (<?= e(inr($o['amount_paid'])) ?>) are applied to it.</p>
    <div class="row g-3">
      <div class="col-md-6"><label class="form-label">Invoice date</label><input type="date" name="invoice_date" class="form-control" value="<?= e(today()) ?>"></div>
      <div class="col-md-6"><label class="form-label">Due date</label><input type="date" name="due_date" class="form-control" value="<?= e(date('Y-m-d', strtotime('+' . (int)setting('invoice_due_days', '15') . ' days'))) ?>"></div>
      <div class="col-12"><label class="form-label">Notes on invoice</label><textarea name="notes" class="form-control" rows="2" maxlength="2000"></textarea></div>
    </div>
    <?php if (!setting('company_gstin', '')): ?><div class="alert alert-warning small mt-3 mb-0">Your company GSTIN is not set (Settings → Company). It should appear on tax invoices.</div><?php endif; ?>
  </div>
  <div class="modal-footer"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button type="submit" class="btn btn-primary"><i class="fa-solid fa-receipt"></i> Generate invoice</button></div>
</form>
