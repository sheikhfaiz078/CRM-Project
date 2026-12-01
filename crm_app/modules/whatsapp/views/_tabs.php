<?php
/** @var string $waTab @var array $cfg */
$tabMap = ['inbox' => ['whatsapp', 'Inbox', 'fa-regular fa-comments', 'whatsapp.use'],
    'automations' => ['whatsapp/automations', 'Automations', 'fa-solid fa-diagram-project', 'whatsapp.manage'],
    'alerts' => ['whatsapp/alerts', 'Team alerts', 'fa-regular fa-bell', 'whatsapp.use'],
    'templates' => ['whatsapp/templates', 'Templates', 'fa-regular fa-file-lines', 'whatsapp.manage'],
    'setup' => ['whatsapp/setup', 'Setup', 'fa-solid fa-plug', 'whatsapp.manage']];
$current = $waTab === 'automation_form' ? 'automations' : $waTab;
?>
<div class="page-head">
  <div>
    <h1 class="page-title"><i class="fa-brands fa-whatsapp text-success"></i> WhatsApp</h1>
    <p class="page-sub">
      <?php if ($cfg['enabled']): ?>
        <span class="status-light on"></span>Connected<?= !empty($cfg['display_phone']) ? ' · ' . e($cfg['display_phone']) : '' ?><?= !empty($cfg['verified_name']) ? ' · ' . e($cfg['verified_name']) : '' ?>
      <?php else: ?>
        <span class="status-light"></span>Not connected<?= Auth::can('whatsapp.manage') ? ' · <a href="' . e(url('whatsapp/setup')) . '">Connect your WhatsApp Business number</a>' : '' ?>
      <?php endif; ?>
    </p>
  </div>
</div>
<ul class="nav nav-tabs-line mb-4" role="tablist">
  <?php foreach ($tabMap as $k => [$route, $label, $icon, $perm]): if (!Auth::can($perm)) continue; ?>
    <li class="nav-item"><a class="nav-link<?= $current === $k ? ' active' : '' ?>" href="<?= e(url($route)) ?>"><i class="<?= e($icon) ?> me-1"></i><?= e($label) ?></a></li>
  <?php endforeach; ?>
</ul>
