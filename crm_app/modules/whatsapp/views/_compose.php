<?php
/**
 * WhatsApp dialog used by every WhatsApp button (leads, customers, quotations, orders, invoices, follow-ups).
 * Connected: sends from the business number (free text inside the 24-hour window, approved templates any time).
 * Not connected: opens WhatsApp Web / the phone app with a prepared message.
 * @var array $ctx @var array $templates @var ?string $category @var bool $cloud @var bool $inWindow @var string $waId
 * @var array $meta @var array $metaVars @var ?int $suggested @var bool $optedOut @var string $fromNumber
 */
$first = null;
foreach ($templates as $t) {
    if ($category && $t['category'] === $category) { $first = $t; break; }
}
$first = $first ?? ($templates[0] ?? null);
$mode = $cloud ? ($inWindow ? 'text' : ($meta ? 'template' : 'text')) : 'click';
?>
<form method="post" action="<?= e(url('whatsapp/send')) ?>" data-ajax data-popup id="waForm">
  <?= csrf_field() ?>
  <?php foreach (['lead_id', 'customer_id', 'quotation_id', 'order_id', 'followup_id'] as $k): if ($v = input_int($k)): ?><input type="hidden" name="<?= $k ?>" value="<?= (int)$v ?>"><?php endif; endforeach; ?>
  <input type="hidden" name="channel" value="<?= $cloud ? 'cloud_api' : 'click_to_chat' ?>" id="waChannel">
  <div class="modal-header">
    <div><h5 class="modal-title"><i class="fa-brands fa-whatsapp text-success"></i> WhatsApp message</h5>
      <small class="text-body-secondary">To <?= e($ctx['name']) ?> · +<?= e($waId) ?><?= $cloud && $fromNumber !== '' ? ' · from your business number ' . e($fromNumber) : '' ?></small></div>
    <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
  </div>
  <div class="modal-body">
    <?php if ($cloud): ?>
      <ul class="nav nav-pills-soft mb-3" role="tablist">
        <li class="nav-item"><button type="button" class="nav-link<?= $mode === 'text' ? ' active' : '' ?>" data-wa-pane="text"<?= $inWindow ? '' : ' disabled title="Available within 24 hours of the customer’s last message"' ?>><i class="fa-regular fa-comment"></i> Message</button></li>
        <li class="nav-item"><button type="button" class="nav-link<?= $mode === 'template' ? ' active' : '' ?>" data-wa-pane="template"<?= $meta ? '' : ' disabled' ?>><i class="fa-regular fa-file-lines"></i> Approved template</button></li>
      </ul>
      <div class="small mb-3 <?= $inWindow ? 'text-success' : 'text-body-secondary' ?>">
        <?php if ($inWindow): ?><i class="fa-regular fa-clock"></i> The customer wrote within the last 24 hours, so you can type any message.
        <?php else: ?><i class="fa-solid fa-lock"></i> The customer has not written in the last 24 hours. WhatsApp only allows approved templates until they reply.<?php endif; ?>
      </div>
      <?php if ($optedOut): ?><div class="alert alert-warning small"><i class="fa-solid fa-bell-slash"></i> This contact replied STOP to automatic messages. Only send if they asked you to contact them.</div><?php endif; ?>
    <?php endif; ?>

    <div data-pane="text"<?= $mode === 'template' ? ' hidden' : '' ?>>
      <label class="form-label">Quick text</label>
      <select class="form-select mb-3" id="waTpl" name="template_id">
        <option value="">Write my own message</option>
        <?php foreach ($templates as $t): ?><option value="<?= (int)$t['id'] ?>" data-body="<?= e($t['rendered']) ?>"<?= $first && $first['id'] === $t['id'] ? ' selected' : '' ?>><?= e(lists('wa_category')[$t['category']] ?? '') ?> · <?= e($t['name']) ?></option><?php endforeach; ?>
      </select>
      <label class="form-label">Message</label>
      <textarea name="body" class="form-control" rows="6" maxlength="4000" id="waBody"><?= e($first['rendered'] ?? '') ?></textarea>
      <div class="form-text">Placeholders are already filled in. Edit freely before sending.</div>
    </div>

    <?php if ($cloud && $meta): ?>
    <div data-pane="template"<?= $mode === 'template' ? '' : ' hidden' ?>>
      <label class="form-label">Approved template</label>
      <select class="form-select mb-2" id="waMetaTpl" name="meta_template_id"<?= $mode === 'template' ? '' : ' disabled' ?>>
        <?php foreach ($meta as $t): ?><option value="<?= (int)$t['id'] ?>"<?= (int)$t['id'] === $suggested ? ' selected' : '' ?>><?= e($t['name']) ?><?= isset(WaPresets::TEMPLATES[$t['name']]) ? ' · ' . e(WaPresets::TEMPLATES[$t['name']][3]) : '' ?></option><?php endforeach; ?>
      </select>
      <div class="row g-2" id="waMetaParams"></div>
      <label class="form-label mt-3 mb-1 small">Preview</label>
      <div class="wa-preview"><div class="wa-bubble" id="waMetaPreview"></div></div>
    </div>
    <?php endif; ?>

    <?php if (!$cloud): ?>
    <div class="alert alert-soft small mt-3 mb-0"><i class="fa-solid fa-circle-info"></i> WhatsApp opens in a new tab with this message, and you press Send there. Connect your WhatsApp Business number under WhatsApp → Setup to send directly from the CRM.</div>
    <?php endif; ?>
  </div>
  <div class="modal-footer">
    <?php if ($cloud): ?>
      <button type="submit" class="btn btn-link btn-sm me-auto text-body-secondary" data-wa-channel="click_to_chat" title="Opens WhatsApp Web with the text from the Message tab"><i class="fa-solid fa-arrow-up-right-from-square"></i> Open in WhatsApp Web</button>
      <button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button>
      <button type="submit" class="btn btn-success" data-wa-channel="cloud_api"<?= !$inWindow && !$meta ? ' disabled title="No approved template yet"' : '' ?>><i class="fa-solid fa-paper-plane"></i> Send on WhatsApp</button>
    <?php else: ?>
      <button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button>
      <button type="submit" class="btn btn-success" data-wa-channel="click_to_chat"><i class="fa-brands fa-whatsapp"></i> Open in WhatsApp</button>
    <?php endif; ?>
  </div>
