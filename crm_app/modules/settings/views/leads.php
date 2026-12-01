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
  </div>
  <h6 class="small-caps mt-4 mb-2">First call</h6>
  <div class="row g-3">
    <div class="col-md-4"><label class="form-label" for="slaH">First call must be made within (hours)</label>
      <input id="slaH" name="first_call_sla_hours" class="form-control" value="<?= e(setting('first_call_sla_hours', '24')) ?>" inputmode="numeric">
      <div class="form-text">Any recorded call attempt counts, even if the customer did not answer.</div></div>
    <div class="col-md-4"><label class="form-label" for="slaR">When a lead is given to someone else</label>
      <select id="slaR" name="sla_on_reassign" class="form-select"><?= options(['restart' => 'New owner gets a fresh deadline', 'keep' => 'Fresh deadline only if nobody has called yet'], setting('sla_on_reassign', 'restart')) ?></select></div>
    <div class="col-md-4"><label class="form-label d-block">Overdue alerts</label>
      <div class="form-check form-switch"><input class="form-check-input" type="checkbox" name="sla_alert_admins" value="1" id="slaA"<?= checked(setting('sla_alert_admins', '0')) ?>><label class="form-check-label" for="slaA">Also alert admins (global alerts)</label></div>
      <div class="form-text">The executive's team leader and manager are always alerted.</div></div>
  </div></div>
  <div class="card-footer text-end"><button class="btn btn-primary" type="submit">Save rules</button></div>
</form>

<form class="card mb-4" method="post" action="<?= e(url('settings/pool-save')) ?>" data-ajax>
  <?= csrf_field() ?>
  <div class="card-header"><h6>Lead distribution</h6><span class="sub">One round-robin for every source: website, QR, Facebook, Instagram, WhatsApp, import and API</span></div>
  <div class="table-responsive"><table class="table align-middle mb-0">
    <thead><tr><th>Person</th><th>Reports to</th><th class="text-center">Gets leads</th><th class="text-center">Paused</th><th>Daily limit</th><th class="num">Today</th></tr></thead>
    <tbody><?php foreach ($pool as $u): $uid = (int)$u['id']; ?><tr>
      <td data-label="Person"><?= e($u['name']) ?> <small class="text-body-secondary d-block"><?= e($u['role']) ?></small></td>
      <td data-label="Reports to" class="small"><?= e($u['manager'] ?? '—') ?></td>
      <td data-label="Gets leads" class="text-center"><input class="form-check-input" type="checkbox" name="pool[]" value="<?= $uid ?>"<?= checked($u['in_round_robin']) ?> aria-label="<?= e($u['name']) ?> receives leads"></td>
      <td data-label="Paused" class="text-center"><input class="form-check-input" type="checkbox" name="paused[]" value="<?= $uid ?>"<?= checked($u['lead_paused']) ?> aria-label="Pause <?= e($u['name']) ?>"></td>
      <td data-label="Daily limit"><input name="limit[<?= $uid ?>]" class="form-control form-control-sm input-narrow" value="<?= e((string)($u['daily_lead_limit'] ?? '')) ?>" inputmode="numeric" placeholder="No limit" aria-label="Daily lead limit for <?= e($u['name']) ?>"></td>
      <td data-label="Today" class="num"><?= num($u['today']) ?></td>
    </tr><?php endforeach; ?></tbody>
  </table></div>
  <div class="card-body border-top">
    <h6 class="small-caps mb-2">Send a source to one team</h6>
    <p class="small text-body-secondary mb-3">Leave on “Everyone” to share leads across all ticked people. Pick a team leader or manager to give that source only to the ticked people in their team.</p>
    <div class="row g-2">
      <?php foreach ($sources as $src): if (!(int)$src['is_active']) { continue; } ?>
      <div class="col-md-6 col-xl-4"><label class="form-label small mb-1" for="rt<?= (int)$src['id'] ?>"><?= e($src['name']) ?></label>
        <select id="rt<?= (int)$src['id'] ?>" name="route[<?= (int)$src['id'] ?>]" class="form-select form-select-sm"><option value="0">Everyone</option><?= options($heads, (string)setting('dist_pool_' . $src['id'], '0')) ?></select></div>
      <?php endforeach; ?>
    </div>
    <?php if ($counters): ?><p class="small text-body-secondary mt-3 mb-0">Last lead went to:
      <?= implode(' · ', array_map(fn($k, $c) => e(($k === 'all' ? 'Everyone' : ($heads[(int)substr($k, 5)] ?? $k)) . ': ' . ($c['last_name'] ?? '—') . ' (' . num($c['assigned']) . ' total)'), array_keys($counters), $counters)) ?></p><?php endif; ?>
  </div>
  <div class="card-footer text-end"><button class="btn btn-primary" type="submit">Save distribution</button></div>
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
