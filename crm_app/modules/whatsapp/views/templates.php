<?php
/** @var array $rows @var array $missing */
include __DIR__ . '/_tabs.php';
$tone = ['APPROVED' => 'success', 'PENDING' => 'warning', 'IN_APPEAL' => 'warning', 'REJECTED' => 'danger', 'PAUSED' => 'danger', 'DISABLED' => 'danger', 'DRAFT' => 'muted'];
$label = ['APPROVED' => 'Approved', 'PENDING' => 'Waiting for Meta', 'IN_APPEAL' => 'In appeal', 'REJECTED' => 'Rejected', 'PAUSED' => 'Paused by Meta', 'DISABLED' => 'Disabled by Meta', 'DRAFT' => 'Not submitted'];
$connected = $cfg['enabled'] && !empty($cfg['waba_id']);
?>
<div class="d-flex justify-content-between align-items-start flex-wrap gap-3 mb-4">
  <p class="text-body-secondary mb-0 wa-intro">WhatsApp only lets a business start a conversation (automations, reminders, team alerts) with a template that Meta has approved. Replies within 24 hours of the customer’s last message can be free text.</p>
  <div class="d-flex gap-2 flex-wrap">
    <button class="btn btn-light" data-post="<?= e(url('whatsapp/templates-sync')) ?>"<?= $connected ? '' : ' disabled' ?>><i class="fa-solid fa-rotate"></i> Sync from Meta</button>
    <?php if ($missing): ?><button class="btn btn-light" data-post="<?= e(url('whatsapp/templates-recommended')) ?>" data-confirm="Submit <?= count($missing) ?> ready-made templates (welcome, follow-ups, reminders, quotation, order, payment and team alerts) to Meta for approval?" data-confirm-text="Submit"<?= $connected ? '' : ' disabled' ?>><i class="fa-solid fa-wand-magic-sparkles"></i> Submit ready-made templates (<?= count($missing) ?>)</button><?php endif; ?>
    <button class="btn btn-primary" data-modal="<?= e(url('whatsapp/template-form')) ?>" data-modal-size="lg"<?= $connected ? '' : ' disabled' ?>><i class="fa-solid fa-plus"></i> New template</button>
  </div>
</div>
<?php if (!$connected): ?>
  <div class="alert alert-soft small"><i class="fa-solid fa-circle-info"></i> Connect WhatsApp under <a href="<?= e(url('whatsapp/setup')) ?>">Setup</a> first. Templates are created in your WhatsApp Business Account.</div>
<?php endif; ?>
<div class="card">
  <?php if (!$rows): ?>
    <?= empty_state('No templates yet', 'Submit the ready-made set: 14 templates written for gym equipment sales, each already mapped to CRM data. Meta usually approves them within minutes.', 'fa-regular fa-file-lines') ?>
  <?php else: ?>
  <div class="table-responsive"><table class="table table-stack align-middle mb-0">
    <thead><tr><th>Template</th><th>Message</th><th>Category</th><th>Status</th><th class="col-actions"></th></tr></thead>
    <tbody>
    <?php foreach ($rows as $t): ?>
      <tr>
        <td data-label="Template"><strong><?= e($t['name']) ?></strong><div class="small text-body-secondary"><?= e($t['language']) ?><?= isset(WaPresets::TEMPLATES[$t['name']]) ? ' · ' . e(WaPresets::TEMPLATES[$t['name']][3]) : '' ?></div></td>
        <td data-label="Message" class="small wa-tpl-body"><?= e(str_limit($t['body'], 220)) ?></td>
        <td data-label="Category"><?= e(ucfirst(strtolower($t['category']))) ?></td>
        <td data-label="Status"><span class="badge-soft tone-<?= e($tone[$t['status']] ?? 'neutral') ?>"><?= e($label[$t['status']] ?? $t['status']) ?></span>
          <?php if ($t['rejected_reason']): ?><div class="small text-danger mt-1"><?= e($t['rejected_reason']) ?></div><?php endif; ?></td>
        <td class="col-actions"><button class="icon-btn danger" data-post="<?= e(url('whatsapp/template-delete')) ?>" data-params='<?= e(json_encode(['id' => $t['id']])) ?>' data-confirm="Delete “<?= e($t['name']) ?>” from Meta and the CRM? Automations using it will stop sending this step." data-danger title="Delete"><i class="fa-solid fa-trash"></i></button></td>
      </tr>
    <?php endforeach; ?>
    </tbody>
  </table></div>
  <?php endif; ?>
</div>
