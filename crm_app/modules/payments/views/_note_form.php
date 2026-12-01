<?php $credit = $type === 'credit'; ?>
<form method="post" action="<?= e(url('payments/note-create')) ?>" data-ajax>
  <?= csrf_field() ?><input type="hidden" name="invoice_id" value="<?= (int)$inv['id'] ?>"><input type="hidden" name="type" value="<?= e($type) ?>">
  <div class="modal-header"><div><h5 class="modal-title"><?= $credit ? 'Issue credit note' : 'Issue debit note' ?></h5><small class="text-body-secondary">Against <?= e($inv['invoice_number']) ?> · <?= e(inr($inv['grand_total'])) ?> · <?= $inv['supply_type'] === 'intra' ? 'CGST + SGST' : 'IGST' ?></small></div><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>
  <div class="modal-body">
    <p class="small"><?= $credit ? 'A credit note reduces what the customer owes on this invoice (returns, price corrections, post-sale discounts).' : 'A debit note increases what the customer owes on this invoice (short-billed price or quantity).' ?> GST is worked out at the rate you choose.</p>
    <div class="row g-3">
      <div class="col-md-6"><label class="form-label" for="nDate">Note date</label><input id="nDate" type="date" name="note_date" class="form-control" value="<?= e(today()) ?>" min="<?= e($inv['invoice_date']) ?>"></div>
      <div class="col-md-6"><label class="form-label" for="nRate">GST rate</label><select id="nRate" name="gst_rate" class="form-select"><?php foreach (Gst::RATES as $r): ?><option value="<?= e((string)$r) ?>"<?= (float)$r === $rate ? ' selected' : '' ?>><?= e((string)$r) ?>%</option><?php endforeach; ?></select></div>
      <div class="col-md-6"><label class="form-label" for="nTaxable">Taxable amount (before GST) <span class="req">*</span></label><input id="nTaxable" name="taxable_amount" class="form-control" required inputmode="decimal"></div>
      <div class="col-12"><label class="form-label" for="nReason">Reason <span class="req">*</span></label><input id="nReason" name="reason" class="form-control" required maxlength="255" placeholder="<?= $credit ? 'e.g. One bench returned damaged' : 'e.g. Installation charge not billed' ?>"></div>
    </div>
  </div>
  <div class="modal-footer"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button type="submit" class="btn btn-primary"><?= $credit ? 'Issue credit note' : 'Issue debit note' ?></button></div>
</form>
