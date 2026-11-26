<?php include __DIR__ . '/_nav.php'; ?>
<div class="card mb-4">
  <div class="card-header"><h6>WhatsApp message templates</h6><span class="sub">Placeholders: {name} {company} {agent} {quote_no} {amount} {valid_until} {link} {order_no} {order_status}</span></div>
  <div class="table-responsive"><table class="table align-middle">
    <thead><tr><th>Template</th><th>Category</th><th>Message</th><th>Cloud API template</th><th>Status</th><th></th></tr></thead>
    <tbody><?php foreach ($rows as $t): ?><tr>
      <td><strong><?= e($t['name']) ?></strong></td><td><?= e(lists('wa_category')[$t['category']]) ?></td><td class="small" style="max-width:420px"><?= e(str_limit($t['body'], 160)) ?></td>
      <td class="small"><?= e($t['provider_template_name'] ?: '—') ?></td><td><?= badge('active', (string)$t['is_active']) ?></td>
      <td class="col-actions"><button class="icon-btn" onclick='tplEdit(<?= e(json_encode($t)) ?>)' title="Edit"><i class="fa-solid fa-pen"></i></button><button class="icon-btn danger" data-post="<?= e(url('settings/template-delete')) ?>" data-params='<?= e(json_encode(['id' => $t['id']])) ?>' data-confirm="Delete this template?" data-danger title="Delete"><i class="fa-solid fa-trash"></i></button></td>
    </tr><?php endforeach; ?></tbody>
  </table></div>
</div>
<form class="card" method="post" action="<?= e(url('settings/template-save')) ?>" data-ajax id="tplForm">
  <?= csrf_field() ?><input type="hidden" name="id" value="">
  <div class="card-header"><h6 id="tplTitle">Add template</h6></div>
  <div class="card-body"><div class="row g-3">
    <div class="col-md-5"><label class="form-label">Name</label><input name="name" class="form-control" required maxlength="100"></div>
    <div class="col-md-3"><label class="form-label">Category</label><select name="category" class="form-select"><?= options(lists('wa_category')) ?></select></div>
    <div class="col-md-4"><label class="form-label">Approved Cloud API template name</label><input name="provider_template_name" class="form-control" maxlength="100" placeholder="Only for the Business API"></div>
    <div class="col-12"><label class="form-label">Message</label><textarea name="body" class="form-control" rows="4" required maxlength="4000"></textarea></div>
    <div class="col-md-3"><label class="form-label">Language code</label><input name="language_code" class="form-control" value="en"></div>
    <div class="col-md-3 d-flex align-items-end"><div class="form-check"><input class="form-check-input" type="checkbox" name="is_active" value="1" id="tplAct" checked><label class="form-check-label" for="tplAct">Active</label></div></div>
  </div><p class="small text-body-secondary mt-3 mb-0">Outside the 24-hour customer-service window, the WhatsApp Business API only delivers templates approved by Meta. Click-to-chat messages have no such restriction.</p></div>
  <div class="card-footer d-flex justify-content-end gap-2"><button class="btn btn-light" type="reset" onclick="document.getElementById('tplTitle').textContent='Add template'">Clear</button><button class="btn btn-primary" type="submit">Save template</button></div>
</form>
<script>function tplEdit(t) { var f = document.getElementById('tplForm'); ['id', 'name', 'category', 'provider_template_name', 'body', 'language_code'].forEach(function (k) { f[k].value = t[k] || ''; }); f.is_active.checked = t.is_active == 1; document.getElementById('tplTitle').textContent = 'Edit ' + t.name; f.scrollIntoView({ behavior: 'smooth' }); }</script>
</div></div>
