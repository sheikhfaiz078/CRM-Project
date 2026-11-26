<form method="post" action="<?= e(url('whatsapp/template-save')) ?>" data-ajax id="waTplForm">
  <?= csrf_field() ?>
  <div class="modal-header">
    <div><h5 class="modal-title">New WhatsApp template</h5><small class="text-body-secondary">Submitted to Meta for approval. Usually approved within minutes, sometimes up to 24 hours.</small></div>
    <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
  </div>
  <div class="modal-body">
    <div class="row g-3">
      <div class="col-md-6"><label class="form-label">Name <span class="req">*</span></label><input name="name" class="form-control" required maxlength="250" pattern="[a-z0-9_]+" placeholder="diwali_offer_2026"><div class="form-text">Lowercase letters, numbers and _ only.</div></div>
      <div class="col-md-3"><label class="form-label">Category</label><select name="category" class="form-select"><option value="UTILITY">Utility (updates, reminders)</option><option value="MARKETING">Marketing (offers, follow-ups)</option></select></div>
      <div class="col-md-3"><label class="form-label">Language</label><select name="language" class="form-select"><?= options(['en' => 'English', 'hi' => 'Hindi', 'mr' => 'Marathi', 'gu' => 'Gujarati', 'ta' => 'Tamil', 'te' => 'Telugu', 'kn' => 'Kannada', 'bn' => 'Bengali'], 'en') ?></select></div>
      <div class="col-12"><label class="form-label">Message <span class="req">*</span></label>
        <textarea name="body" class="form-control" rows="5" maxlength="1024" required id="waTplBody" placeholder="Hi {{1}}, our Diwali offer on treadmills ends this Sunday. Reply YES and {{2}} will share the best price."></textarea>
        <div class="form-text">Use {{1}}, {{2}}… for details that change per customer. Rules from Meta: don’t start or end the message with a variable, and don’t put two variables side by side.</div></div>
      <div class="col-12" id="waTplVars"></div>
      <div class="col-12"><label class="form-label">Footer <small class="text-body-secondary">(optional, 60 characters)</small></label><input name="footer" class="form-control" maxlength="60" placeholder="Reply STOP to unsubscribe"></div>
    </div>
  </div>
  <div class="modal-footer"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button type="submit" class="btn btn-primary"><i class="fa-solid fa-paper-plane"></i> Submit to Meta</button></div>
</form>
<script data-inline>
(function () {
  var vars = <?= json_encode(array_map(fn($v) => $v[0], WaPresets::VARS), JSON_HEX_TAG | JSON_HEX_AMP) ?>;
  var body = document.getElementById('waTplBody'), box = document.getElementById('waTplVars');
  function draw() {
    var m = body.value.match(/\{\{(\d+)\}\}/g) || [], n = 0;
    m.forEach(function (x) { n = Math.max(n, parseInt(x.replace(/\D/g, ''), 10)); });
    var keep = Array.prototype.map.call(box.querySelectorAll('select'), function (s) { return s.value; });
    var html = n ? '<label class="form-label">Fill each variable from the CRM with</label><div class="row g-2">' : '';
    for (var i = 0; i < n; i++) {
      html += '<div class="col-md-4"><div class="input-group input-group-sm"><span class="input-group-text">{{' + (i + 1) + '}}</span><select name="params[]" class="form-select">';
      Object.keys(vars).forEach(function (k) { html += '<option value="' + k + '"' + (keep[i] === k ? ' selected' : '') + '>' + App.esc(vars[k]) + '</option>'; });
      html += '</select></div></div>';
    }
    box.innerHTML = html + (n ? '</div>' : '');
  }
  body.addEventListener('input', draw);
})();
</script>
