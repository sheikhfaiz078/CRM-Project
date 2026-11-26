<p class="eyebrow mb-2">Account recovery</p>
<h1 class="auth-title">Choose a new password</h1>
<?php if (!$valid): ?>
  <div class="alert alert-danger mt-3">This reset link is invalid or has expired. Reset links work once and for 60 minutes.</div>
  <a href="<?= e(url('forgot-password')) ?>" class="btn btn-primary mt-2">Request a new link</a>
<?php else: ?>
<p class="text-body-secondary mb-4">At least 8 characters, with letters and numbers.</p>
<form method="post" action="<?= e(url('reset-password')) ?>" data-ajax novalidate>
  <?= csrf_field() ?>
  <input type="hidden" name="token" value="<?= e($token) ?>">
  <div class="mb-3">
    <label class="form-label" for="password">New password</label>
    <div class="password-field">
      <input type="password" class="form-control form-control-lg" id="password" name="password" autocomplete="new-password" required minlength="8">
      <button type="button" data-toggle-password aria-label="Show password"><i class="fa-regular fa-eye"></i></button>
    </div>
  </div>
  <div class="mb-3">
    <label class="form-label" for="password_confirmation">Confirm new password</label>
    <input type="password" class="form-control form-control-lg" id="password_confirmation" name="password_confirmation" autocomplete="new-password" required>
  </div>
  <button type="submit" class="btn btn-primary btn-lg w-100 mt-2">Update password</button>
</form>
<?php endif; ?>
<p class="mt-4 mb-0"><a href="<?= e(url('login')) ?>" class="fw-600"><i class="fa-solid fa-arrow-left"></i> Back to sign in</a></p>
