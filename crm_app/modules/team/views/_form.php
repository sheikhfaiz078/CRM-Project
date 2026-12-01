<form method="post" action="<?= e(url('team/save')) ?>" data-ajax autocomplete="off">
  <?= csrf_field() ?><?php if (!empty($u['id'])): ?><input type="hidden" name="id" value="<?= (int)$u['id'] ?>"><?php endif; ?>
  <div class="modal-header"><div><h5 class="modal-title"><?= empty($u['id']) ? 'Add user' : 'Edit ' . e($u['name']) ?></h5><?php if (!empty($u['employee_code'])): ?><small class="text-body-secondary">Employee ID <?= e($u['employee_code']) ?></small><?php endif; ?></div><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>
  <div class="modal-body">
    <div class="row g-3">
      <div class="col-md-6"><label class="form-label">Full name <span class="req">*</span></label><input name="name" class="form-control" value="<?= e($u['name'] ?? '') ?>" required maxlength="120"></div>
      <div class="col-md-6"><label class="form-label">Email (login) <span class="req">*</span></label><input name="email" type="email" class="form-control" value="<?= e($u['email'] ?? '') ?>" required maxlength="150" autocomplete="off"></div>
      <div class="col-md-4"><label class="form-label">Mobile</label><input name="phone" class="form-control" value="<?= e($u['phone'] ?? '') ?>" maxlength="20"></div>
      <div class="col-md-4"><label class="form-label">Role <span class="req">*</span></label><select name="role_id" class="form-select" required><?= options($roles, $u['role_id'] ?? 4) ?></select></div>
      <div class="col-md-4"><label class="form-label">Reports to</label><select name="reports_to" class="form-select"><?= options($managers, $u['reports_to'] ?? '', 'None') ?></select></div>
      <div class="col-md-4"><label class="form-label">Designation</label><input name="designation" class="form-control" value="<?= e($u['designation'] ?? '') ?>" maxlength="80" placeholder="e.g. Sales Executive"></div>
      <div class="col-md-4"><label class="form-label">Department</label><input name="department" class="form-control" value="<?= e($u['department'] ?? '') ?>" maxlength="80" placeholder="e.g. Sales"></div>
      <div class="col-md-4"><label class="form-label">Joining date</label><input type="date" name="joining_date" class="form-control" value="<?= e($u['joining_date'] ?? '') ?>"></div>
      <div class="col-12"><label class="form-label">Territory</label><input name="territory" class="form-control" value="<?= e($u['territory'] ?? '') ?>" maxlength="200" placeholder="Regions or cities covered, e.g. Pune, Nashik"></div>
      <div class="col-md-6"><label class="form-label"><?= empty($u['id']) ? 'Password <span class="req">*</span>' : 'New password <span class="text-body-secondary">(leave empty to keep)</span>' ?></label>
        <div class="password-field"><input type="password" name="password" class="form-control" autocomplete="new-password" minlength="8"<?= empty($u['id']) ? ' required' : '' ?>><button type="button" data-toggle-password aria-label="Show password"><i class="fa-regular fa-eye"></i></button></div>
        <div class="form-text">At least 8 characters with letters and numbers. Share it securely; the user can change it in My profile.</div></div>
      <div class="col-md-6 d-flex flex-column justify-content-end gap-2">
        <div class="form-check form-switch"><input class="form-check-input" type="checkbox" name="is_active" value="1" id="uAct"<?= checked($u['is_active'] ?? 1) ?>><label class="form-check-label" for="uAct">Account active</label></div>
        <div class="form-check form-switch"><input class="form-check-input" type="checkbox" name="in_round_robin" value="1" id="uRR"<?= checked($u['in_round_robin'] ?? 0) ?>><label class="form-check-label" for="uRR">Receives leads by round-robin</label></div>
      </div>
    </div>
  </div>
  <div class="modal-footer"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button type="submit" class="btn btn-primary">Save user</button></div>
</form>
