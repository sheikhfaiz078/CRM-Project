<?php $states = state_options(); ?>
<form method="post" action="<?= e(url('customers/address-save')) ?>" data-ajax>
  <?= csrf_field() ?><input type="hidden" name="customer_id" value="<?= (int)$c['id'] ?>"><?php if (!empty($a['id'])): ?><input type="hidden" name="id" value="<?= (int)$a['id'] ?>"><?php endif; ?>
  <div class="modal-header"><h5 class="modal-title"><?= empty($a['id']) ? 'Add address' : 'Edit address' ?></h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>
  <div class="modal-body">
    <div class="row g-3">
      <div class="col-md-6"><label class="form-label">Type</label><select name="address_type" class="form-select"><?= options(['billing' => 'Billing', 'shipping' => 'Shipping', 'site' => 'Installation site'], $a['address_type']) ?></select></div>
      <div class="col-md-6 d-flex align-items-end"><div class="form-check"><input class="form-check-input" type="checkbox" name="is_default" value="1" id="adDef"<?= checked($a['is_default'] ?? 0) ?>><label class="form-check-label" for="adDef">Default for this type</label></div></div>
      <div class="col-md-6"><label class="form-label">Contact person</label><input name="contact_name" class="form-control" value="<?= e($a['contact_name'] ?? '') ?>"></div>
      <div class="col-md-6"><label class="form-label">Phone</label><input name="phone" class="form-control" value="<?= e($a['phone'] ?? '') ?>"></div>
      <div class="col-12"><label class="form-label">Address line 1 <span class="req">*</span></label><input name="line1" class="form-control" value="<?= e($a['line1'] ?? '') ?>" required></div>
      <div class="col-12"><label class="form-label">Address line 2</label><input name="line2" class="form-control" value="<?= e($a['line2'] ?? '') ?>"></div>
      <div class="col-md-6"><label class="form-label">City</label><input name="city" class="form-control" value="<?= e($a['city'] ?? '') ?>"></div>
      <div class="col-md-6"><label class="form-label">State</label><select name="state_code" class="form-select"><?= options($states, $a['state_code'] ?? '', 'Select') ?></select></div>
      <div class="col-md-6"><label class="form-label">PIN code</label><input name="pincode" class="form-control" value="<?= e($a['pincode'] ?? '') ?>"></div>
      <div class="col-md-6"><label class="form-label">Country</label><input name="country" class="form-control" value="<?= e($a['country'] ?? 'India') ?>"></div>
    </div>
  </div>
  <div class="modal-footer"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button class="btn btn-primary" type="submit">Save address</button></div>
</form>
