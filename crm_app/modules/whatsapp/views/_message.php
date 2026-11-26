<?php
/** @var array $m whatsapp_messages row (+ sender) */
$out = $m['direction'] === 'out';
$src = ['automation' => 'Automation', 'bot' => 'Auto-reply', 'digest' => 'Daily summary', 'alert' => 'Team alert', 'test' => 'Test'][$m['source'] ?? ''] ?? null;
$ticks = ['sent' => 'fa-check', 'delivered' => 'fa-check-double', 'read' => 'fa-check-double is-read', 'failed' => 'fa-circle-exclamation is-failed', 'opened' => 'fa-arrow-up-right-from-square', 'queued' => 'fa-clock'][$m['status']] ?? 'fa-clock';
?>
<div class="wa-msg <?= $out ? 'out' : 'in' ?>" data-id="<?= (int)$m['id'] ?>">
  <?php include __DIR__ . '/_media.php'; ?>
  <div class="wa-msg-meta">
    <?php if ($src): ?><span class="wa-src"><?= e($src) ?></span> · <?php endif; ?>
    <?php if ($m['template_name']): ?><span title="Approved template"><i class="fa-regular fa-file-lines"></i> <?= e($m['template_name']) ?></span> · <?php endif; ?>
    <?php if ($out && !empty($m['sender'])): ?><?= e($m['sender']) ?> · <?php endif; ?>
    <?= e(date('d M, h:i A', strtotime($m['created_at']))) ?>
    <?php if ($out): ?> <i class="fa-solid <?= e($ticks) ?> wa-tick" data-status-for="<?= (int)$m['id'] ?>" title="<?= e(lists('wa_status')[$m['status']] ?? $m['status']) ?>"></i><?php endif; ?>
    <?php if ($m['error_message']): ?><div class="text-danger"><?= e($m['error_message']) ?></div><?php endif; ?>
  </div>
</div>
