<?php include __DIR__ . '/_nav.php'; $s = fn($k) => setting($k, ''); ?>
<form class="card mb-4" method="post" action="<?= e(url('settings/save')) ?>" data-ajax>
  <?= csrf_field() ?><input type="hidden" name="section" value="email">
  <div class="card-header"><h6>E-mail delivery</h6><span class="sub">Used for password resets, notification e-mails and sending quotations</span></div>
  <div class="card-body"><div class="row g-3">
    <div class="col-md-4"><label class="form-label">Method</label><select name="mail_driver" class="form-select"><?= options(['mail' => 'PHP mail() (Hostinger default)', 'smtp' => 'SMTP (recommended)'], $s('mail_driver')) ?></select></div>
    <div class="col-md-4"><label class="form-label">From e-mail</label><input name="mail_from_email" type="email" class="form-control" value="<?= e($s('mail_from_email')) ?>" placeholder="crm@yourdomain.com"></div>
    <div class="col-md-4"><label class="form-label">From name</label><input name="mail_from_name" class="form-control" value="<?= e($s('mail_from_name')) ?>"></div>
    <div class="col-md-5"><label class="form-label">SMTP host</label><input name="smtp_host" class="form-control" value="<?= e($s('smtp_host')) ?>" placeholder="smtp.hostinger.com"></div>
    <div class="col-md-3"><label class="form-label">Port</label><input name="smtp_port" class="form-control" value="<?= e($s('smtp_port')) ?>" inputmode="numeric"></div>
    <div class="col-md-4"><label class="form-label">Encryption</label><select name="smtp_secure" class="form-select"><?= options(['ssl' => 'SSL (port 465)', 'tls' => 'STARTTLS (port 587)', 'none' => 'None'], $s('smtp_secure')) ?></select></div>
    <div class="col-md-6"><label class="form-label">SMTP username</label><input name="smtp_user" class="form-control" value="<?= e($s('smtp_user')) ?>" autocomplete="off"></div>
    <div class="col-md-6"><label class="form-label">SMTP password</label><input name="smtp_pass" type="password" class="form-control" autocomplete="new-password" placeholder="<?= $s('smtp_pass') ? 'Saved – leave empty to keep' : '' ?>"><div class="form-text">Stored encrypted with your application key.</div></div>
  </div></div>
  <div class="card-footer d-flex justify-content-between"><button type="button" class="btn btn-light" data-post="<?= e(url('settings/test-mail')) ?>"><i class="fa-regular fa-paper-plane"></i> Send test e-mail to me</button><button class="btn btn-primary" type="submit">Save</button></div>
</form>
<div class="alert alert-soft small">Hostinger: create the mailbox in hPanel → Emails, then use <code>smtp.hostinger.com</code>, port 465 with SSL, and the full mailbox address as username.</div>
</div></div>
