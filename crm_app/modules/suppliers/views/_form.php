<form method="post" action="<?= e(url('suppliers/save')) ?>" data-ajax>
  <?= csrf_field() ?><?php if (!empty($s['id'])): ?><input type="hidden" name="id" value="<?= (int)$s['id'] ?>"><?php endif; ?>
  <div class="modal-header"><h5 class="modal-title"><?= empty($s['id']) ? 'Add supplier' : 'Edit ' . e($s['name']) ?></h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>
  <div class="modal-body">
    <div class="row g-3">
      <div class="col-md-6"><label class="form-label">Supplier name <span class="req">*</span></label><input name="name" class="form-control" value="<?= e($s['name'] ?? '') ?>" required maxlength="150"></div>
      <div class="col-md-6"><label class="form-label">Company</label><input name="company" class="form-control" value="<?= e($s['company'] ?? '') ?>" maxlength="150"></div>
      <div class="col-md-4"><label class="form-label">Contact person</label><input name="contact_person" class="form-control" value="<?= e($s['contact_person'] ?? '') ?>" maxlength="120"></div>
      <div class="col-md-4"><label class="form-label">Phone</label><input name="phone" class="form-control" value="<?= e($s['phone'] ?? '') ?>" maxlength="20"></div>
      <div class="col-md-4"><label class="form-label">Email</label><input name="email" type="email" class="form-control" value="<?= e($s['email'] ?? '') ?>" maxlength="150"></div>
      <div class="col-12"><label class="form-label">Address</label><textarea name="address" class="form-control" rows="2"><?= e($s['address'] ?? '') ?></textarea></div>
      <div class="col-md-4"><label class="form-label">City</label><input name="city" class="form-control" value="<?= e($s['city'] ?? '') ?>"></div>
      <div class="col-md-4"><label class="form-label">State</label><input name="state" class="form-control" value="<?= e($s['state'] ?? '') ?>"></div>
      <div class="col-md-4"><label class="form-label">GSTIN</label><input name="gstin" class="form-control text-uppercase" value="<?= e($s['gstin'] ?? '') ?>" maxlength="15"></div>
      <div class="col-md-6"><label class="form-label">Purchase terms</label><textarea name="purchase_terms" class="form-control" rows="3" placeholder="Credit days, MOQ, freight, warranty support…"><?= e($s['purchase_terms'] ?? '') ?></textarea></div>
      <div class="col-md-6"><label class="form-label">Notes</label><textarea name="notes" class="form-control" rows="3"><?= e($s['notes'] ?? '') ?></textarea></div>
      <div class="col-12"><div class="form-check"><input class="form-check-input" type="checkbox" name="is_active" value="1" id="supAct"<?= checked($s['is_active'] ?? 1) ?>><label class="form-check-label" for="supAct">Active</label></div></div>
    </div>
  </div>
  <div class="modal-footer"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button type="submit" class="btn btn-primary">Save supplier</button></div>
</form>