</form>
<script data-inline>
(function () {
  var form = document.getElementById('waForm');
  var channel = document.getElementById('waChannel');
  var meta = <?= json_encode(array_map(fn($t) => ['id' => (int)$t['id'], 'body' => $t['body'], 'n' => (int)$t['param_count'], 'keys' => json_decode((string)$t['default_params'], true) ?: []], $meta), JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS) ?>;
  var vars = <?= json_encode($metaVars, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS) ?>;
  var labels = <?= json_encode(array_map(fn($v) => $v[0], WaPresets::VARS), JSON_HEX_TAG | JSON_HEX_AMP) ?>;
  var tplSel = document.getElementById('waMetaTpl'), box = document.getElementById('waMetaParams'), prev = document.getElementById('waMetaPreview');

  document.getElementById('waTpl').addEventListener('change', function () {
    var o = this.options[this.selectedIndex];
    if (o.dataset.body !== undefined) document.getElementById('waBody').value = o.dataset.body;
  });

  function current() { var id = tplSel ? parseInt(tplSel.value || '0', 10) : 0; return meta.filter(function (t) { return t.id === id; })[0]; }
  function preview() {
    var t = current(); if (!t || !prev) return;
    var vals = Array.prototype.map.call(box.querySelectorAll('input'), function (x) { return x.value; });
    prev.textContent = t.body.replace(/\{\{(\d+)\}\}/g, function (m, n) { return vals[n - 1] || m; });
  }
  function drawParams() {
    var t = current(); if (!t || !box) return;
    box.innerHTML = '';
    for (var i = 0; i < t.n; i++) {
      var key = t.keys[i] || '';
      box.insertAdjacentHTML('beforeend', '<div class="col-md-6"><label class="form-label small mb-1">{{' + (i + 1) + '}} ' + App.esc(labels[key] || 'Detail ' + (i + 1)) + '</label>' +
        '<input class="form-control form-control-sm" name="params[]" maxlength="200" value="' + App.esc(vars[key] || '') + '"></div>');
    }
    preview();
  }
  if (tplSel) { tplSel.addEventListener('change', drawParams); box.addEventListener('input', preview); drawParams(); }

  function show(pane) {
    form.querySelectorAll('[data-wa-pane]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-wa-pane') === pane); });
    form.querySelectorAll('[data-pane]').forEach(function (p) { p.hidden = p.getAttribute('data-pane') !== pane; });
    if (tplSel) tplSel.disabled = pane !== 'template';
  }
  form.querySelectorAll('[data-wa-pane]').forEach(function (b) { b.addEventListener('click', function () { show(b.getAttribute('data-wa-pane')); }); });
  // The clicked button decides the channel before the form submits (WhatsApp Web uses the Message text).
  form.querySelectorAll('[data-wa-channel]').forEach(function (b) {
    b.addEventListener('click', function () {
      channel.value = b.getAttribute('data-wa-channel');
      if (channel.value === 'click_to_chat' && tplSel) tplSel.disabled = true;
      if (channel.value === 'cloud_api' && tplSel) tplSel.disabled = !form.querySelector('[data-pane="template"]') || form.querySelector('[data-pane="template"]').hidden;
    });
  });
})();
</script>
