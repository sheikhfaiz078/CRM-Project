<p class="eyebrow mb-2">Account recovery</p>
<h1 class="auth-title">Forgot your password?</h1>
<p class="text-body-secondary mb-4">Enter your work email and we will send you a secure link to choose a new password.</p>
<form method="post" action="<?= e(url('forgot-password')) ?>" data-ajax id="forgotForm" novalidate>
  <?= csrf_field() ?>
  <div class="mb-3">
    <label class="form-label" for="email">Email address</label>
    <input type="email" class="form-control form-control-lg" id="email" name="email" autocomplete="email" required autofocus maxlength="150">
  </div>
  <button type="submit" class="btn btn-primary btn-lg w-100 mt-2">Send reset link</button>
</form>
<div class="alert alert-success mt-4" id="forgotDone" hidden><i class="fa-solid fa-envelope-circle-check"></i> <span></span></div>
<p class="mt-4 mb-0"><a href="<?= e(url('login')) ?>" class="fw-600"><i class="fa-solid fa-arrow-left"></i> Back to sign in</a></p>
<script>
document.addEventListener('crm:saved', function (e) {
  if (!e.detail || !e.detail.reset) return;
  var box = document.getElementById('forgotDone');
  box.querySelector('span').textContent = e.detail.message;
  box.hidden = false;
  document.getElementById('forgotForm').hidden = true;
});
</script>
