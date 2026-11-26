<?php /** @var array $messages @var string $composeUrl */ ?>
<div class="card-body">
  <div class="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
    <div class="small text-body-secondary">
      <?php if (WhatsApp::cloudReady()): ?>
        <span class="status-light on"></span>WhatsApp Business API connected – delivery status is confirmed by the provider.
      <?php else: ?>
        <span class="status-light"></span>Click-to-chat mode: messages open in WhatsApp; the CRM cannot confirm they were sent.
      <?php endif; ?>
    </div>
    <?php if (Auth::can('whatsapp.use')): ?><button class="btn btn-sm btn-whatsapp" data-modal="<?= e($composeUrl) ?>"><i class="fa-brands fa-whatsapp"></i> New message</button><?php endif; ?>
  </div>
  <?php if (!$messages): ?>
    <?= empty_state('No WhatsApp messages yet', 'Use a template to send a quotation, reminder or follow-up.', 'fa-brands fa-whatsapp') ?>
  <?php else: ?>
  <div class="wa-preview d-flex flex-column gap-3">
    <?php foreach ($messages as $m): ?>
      <div>
        <?php include APP_ROOT . '/modules/whatsapp/views/_media.php'; ?>
        <div class="small text-body-secondary mt-1"><?= badge('wa_status', $m['status']) ?> · <?= e($m['sender'] ?? 'System') ?> · <?= e(fdatetime($m['created_at'])) ?><?= $m['error_message'] ? ' · <span class="text-danger">' . e($m['error_message']) . '</span>' : '' ?></div>
      </div>
    <?php endforeach; ?>
  </div>
  <?php endif; ?>
</div>
