<?php /** @var array $ev @var ?array $imp */ ?>
<div class="modal-header"><h5 class="modal-title">Meta lead <?= e($ev['leadgen_id']) ?></h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>
<div class="modal-body">
  <dl class="dl-grid">
    <div><dt>Status</dt><dd><?= e($ev['status']) ?></dd></div>
    <div><dt>Received</dt><dd><?= e(fdatetime($ev['received_at'])) ?> (<?= e($ev['via']) ?>)</dd></div>
    <div><dt>Attempts</dt><dd><?= (int)$ev['attempts'] ?></dd></div>
    <div><dt>Processed</dt><dd><?= $ev['processed_at'] ? e(fdatetime($ev['processed_at'])) : '—' ?></dd></div>
    <div><dt>Page ID</dt><dd><?= e($ev['page_id'] ?: '—') ?></dd></div>
    <div><dt>Form ID</dt><dd><?= e($ev['form_id'] ?: '—') ?></dd></div>
    <div><dt>Ad ID</dt><dd><?= e($ev['ad_id'] ?: '—') ?></dd></div>
    <div><dt>Submitted on Meta</dt><dd><?= $ev['meta_created_at'] ? e(fdatetime($ev['meta_created_at'])) : '—' ?></dd></div>
  </dl>
  <?php if ($ev['last_error']): ?><div class="alert alert-danger small mt-3 mb-0"><strong>Last error:</strong> <?= e($ev['last_error']) ?></div><?php endif; ?>
  <?php if ($imp): ?>
    <h6 class="small-caps mt-4">Form answers received</h6>
    <ul class="small mb-0"><?php foreach (json_decode((string)$imp['field_data'], true) ?: [] as $f): ?><li><strong><?= e((string)($f['name'] ?? '')) ?>:</strong> <?= e(implode(', ', array_map('strval', (array)($f['values'] ?? [])))) ?></li><?php endforeach; ?></ul>
  <?php endif; ?>
  <?php if ($ev['payload']): ?><details class="mt-3 small"><summary>Webhook data from Meta</summary><pre class="mt-2 mb-0 text-break"><?= e((string)json_encode(json_decode((string)$ev['payload'], true), JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)) ?></pre></details><?php endif; ?>
</div>
