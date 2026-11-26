<?php include __DIR__ . '/_nav.php'; ?>
<div class="card mb-4">
  <div class="card-header"><h6>Database backups</h6><button class="btn btn-sm btn-primary" data-post="<?= e(url('settings/backup-create')) ?>" data-confirm="Create a full database backup now? Large databases can take a minute."><i class="fa-solid fa-database"></i> Create backup now</button></div>
  <?php if (!$files): ?><?= empty_state('No backups yet', 'Backups are compressed SQL files stored outside the public folder.', 'fa-solid fa-database') ?><?php else: ?>
  <ul class="list-rows"><?php foreach ($files as $f): ?><li><span class="avatar avatar-0"><i class="fa-solid fa-file-zipper"></i></span><div class="lr-main"><span class="lr-title"><?= e($f['name']) ?></span><span class="lr-sub"><?= e(date('d M Y, h:i A', $f['time'])) ?> · <?= e(number_format($f['size'] / 1024, 0)) ?> KB</span></div><a class="btn btn-sm btn-light" href="<?= e(url('settings/backup-download', ['file' => $f['name']])) ?>"><i class="fa-solid fa-download"></i> Download</a></li><?php endforeach; ?></ul>
  <?php endif; ?>
</div>
<div class="card"><div class="card-header"><h6>Recommended routine</h6></div><div class="card-body small">
  <ol class="mb-3">
    <li>Keep Hostinger’s automatic backups switched on (hPanel → Files → Backups).</li>
    <li>Download a backup from this page every week and store it off the server (e.g. company Google Drive).</li>
    <li>Also back up <code>public_html/uploads</code> (product images, logo) and <code>crm_app/storage/uploads</code> (private files) with the File Manager “Compress” option.</li>
  </ol>
  <p class="mb-1"><strong>Restore:</strong> hPanel → Databases → phpMyAdmin → select the CRM database → Import → choose the <code>.sql.gz</code> file → Go. The file drops and recreates every table, so restore into the CRM database only and only when you intend to replace its contents.</p>
  <p class="mb-0">Full step-by-step instructions are in <code>docs/BACKUP-RESTORE.md</code>.</p>
</div></div>
</div></div>
