<div class="page-head">
  <div class="profile-head"><?= avatar($u['name'], 'lg') ?><div><h2><?= e($u['name']) ?></h2><div class="meta-row"><span><i class="fa-solid fa-id-badge"></i><?= e($u['role_name']) ?></span><span><i class="fa-solid fa-hashtag"></i><?= e($u['employee_code'] ?? '') ?></span><span><i class="fa-solid fa-envelope"></i><?= e($u['email']) ?></span><span><i class="fa-regular fa-clock"></i>Password changed <?= e($u['password_changed_at'] ? time_ago($u['password_changed_at']) : 'never') ?></span></div></div></div>
  <div class="page-actions"><a class="btn btn-light" href="<?= e(url('notifications/preferences')) ?>"><i class="fa-regular fa-bell"></i> Notification preferences</a></div>
</div>
<div class="row g-4">
  <div class="col-lg-6">
    <form class="card mb-4" method="post" action="<?= e(url('profile/save')) ?>" data-ajax>
      <?= csrf_field() ?>
      <div class="card-header"><h6>Details</h6></div>
      <div class="card-body"><div class="row g-3">
        <div class="col-md-6"><label class="form-label">Name</label><input name="name" class="form-control" value="<?= e($u['name']) ?>" required></div>
        <div class="col-md-6"><label class="form-label">Mobile</label><input name="phone" class="form-control" value="<?= e($u['phone'] ?? '') ?>"></div>
        <div class="col-12"><label class="form-label">E-mail (login)</label><input class="form-control" value="<?= e($u['email']) ?>" disabled><div class="form-text">Ask an administrator to change your login e-mail.</div></div>
      </div></div>
      <div class="card-footer text-end"><button class="btn btn-primary" type="submit">Save</button></div>
    </form>
    <form class="card" method="post" action="<?= e(url('profile/password')) ?>" data-ajax data-reset autocomplete="off">
      <?= csrf_field() ?>
      <div class="card-header"><h6>Change password</h6></div>
      <div class="card-body"><div class="row g-3">
        <div class="col-12"><label class="form-label">Current password</label><input type="password" name="current_password" class="form-control" autocomplete="current-password" required></div>
        <div class="col-md-6"><label class="form-label">New password</label><input type="password" name="new_password" class="form-control" autocomplete="new-password" minlength="8" required></div>
        <div class="col-md-6"><label class="form-label">Confirm new password</label><input type="password" name="new_password_confirmation" class="form-control" autocomplete="new-password" required></div>
      </div><p class="form-text mb-0 mt-2">At least 8 characters with letters and numbers.</p></div>
      <div class="card-footer text-end"><button class="btn btn-primary" type="submit">Change password</button></div>
    </form>
  </div>
  <div class="col-lg-6">
    <div class="card mb-4"><div class="card-header"><h6>What you can do</h6></div><div class="card-body"><div class="d-flex flex-wrap gap-1"><?php foreach ($perms as $p): ?><span class="badge-soft tone-neutral"><?= e($p) ?></span><?php endforeach; ?></div></div></div>
    <div class="card"><div class="card-header"><h6>Your recent sign-ins</h6></div><div class="table-responsive"><table class="table table-sm">
      <thead><tr><th>When</th><th>IP</th><th>Result</th></tr></thead>
      <tbody><?php foreach ($logins as $l): ?><tr><td><?= e(fdatetime($l['created_at'])) ?></td><td><?= e($l['ip_address']) ?></td><td><?= $l['success'] ? '<span class="badge-soft tone-success">Success</span>' : '<span class="badge-soft tone-danger">Failed</span>' ?></td></tr><?php endforeach; ?></tbody>
    </table></div><div class="card-footer small text-body-secondary">If you see a sign-in you don’t recognise, change your password and tell your administrator.</div></div>
  </div>
</div>
