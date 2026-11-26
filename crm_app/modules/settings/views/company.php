<?php include __DIR__ . '/_nav.php'; $s = fn($k) => setting($k, ''); ?>
<div class="card mb-4">
  <div class="card-header"><h6>Logo</h6><span class="sub">Shown in the sidebar, sign-in page and on PDFs</span></div>
  <form class="card-body d-flex align-items-center gap-4 flex-wrap" method="post" action="<?= e(url('settings/logo')) ?>" enctype="multipart/form-data" data-ajax>
    <?= csrf_field() ?>
    <img src="<?= e(company_logo_url()) ?>" alt="Current logo" class="brand-logo" style="width:72px;height:72px">
    <div class="flex-grow-1"><input type="file" name="logo" class="form-control" accept="image/png,image/jpeg,image/webp" required><div class="form-text">PNG with transparent background works best. Max <?= (int)config('upload_max_mb', 8) ?> MB.</div></div>
    <button class="btn btn-primary" type="submit">Upload logo</button>
  </form>
</div>
<form class="card" method="post" action="<?= e(url('settings/save')) ?>" data-ajax>
  <?= csrf_field() ?><input type="hidden" name="section" value="company">
  <div class="card-header"><h6>Company details</h6><span class="sub">Printed on quotations, orders, invoices and receipts</span></div>
  <div class="card-body"><div class="row g-3">
    <div class="col-md-6"><label class="form-label">Company name</label><input name="company_name" class="form-control" value="<?= e($s('company_name')) ?>" required></div>
    <div class="col-md-6"><label class="form-label">Tagline</label><input name="company_tagline" class="form-control" value="<?= e($s('company_tagline')) ?>"></div>
    <div class="col-12"><label class="form-label">Address</label><textarea name="company_address" class="form-control" rows="2"><?= e($s('company_address')) ?></textarea></div>
    <div class="col-md-4"><label class="form-label">City</label><input name="company_city" class="form-control" value="<?= e($s('company_city')) ?>"></div>
    <div class="col-md-5"><label class="form-label">State (decides CGST/SGST vs IGST)</label><select name="company_state_code" class="form-select"><?= options(state_options(), str_pad((string)$s('company_state_code'), 2, '0', STR_PAD_LEFT)) ?></select></div>
    <div class="col-md-3"><label class="form-label">PIN code</label><input name="company_pincode" class="form-control" value="<?= e($s('company_pincode')) ?>"></div>
    <div class="col-md-4"><label class="form-label">Phone</label><input name="company_phone" class="form-control" value="<?= e($s('company_phone')) ?>"></div>
    <div class="col-md-4"><label class="form-label">E-mail</label><input name="company_email" type="email" class="form-control" value="<?= e($s('company_email')) ?>"></div>
    <div class="col-md-4"><label class="form-label">Website</label><input name="company_website" class="form-control" value="<?= e($s('company_website')) ?>"></div>
    <div class="col-md-6"><label class="form-label">GSTIN</label><input name="company_gstin" class="form-control text-uppercase" value="<?= e($s('company_gstin')) ?>" maxlength="15"></div>
    <div class="col-md-6"><label class="form-label">PAN</label><input name="company_pan" class="form-control text-uppercase" value="<?= e($s('company_pan')) ?>" maxlength="10"></div>
    <div class="col-md-8"><label class="form-label">Bank details (printed on quotations and invoices)</label><textarea name="bank_details" class="form-control" rows="3" placeholder="Bank, account name, account no., IFSC, branch, UPI ID"><?= e($s('bank_details')) ?></textarea></div>
    <div class="col-md-4"><label class="form-label">Signature line</label><input name="authorised_signatory" class="form-control" value="<?= e($s('authorised_signatory')) ?>"></div>
  </div></div>
  <div class="card-footer text-end"><button class="btn btn-primary" type="submit">Save company details</button></div>
</form>
</div></div>
