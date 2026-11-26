<form method="post" action="<?= e(url('quotations/email')) ?>" data-ajax>
  <?= csrf_field() ?><input type="hidden" name="id" value="<?= (int)$q['id'] ?>">
  <div class="modal-header"><div><h5 class="modal-title">E-mail quotation</h5><small class="text-body-secondary"><?= e($q['quote_number']) ?> · <?= e(inr($q['grand_total'])) ?></small></div><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>
  <div class="modal-body">
    <div class="mb-3"><label class="form-label">To <span class="req">*</span></label><input type="email" name="to" class="form-control" value="<?= e($q['bill_email'] ?? '') ?>" required></div>
    <div><label class="form-label">Message (optional)</label><textarea name="message" class="form-control" rows="4" maxlength="2000"></textarea></div>
    <p class="small text-body-secondary mt-3 mb-0">The e-mail contains a secure link to the quotation. Opening it is recorded as a customer view.</p>
  </div>
  <div class="modal-footer"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button type="submit" class="btn btn-primary"><i class="fa-regular fa-paper-plane"></i> Send e-mail</button></div>
</form>
