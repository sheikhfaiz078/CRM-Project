<p class="eyebrow mb-2">Welcome back</p>
<h1 class="auth-title">Sign in to your workspace</h1>
<p class="text-body-secondary mb-4">Use the email address your administrator registered for you.</p>
<form method="post" action="<?= e(url('login')) ?>" data-ajax novalidate>
  <?= csrf_field() ?>
  <input type="hidden" name="next" value="<?= e($next) ?>">
  <div class="mb-3">
    <label class="form-label" for="email">Email address</label>
    <input type="email" class="form-control form-control-lg" id="email" name="email" autocomplete="username" required autofocus maxlength="150">
  </div>
  <div class="mb-2">
    <div class="d-flex justify-content-between align-items-center">
      <label class="form-label" for="password">Password</label>
      <a href="<?= e(url('forgot-password')) ?>" class="small fw-600">Forgot password?</a>
    </div>
    <div class="password-field">
      <input type="password" class="form-control form-control-lg" id="password" name="password" autocomplete="current-password" required>
      <button type="button" data-toggle-password aria-label="Show password"><i class="fa-regular fa-eye"></i></button>
    </div>
  </div>
  <button type="submit" class="btn btn-primary btn-lg w-100 mt-4">Sign in <i class="fa-solid fa-arrow-right"></i></button>
</form>
<p class="small text-body-secondary mt-4 mb-0"><i class="fa-solid fa-shield-halved text-accent"></i> After 5 failed attempts an account is locked for 15 minutes.</p>
