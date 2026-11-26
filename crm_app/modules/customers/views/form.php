<?php
$isNew = empty($c['id']);
$addr = function (string $p, array $a, string $title) { ?>
  <div class="form-section">
    <div class="form-section-title"><i class="fa-solid fa-location-dot"></i> <?= e($title) ?></div>
    <div class="row g-3">
      <div class="col-md-6"><label class="form-label">Contact person</label><input name="<?= $p ?>_contact" class="form-control" value="<?= e($a['contact_name'] ?? '') ?>" maxlength="120"></div>
      <div class="col-md-6"><label class="form-label">Phone</label><input name="<?= $p ?>_phone" class="form-control" value="<?= e($a['phone'] ?? '') ?>" maxlength="20"></div>
      <div class="col-md-6"><label class="form-label">Address line 1</label><input name="<?= $p ?>_line1" class="form-control" value="<?= e($a['line1'] ?? '') ?>" maxlength="255"></div>
      <div class="col-md-6"><label class="form-label">Address line 2</label><input name="<?= $p ?>_line2" class="form-control" value="<?= e($a['line2'] ?? '') ?>" maxlength="255"></div>
      <div class="col-md-4"><label class="form-label">City</label><input name="<?= $p ?>_city" class="form-control" value="<?= e($a['city'] ?? '') ?>" maxlength="80"></div>
      <div class="col-md-4"><label class="form-label">State (GST code)</label><select name="<?= $p ?>_state_code" class="form-select" data-search><?= options(state_options(), $a['state_code'] ?? '', 'Select state') ?></select></div>
      <div class="col-md-2"><label class="form-label">PIN</label><input name="<?= $p ?>_pincode" class="form-control" value="<?= e($a['pincode'] ?? '') ?>" maxlength="10"></div>
      <div class="col-md-2"><label class="form-label">Country</label><input name="<?= $p ?>_country" class="form-control" value="<?= e($a['country'] ?? 'India') ?>" maxlength="60"></div>
    </div>
  </div>
<?php }; ?>
<div class="page-head">
  <div>
    <div class="crumbs"><a href="<?= e(url('customers')) ?>">Customers</a><i class="fa-solid fa-chevron-right"></i><?= $isNew ? 'New' : e($c['customer_code']) ?></div>
    <h1 class="page-title"><?= $isNew ? 'Add a customer' : 'Edit ' . e($c['name']) ?></h1>
    <p class="page-sub">Billing state and GSTIN decide whether quotations use CGST + SGST or IGST.</p>
  </div>
</div>
<form method="post" action="<?= e(url('customers/save')) ?>" data-ajax novalidate>
  <?= csrf_field() ?>
  <?php if (!$isNew): ?><input type="hidden" name="id" value="<?= (int)$c['id'] ?>"><?php endif; ?>
  <div class="row g-4">
    <div class="col-xl-8">
      <div class="card">
        <div class="form-section">
          <div class="form-section-title"><i class="fa-regular fa-id-card"></i> Customer</div>
          <div class="row g-3">
            <div class="col-md-6"><label class="form-label">Customer name <span class="req">*</span></label><input name="name" class="form-control" value="<?= e($c['name'] ?? '') ?>" required maxlength="150"></div>
            <div class="col-md-6"><label class="form-label">Company name</label><input name="company_name" class="form-control" value="<?= e($c['company_name'] ?? '') ?>" maxlength="150"></div>
            <div class="col-md-4"><label class="form-label">Mobile <span class="req">*</span></label><input name="mobile" class="form-control" value="<?= e($c['mobile'] ?? '') ?>" required maxlength="20"></div>
            <div class="col-md-4"><label class="form-label">Alternate mobile</label><input name="alt_mobile" class="form-control" value="<?= e($c['alt_mobile'] ?? '') ?>" maxlength="20"></div>
            <div class="col-md-4"><label class="form-label">Email</label><input name="email" type="email" class="form-control" value="<?= e($c['email'] ?? '') ?>" maxlength="150"></div>
            <div class="col-md-4"><label class="form-label">Customer type</label><select name="customer_type" class="form-select"><?= options(lists('customer_type'), $c['customer_type'] ?? 'B2B') ?></select></div>
            <div class="col-md-4"><label class="form-label">Customer category</label><select name="customer_category" class="form-select"><?= options(lists('customer_category'), $c['customer_category'] ?? '', 'Select') ?></select></div>
            <div class="col-md-4"><label class="form-label">Business category</label><input name="business_category" class="form-control" value="<?= e($c['business_category'] ?? '') ?>" maxlength="80"></div>
            <div class="col-md-6"><label class="form-label">GSTIN <span class="text-body-secondary">(optional)</span></label><input name="gstin" class="form-control text-uppercase" value="<?= e($c['gstin'] ?? '') ?>" maxlength="15" placeholder="27ABCDE1234F1Z5"></div>
            <div class="col-md-6"><label class="form-label">PAN <span class="text-body-secondary">(optional)</span></label><input name="pan" class="form-control text-uppercase" value="<?= e($c['pan'] ?? '') ?>" maxlength="10"></div>
          </div>
        </div>
        <?php $addr('bill', $bill, 'Billing address'); ?>
        <div class="px-4 pt-3"><div class="form-check"><input class="form-check-input" type="checkbox" name="same_as_billing" value="1" id="sameBill"<?= !$ship ? ' checked' : '' ?>><label class="form-check-label" for="sameBill">Shipping address is the same as billing</label></div></div>
        <div id="shipBox"<?= !$ship ? ' hidden' : '' ?>><?php $addr('ship', $ship, 'Shipping / site address'); ?></div>
      </div>
    </div>
    <div class="col-xl-4">
      <div class="card sticky-side"><div class="card-body">
        <div class="mb-3"><label class="form-label">Account manager</label><select name="account_manager_id" class="form-select"><?= options($users, $c['account_manager_id'] ?? '', 'None') ?></select></div>
        <div class="mb-3"><label class="form-label">Customer since</label><input type="date" name="customer_since" class="form-control" value="<?= e($c['customer_since'] ?? '') ?>"></div>
        <div class="mb-3"><label class="form-label">Notes</label><textarea name="notes" class="form-control" rows="4" maxlength="4000"><?= e($c['notes'] ?? '') ?></textarea></div>
        <div class="d-grid gap-2"><button class="btn btn-primary" type="submit"><i class="fa-solid fa-check"></i> Save customer</button><a href="<?= e($isNew ? url('customers') : url('customers/view', ['id' => $c['id']])) ?>" class="btn btn-light">Cancel</a></div>
      </div></div>
    </div>
  </div>
</form>
<script>document.getElementById('sameBill').addEventListener('change', function () { document.getElementById('shipBox').hidden = this.checked; });</script>
