<div class="page-head">
  <div><div class="crumbs"><a href="<?= e(url('notifications')) ?>">Notifications</a><i class="fa-solid fa-chevron-right"></i>Preferences</div>
  <h1 class="page-title">Notification preferences</h1><p class="page-sub">Choose which alerts you see in the CRM and which are also e-mailed to <?= e(Auth::user()['email']) ?>.</p></div>
</div>
<form class="card" method="post" action="<?= e(url('notifications/preferences-save')) ?>" data-ajax style="max-width:760px">
  <?= csrf_field() ?>
  <div class="table-responsive">
    <table class="table align-middle">
      <thead><tr><th>Alert</th><th class="text-center">In the CRM</th><th class="text-center">E-mail</th></tr></thead>
      <tbody>
      <?php foreach (lists('notification_types') as $type => $label):
          $p = $prefs[$type] ?? ['in_app' => 1, 'email' => 0]; ?>
        <tr>
          <td><strong class="text-ink"><?= e($label) ?></strong></td>
          <td class="text-center"><input class="form-check-input" type="checkbox" name="in_app[<?= e($type) ?>]" value="1"<?= checked($p['in_app']) ?> aria-label="<?= e($label) ?> in CRM"></td>
          <td class="text-center"><input class="form-check-input" type="checkbox" name="email[<?= e($type) ?>]" value="1"<?= checked($p['email']) ?> aria-label="<?= e($label) ?> by e-mail"></td>
        </tr>
      <?php endforeach; ?>
      </tbody>
    </table>
  </div>
  <div class="card-footer d-flex justify-content-between align-items-center">
    <span class="small text-body-secondary">E-mail delivery requires the mail settings configured by your administrator.</span>
    <button class="btn btn-primary" type="submit">Save preferences</button>
  </div>
</form>
