<div class="card card-body text-center py-5 my-4 mx-auto" style="max-width:560px">
  <div class="empty-icon mx-auto mb-3"><i class="fa-solid <?= $code === 403 ? 'fa-lock' : ($code === 404 ? 'fa-compass' : 'fa-triangle-exclamation') ?>"></i></div>
  <p class="eyebrow mb-1">Error <?= (int)$code ?></p>
  <h1 class="page-title mb-2"><?= e($title) ?></h1>
  <p class="text-body-secondary"><?= e($message) ?></p>
  <div class="d-flex gap-2 justify-content-center mt-2">
    <a href="javascript:history.back()" class="btn btn-light">Go back</a>
    <a href="<?= e(url('dashboard')) ?>" class="btn btn-primary">Dashboard</a>
  </div>
</div>
