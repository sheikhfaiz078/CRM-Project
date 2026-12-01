<?php /** @var ?array $form @var string $formId @var array $rows @var array $questions @var array $defaults */
$crm = MetaLeads::CRM_FIELDS; ?>
<form method="post" action="<?= e(url('meta/mapping-save')) ?>" data-ajax>
  <?= csrf_field() ?><input type="hidden" name="form_id" value="<?= e($formId) ?>">
  <div class="modal-header"><h5 class="modal-title"><?= $form ? 'Field mapping: ' . e($form['name']) : 'Default field mapping (all forms)' ?></h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>
  <div class="modal-body">
    <p class="small text-body-secondary"><?= $form
        ? 'Choose where each answer of this form goes in the CRM. Questions left on “Use default” follow the default mapping; answers that are not mapped at all are added to the lead’s requirement, so nothing is lost.'
        : 'These apply to every form unless a form has its own mapping. Answers that are not mapped are added to the lead’s requirement.' ?></p>
    <div class="table-responsive"><table class="table align-middle mb-2">
      <thead><tr><th>Meta form field</th><th>CRM field</th></tr></thead>
      <tbody>
      <?php $i = 0; foreach ($rows as $field => $target): ?>
        <tr>
          <td><input type="hidden" name="meta_field[<?= $i ?>]" value="<?= e((string)$field) ?>"><code><?= e((string)$field) ?></code>
            <?php if (!empty($questions[$field])): ?><span class="cell-sub"><?= e((string)$questions[$field]) ?></span><?php endif; ?>
            <?php if ($form && !$target && isset($defaults[$field])): ?><span class="cell-sub">Default: <?= e($crm[$defaults[$field]] ?? $defaults[$field]) ?></span><?php endif; ?></td>
          <td><select name="crm_field[<?= $i ?>]" class="form-select form-select-sm" aria-label="CRM field for <?= e((string)$field) ?>"><?= options(['' => $form ? 'Use default' : 'Not mapped'] + $crm, (string)$target) ?></select></td>
        </tr>
      <?php $i++; endforeach; ?>
        <tr>
          <td><input name="meta_field[<?= $i ?>]" class="form-control form-control-sm" placeholder="Add a field name, e.g. gym_size" aria-label="New Meta field name"></td>
          <td><select name="crm_field[<?= $i ?>]" class="form-select form-select-sm" aria-label="CRM field for the new field"><?= options(['' => 'Choose'] + $crm, '') ?></select></td>
        </tr>
      </tbody>
    </table></div>
  </div>
  <div class="modal-footer"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button class="btn btn-primary" type="submit">Save mapping</button></div>
</form>
