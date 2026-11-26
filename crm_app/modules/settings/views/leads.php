<?php include __DIR__ . '/_nav.php'; $s = fn($k) => setting($k, ''); ?>
<form class="card mb-4" method="post" action="<?= e(url('settings/save')) ?>" data-ajax>
  <?= csrf_field() ?><input type="hidden" name="section" value="leads">
  <div class="card-header"><h6>Lead rules</h6></div>
  <div class="card-body"><div class="row g-3">
    <div class="col-md-6"><label class="form-label">Duplicate handling (same mobile or e-mail)</label>
      <select name="duplicate_mode" class="form-select"><?= options(['warn' => 'Warn and let the user decide (flagged for review)', 'flag' => 'Allow, but always flag for review', 'block' => 'Block – never create duplicates'], $s('duplicate_mode')) ?></select>
      <div class="form-text">Imports and web forms never block silently: they skip or flag according to this rule.</div></div>
    <div class="col-md-6"><label class="form-label">New lead assignment</label>
      <select name="assignment_mode" class="form-select"><?= options(['manual' => 'Manual (by a manager)', 'round_robin' => 'Automatic round-robin across the pool below'], $s('assignment_mode')) ?></select></div>
    <div class="col-md-6"><label class="form-label">Sign-out after inactivity (minutes)</label><input name="session_timeout_min" class="form-control" value="<?= e($s('session_timeout_min')) ?>" inputmode="numeric"></div>
  </div></div>
  <div class="card-footer text-end"><button class="btn btn-primary" type="submit">Save rules</button></div>
</form>

<form class="card mb-4" method="post" action="<?= e(url('settings/pool-save')) ?>" data-ajax>
  <?= csrf_field() ?>
  <div class="card-header"><h6>Round-robin pool</h6><span class="sub">Leads are distributed in turn to the people ticked here</span></div>
  <div class="card-body"><div class="row g-2">
    <?php foreach ($pool as $u): ?><div class="col-md-4"><div class="form-check"><input class="form-check-input" type="checkbox" name="pool[]" value="<?= (int)$u['id'] ?>" id="pool<?= (int)$u['id'] ?>"<?= checked($u['in_round_robin']) ?>><label class="form-check-label" for="pool<?= (int)$u['id'] ?>"><?= e($u['name']) ?> <small class="text-body-secondary">· <?= e($u['role']) ?></small></label></div></div><?php endforeach; ?>
  </div></div>
  <div class="card-footer text-end"><button class="btn btn-primary" type="submit">Save pool</button></div>
</form>

<div class="row g-4">
  <div class="col-xl-6">
    <div class="card h-100">
      <div class="card-header"><h6>Lead sources</h6></div>
      <ul class="list-rows">
        <?php foreach ($sources as $src): ?>
        <li><form class="d-flex gap-2 w-100 align-items-center" method="post" action="<?= e(url('settings/source-save')) ?>" data-ajax>
          <?= csrf_field() ?><input type="hidden" name="id" value="<?= (int)$src['id'] ?>">
          <input name="name" class="form-control form-control-sm" value="<?= e($src['name']) ?>" aria-label="Source name">
          <input name="sort_order" class="form-control form-control-sm" style="max-width:64px" value="<?= (int)$src['sort_order'] ?>" aria-label="Order">
          <label class="form-check d-flex align-items-center gap-1 mb-0 small"><input type="checkbox" class="form-check-input mt-0" name="is_active" value="1"<?= checked($src['is_active']) ?>> On</label>
          <span class="small text-body-secondary text-nowrap"><?= num($src['used']) ?></span>
          <button class="icon-btn" type="submit" title="Save"><i class="fa-solid fa-check"></i></button>
        </form></li>
        <?php endforeach; ?>
        <li><form class="d-flex gap-2 w-100" method="post" action="<?= e(url('settings/source-save')) ?>" data-ajax><?= csrf_field() ?><input type="hidden" name="is_active" value="1"><input name="name" class="form-control form-control-sm" placeholder="New source" required><button class="btn btn-sm btn-primary" type="submit">Add</button></form></li>
      </ul>
    </div>
  </div>
  <div class="col-xl-6">
    <div class="card h-100">
      <div class="card-header"><h6>Lost reasons</h6></div>
      <ul class="list-rows">
        <?php foreach ($reasons as $r): ?>
        <li><form class="d-flex gap-2 w-100 align-items-center" method="post" action="<?= e(url('settings/reason-save')) ?>" data-ajax>
          <?= csrf_field() ?><input type="hidden" name="id" value="<?= (int)$r['id'] ?>">
          <input name="name" class="form-control form-control-sm" value="<?= e($r['name']) ?>" aria-label="Reason">
          <input name="sort_order" class="form-control form-control-sm" style="max-width:64px" value="<?= (int)$r['sort_order'] ?>" aria-label="Order">
          <label class="form-check d-flex align-items-center gap-1 mb-0 small"><input type="checkbox" class="form-check-input mt-0" name="is_active" value="1"<?= checked($r['is_active']) ?>> On</label>
          <span class="small text-body-secondary"><?= num($r['used']) ?></span>
          <button class="icon-btn" type="submit" title="Save"><i class="fa-solid fa-check"></i></button>
        </form></li>
        <?php endforeach; ?>
        <li><form class="d-flex gap-2 w-100" method="post" action="<?= e(url('settings/reason-save')) ?>" data-ajax><?= csrf_field() ?><input type="hidden" name="is_active" value="1"><input name="name" class="form-control form-control-sm" placeholder="New lost reason" required><button class="btn btn-sm btn-primary" type="submit">Add</button></form></li>
      </ul>
    </div>
  </div>
  <div class="col-12">
    <div class="card">
      <div class="card-header"><h6>Pipeline stages</h6><span class="sub">Rename or recolour stages. The stage rules (Won needs conversion, Lost needs a reason) stay in place.</span></div>
      <div class="table-responsive"><table class="table align-middle">
        <thead><tr><th>Stage</th><th>Colour</th><th class="num">Leads</th><th>Rule</th><th></th></tr></thead>
        <tbody><?php foreach ($statuses as $st): ?><tr>
          <td colspan="2"><form class="d-flex gap-2 align-items-center" method="post" action="<?= e(url('settings/status-save')) ?>" data-ajax id="st<?= (int)$st['id'] ?>"><?= csrf_field() ?><input type="hidden" name="id" value="<?= (int)$st['id'] ?>"><input name="name" class="form-control form-control-sm" value="<?= e($st['name']) ?>" aria-label="Stage name"><input type="color" name="color" class="form-control form-control-color form-control-sm" value="<?= e($st['color']) ?>" aria-label="Colour"></form></td>
          <td class="num"><?= num($st['used']) ?></td>
          <td class="small text-body-secondary"><?= $st['is_won'] ? 'Requires customer conversion' : ($st['is_lost'] ? 'Requires lost reason' : '') ?></td>
          <td class="col-actions"><button class="icon-btn" type="submit" form="st<?= (int)$st['id'] ?>" title="Save"><i class="fa-solid fa-check"></i></button></td>
        </tr><?php endforeach; ?></tbody>
      </table></div>
    </div>
  </div>
</div>
</div></div>
