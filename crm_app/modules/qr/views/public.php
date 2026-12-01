<?php
$err = fn(string $k) => !empty($errors[$k]) ? '<div class="invalid-feedback d-block">' . e($errors[$k]) . '</div>' : '';
$val = fn(string $k) => e((string)($old[$k] ?? ''));
?>
<section class="public-card">
  <img src="<?= e(base_path()) ?>/assets/images/avon-fitness-logo.png" alt="Avon Fitness" class="public-logo" width="600" height="284">
  <?php if ($state === 'closed'): ?>
    <p class="brand-kicker">Avon Fitness Maharashtra</p>
    <h1 class="public-title">This code is no longer accepting enquiries</h1>
    <p class="text-body-secondary">Please contact Avon Fitness Maharashtra directly. Thank you for your interest.</p>
  <?php elseif ($state === 'thanks'): ?>
    <p class="brand-kicker">Enquiry received</p>
    <h1 class="public-title"><i class="fa-solid fa-circle-check text-success" aria-hidden="true"></i> Thank you</h1>
    <p><?= e($qr['thank_you'] ?: 'Thank you! Our team will contact you shortly.') ?></p>
  <?php else: ?>
    <p class="brand-kicker">Avon Fitness Maharashtra</p>
    <h1 class="public-title"><?= e($qr['headline'] ?: 'Get a quote from Avon Fitness') ?></h1>
    <?php if ($qr['intro']): ?><p class="text-body-secondary"><?= e($qr['intro']) ?></p><?php endif; ?>
    <?php if (!empty($errors['form'])): ?><div class="alert alert-danger" role="alert"><?= e($errors['form']) ?></div><?php endif; ?>
    <form method="post" action="<?= e(url('q/' . $qr['code'])) ?>" novalidate class="d-flex flex-column gap-3">
      <?= csrf_field() ?>
      <input type="hidden" name="ts" value="<?= e($ts) ?>">
      <div class="hp-field" aria-hidden="true"><label for="website">Leave this empty</label><input id="website" name="website" tabindex="-1" autocomplete="off"></div>
      <div><label class="form-label" for="qName">Your name <span class="req">*</span></label><input id="qName" name="full_name" class="form-control<?= !empty($errors['full_name']) ? ' is-invalid' : '' ?>" required maxlength="150" autocomplete="name" value="<?= $val('full_name') ?>"><?= $err('full_name') ?></div>
      <div><label class="form-label" for="qMobile">Mobile number <span class="req">*</span></label><input id="qMobile" name="mobile" type="tel" class="form-control<?= !empty($errors['mobile']) ? ' is-invalid' : '' ?>" required maxlength="20" autocomplete="tel" inputmode="tel" value="<?= $val('mobile') ?>"><?= $err('mobile') ?></div>
      <div><label class="form-label" for="qEmail">E-mail</label><input id="qEmail" name="email" type="email" class="form-control<?= !empty($errors['email']) ? ' is-invalid' : '' ?>" maxlength="150" autocomplete="email" value="<?= $val('email') ?>"><?= $err('email') ?></div>
      <div><label class="form-label" for="qCity">City</label><input id="qCity" name="city" class="form-control" maxlength="80" autocomplete="address-level2" value="<?= $val('city') ?>"></div>
      <div><label class="form-label" for="qReq">What do you need?</label><textarea id="qReq" name="requirement" class="form-control" rows="3" maxlength="2000" placeholder="e.g. treadmills and a strength zone for a new gym"><?= $val('requirement') ?></textarea></div>
      <div class="form-check"><input class="form-check-input<?= !empty($errors['consent']) ? ' is-invalid' : '' ?>" type="checkbox" id="qConsent" name="consent" value="1" required><label class="form-check-label small" for="qConsent">I agree that Avon Fitness Maharashtra may contact me by phone, WhatsApp or e-mail about this enquiry.</label><?= $err('consent') ?></div>
      <button type="submit" class="btn btn-primary btn-lg">Send enquiry</button>
    </form>
  <?php endif; ?>
</section>
