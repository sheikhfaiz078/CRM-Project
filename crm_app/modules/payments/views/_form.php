<form method="post" action="<?= e(url('payments/save')) ?>" data-ajax>
  <?= csrf_field() ?><input type="hidden" name="order_id" value="<?= (int)$o['id'] ?>">
  <div class="modal-header"><div><h5 class="modal-title">Record payment</h5><small class="text-body-secondary"><?= e($o['order_number']) ?> · <?= e($o['bill_name']) ?></small></div><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>
  <div class="modal-body">
    <div class="stat-strip border rounded-3 mb-3">
      <div><small>Order total</small><strong><?= e(inr($o['grand_total'])) ?></strong></div>
      <div><small>Received</small><strong><?= e(inr($o['amount_paid'])) ?></strong></div>
      <div><small>Balance</small><strong class="text-danger"><?= e(inr($o['balance_due'])) ?></strong></div>
    </div>
    <div class="row g-3">
      <div class="col-md-6"><label class="form-label">Amount (₹) <span class="req">*</span></label><input name="amount" class="form-control" inputmode="decimal" value="<?= e(number_format((float)$o['balance_due'], 2, '.', '')) ?>" required></div>
      <div class="col-md-6"><label class="form-label">Payment date <span class="req">*</span></label><input type="date" name="payment_date" class="form-control" value="<?= e(today()) ?>" max="<?= e(today()) ?>" required></div>
      <div class="col-md-6"><label class="form-label">Method <span class="req">*</span></label><select name="method" class="form-select" required><?= options(lists('payment_method'), 'upi', null) ?></select></div>
      <div class="col-md-6"><label class="form-label">Type</label><select name="payment_type" class="form-select"><option value="auto">Automatic (advance / partial / full)</option><option value="advance">Advance</option><option value="partial">Partial</option><option value="full">Full</option><?php if ($canRefund): ?><option value="refund">Refund to customer</option><?php endif; ?></select></div>
      <div class="col-md-6"><label class="form-label">UTR / reference no.</label><input name="reference_no" class="form-control" maxlength="100" placeholder="Required for bank, UPI and cheque"></div>
      <div class="col-md-6"><label class="form-label">Bank</label><input name="bank_name" class="form-control" maxlength="100"></div>
      <div class="col-12"><label class="form-label">Notes</label><input name="notes" class="form-control" maxlength="255"></div>
    </div>
    <p class="small text-body-secondary mt-3 mb-0">A numbered receipt is generated. Payments cannot be edited afterwards; mistakes are corrected by voiding (audited) and re-recording.</p>
  </div>
  <div class="modal-footer"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button type="submit" class="btn btn-success"><i class="fa-solid fa-check"></i> Record payment</button></div>
</form>
