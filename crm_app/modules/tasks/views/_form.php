<form method="post" action="<?= e(url('tasks/save')) ?>" data-ajax>
  <?= csrf_field() ?>
  <?php if (!empty($task['id'])): ?><input type="hidden" name="id" value="<?= (int)$task['id'] ?>"><?php endif; ?>
  <input type="hidden" name="related_type" value="<?= e($task['related_type']) ?>">
  <input type="hidden" name="related_id" value="<?= e($task['related_id'] ?? '') ?>">
  <div class="modal-header">
    <div><h5 class="modal-title"><?= empty($task['id']) ? 'New task' : 'Edit task' ?></h5><?php if ($related): ?><small class="text-body-secondary">For <?= e($related[0]) ?></small><?php endif; ?></div>
    <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
  </div>
  <div class="modal-body">
    <div class="mb-3"><label class="form-label">Title <span class="req">*</span></label><input name="title" class="form-control" required maxlength="200" value="<?= e($task['title'] ?? '') ?>" placeholder="e.g. Prepare 3D layout for FitZone"></div>
    <div class="mb-3"><label class="form-label">Details</label><textarea name="description" class="form-control" rows="3" maxlength="4000"><?= e($task['description'] ?? '') ?></textarea></div>
    <div class="row g-3">
      <div class="col-md-6"><label class="form-label">Due</label><input type="datetime-local" name="due_at" class="form-control" value="<?= e(!empty($task['due_at']) ? date('Y-m-d\TH:i', strtotime($task['due_at'])) : date('Y-m-d\TH:i', strtotime('tomorrow 17:00'))) ?>"></div>
      <div class="col-md-6"><label class="form-label">Priority</label><select name="priority" class="form-select"><?= options(lists('task_priority'), $task['priority']) ?></select></div>
      <div class="col-12"><label class="form-label">Assign to</label><select name="assigned_to" class="form-select"><?= options($users, $task['assigned_to']) ?></select></div>
    </div>
  </div>
  <div class="modal-footer">
    <button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button>
    <button type="submit" class="btn btn-primary">Save task</button>
  </div>
</form>
