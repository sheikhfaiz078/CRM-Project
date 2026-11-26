<?php /** @var string $entityType @var int $entityId @var array $attachments @var bool $canUpload */ ?>
<?php if ($canUpload): ?>
<form method="post" action="<?= e(url('attachments/upload')) ?>" enctype="multipart/form-data" data-ajax class="d-flex gap-2 flex-wrap align-items-end mb-4">
  <?= csrf_field() ?>
  <input type="hidden" name="entity_type" value="<?= e($entityType) ?>">
  <input type="hidden" name="entity_id" value="<?= (int)$entityId ?>">
  <div class="flex-grow-1">
    <label class="form-label">Add a file</label>
    <input type="file" name="file" class="form-control form-control-sm" required accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip">
    <div class="form-text">PDF, images, Word, Excel, CSV, TXT or ZIP · max <?= (int)config('upload_max_mb', 8) ?> MB. Files are stored privately.</div>
  </div>
  <button class="btn btn-sm btn-primary" type="submit"><i class="fa-solid fa-upload"></i> Upload</button>
</form>
<?php endif; ?>
<?php if (!$attachments): ?>
  <?= empty_state('No files yet', 'Floor plans, site photos, purchase orders and proposals can be stored here.', 'fa-solid fa-paperclip') ?>
<?php else: ?>
<ul class="list-rows border rounded-3">
  <?php foreach ($attachments as $a): ?>
  <li>
    <span class="avatar avatar-0"><i class="fa-regular <?= str_contains($a['mime_type'], 'pdf') ? 'fa-file-pdf' : (str_starts_with($a['mime_type'], 'image/') ? 'fa-file-image' : (str_contains($a['mime_type'], 'sheet') || str_contains($a['mime_type'], 'excel') || str_contains($a['mime_type'], 'csv') ? 'fa-file-excel' : 'fa-file')) ?>"></i></span>
    <div class="lr-main"><a class="lr-title" href="<?= e(url('attachments/download', ['id' => $a['id']])) ?>"><?= e($a['original_name']) ?></a><span class="lr-sub"><?= e(number_format($a['file_size'] / 1024, 0)) ?> KB · <?= e($a['uploader'] ?? '') ?> · <?= e(fdatetime($a['created_at'])) ?></span></div>
    <a class="icon-btn" href="<?= e(url('attachments/download', ['id' => $a['id']])) ?>" title="Download"><i class="fa-solid fa-download"></i></a>
    <?php if ($canUpload): ?><button class="icon-btn danger" data-post="<?= e(url('attachments/delete')) ?>" data-params='<?= e(json_encode(['id' => $a['id']])) ?>' data-confirm="Delete this file permanently?" data-danger title="Delete"><i class="fa-solid fa-trash"></i></button><?php endif; ?>
  </li>
  <?php endforeach; ?>
</ul>
<?php endif; ?>
