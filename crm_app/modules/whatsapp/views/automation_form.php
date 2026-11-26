<?php
/** @var array $a @var array $cond @var array $steps @var array $templates @var array $sources @var array $statuses */
include __DIR__ . '/_tabs.php';
$checks = function (string $name, array $items, array $selected): string {
    $html = '<div class="wa-checks">';
    foreach ($items as $k => $label) {
        $id = 'c_' . $name . '_' . preg_replace('/\W/', '', (string)$k);
        $html .= '<label class="form-check" for="' . e($id) . '"><input class="form-check-input" type="checkbox" name="' . e($name) . '[]" value="' . e((string)$k) . '" id="' . e($id) . '"'
            . (in_array((string)$k, array_map('strval', $selected), true) ? ' checked' : '') . '> ' . e($label) . '</label>';
    }
    return $html . '</div>';
};
$stepData = array_map(fn($s) => ['delay_value' => (int)$s['delay_value'], 'delay_unit' => $s['delay_unit'], 'action' => $s['action'], 'recipient' => $s['recipient'],
    'template_id' => $s['template_id'] ? (int)$s['template_id'] : null, 'params' => json_decode((string)$s['params'], true) ?: [], 'message' => (string)$s['message']], $steps);
$tplData = array_map(fn($t) => ['id' => (int)$t['id'], 'name' => $t['name'], 'status' => $t['status'], 'body' => $t['body'], 'n' => (int)$t['param_count'],
    'defaults' => json_decode((string)$t['default_params'], true) ?: []], $templates);
?>
<form method="post" action="<?= e(url('whatsapp/automation-save')) ?>" data-ajax id="waAutoForm" novalidate>
  <?= csrf_field() ?><input type="hidden" name="id" value="<?= e((string)($a['id'] ?? '')) ?>">
  <div class="row g-4">
    <div class="col-lg-8">
      <div class="card mb-4">
        <div class="card-header"><h6>1. When should it start?</h6></div>
        <div class="card-body">
          <div class="mb-3"><label class="form-label">Name <span class="req">*</span></label><input name="name" class="form-control" maxlength="120" required value="<?= e($a['name']) ?>" placeholder="e.g. New lead welcome sequence"></div>
          <div class="mb-3"><label class="form-label">Starts when <span class="req">*</span></label>
            <select name="trigger_event" class="form-select" id="waTrigger"><?= options(WaAutomation::TRIGGERS, $a['trigger_event']) ?></select></div>
          <div data-cond="lead_created">
            <label class="form-label">Only for these lead sources <small class="text-body-secondary">(none ticked = every source)</small></label>
            <?= $checks('cond_sources', $sources, $cond['sources'] ?? []) ?>
            <div class="form-check form-switch mt-2"><input class="form-check-input" type="checkbox" name="cond_include_imported" value="1" id="condImported"<?= checked(!empty($cond['include_imported'])) ?>><label class="form-check-label" for="condImported">Also for leads added by file import</label></div>
            <div class="form-text">Off by default, so importing an old list never messages everyone at once.</div>
          </div>
          <div data-cond="lead_status_changed">
            <label class="form-label">Lead moves to <span class="req">*</span></label>
            <?= $checks('cond_status_ids', $statuses, $cond['status_ids'] ?? []) ?>
            <div class="form-text">The sequence stops by itself if the lead later moves to another status.</div>
          </div>
          <div data-cond="followup_scheduled followup_upcoming">
            <label class="form-label">Follow-up types <small class="text-body-secondary">(none ticked = all)</small></label>
            <?= $checks('cond_followup_types', lists('followup_type'), $cond['followup_types'] ?? []) ?>
            <div class="form-text" data-cond="followup_upcoming">Reminders stop automatically if the follow-up is completed, cancelled or rescheduled (the new time gets its own reminder).</div>
          </div>
          <div data-cond="order_status_changed">
            <label class="form-label">Order moves to <small class="text-body-secondary">(none ticked = any change)</small></label>
            <?= $checks('cond_order_statuses', array_diff_key(lists('order_status'), ['cancelled' => 1]), $cond['order_statuses'] ?? []) ?>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h6>2. What should happen?</h6><span class="sub" id="waTimingHint"></span></div>
        <div class="card-body">
          <div id="waSteps" class="wa-steps"></div>
          <button type="button" class="btn btn-light btn-sm mt-3" id="waAddStep"><i class="fa-solid fa-plus"></i> Add step</button>
          <?php if (!$templates): ?>
            <div class="alert alert-soft small mt-3 mb-0"><i class="fa-solid fa-circle-info"></i> No WhatsApp templates yet. Open the <a href="<?= e(url('whatsapp/templates')) ?>">Templates</a> tab and click “Submit ready-made templates” first.</div>
          <?php endif; ?>
        </div>
      </div>
    </div>

    <div class="col-lg-4">
      <div class="card sticky-side">
        <div class="card-header"><h6>3. Rules</h6></div>
        <div class="card-body">
          <div class="form-check form-switch mb-2"><input class="form-check-input" type="checkbox" name="stop_on_reply" value="1" id="stopReply"<?= checked((int)$a['stop_on_reply']) ?>><label class="form-check-label" for="stopReply">Stop when the contact replies on WhatsApp</label></div>
          <div class="form-check form-switch mb-3"><input class="form-check-input" type="checkbox" name="stop_on_closed" value="1" id="stopClosed"<?= checked((int)$a['stop_on_closed']) ?>><label class="form-check-label" for="stopClosed">Stop when the lead is won or lost</label></div>
          <p class="small text-body-secondary">Always applied: customers who reply STOP get nothing more, and messages to customers wait until the end of quiet hours (set under Setup). Team alerts are sent at any time.</p>
          <hr>
          <div class="form-check form-switch mb-3"><input class="form-check-input" type="checkbox" name="is_active" value="1" id="isActive"<?= checked((int)$a['is_active']) ?>><label class="form-check-label" for="isActive"><strong>Automation is on</strong></label></div>
          <p class="small text-body-secondary">It can only be switched on when every template it uses is approved by Meta. It applies to new events from then on, never to past records.</p>
          <div class="d-flex gap-2"><button class="btn btn-primary flex-fill" type="submit"><i class="fa-solid fa-floppy-disk"></i> Save automation</button><a class="btn btn-light" href="<?= e(url('whatsapp/automations')) ?>">Cancel</a></div>
        </div>
      </div>
    </div>
  </div>
</form>

<template id="waStepTpl">
  <div class="wa-step">
    <div class="wa-step-head"><span class="wa-step-num"></span><button type="button" class="icon-btn danger" data-remove-step title="Remove step" aria-label="Remove step"><i class="fa-solid fa-xmark"></i></button></div>
    <div class="row g-2 align-items-end">
      <div class="col-sm-5"><label class="form-label small mb-1" data-timing-label>Wait</label>
        <div class="input-group input-group-sm"><input type="number" min="0" max="10000" class="form-control" data-f="delay_value" value="0" aria-label="Delay">
          <select class="form-select" data-f="delay_unit" aria-label="Delay unit"><option value="minutes">minutes</option><option value="hours">hours</option><option value="days">days</option></select></div></div>
      <div class="col-sm-7"><label class="form-label small mb-1">Action</label>
        <select class="form-select form-select-sm" data-f="action"><?= options(WaAutomation::ACTIONS) ?></select></div>
      <div class="col-sm-5" data-show="send_team notify_team"><label class="form-label small mb-1">Send to</label>
        <select class="form-select form-select-sm" data-f="recipient"><?= options(WaAutomation::RECIPIENTS) ?></select></div>
      <div class="col-sm-7" data-show="send_contact send_team"><label class="form-label small mb-1">WhatsApp template</label>
        <select class="form-select form-select-sm" data-f="template_id"></select></div>
      <div class="col-12" data-show="notify_team"><label class="form-label small mb-1">Notification text</label>
        <input class="form-control form-control-sm" data-f="message" maxlength="500" placeholder="e.g. Call {contact_name} now – {contact_mobile}"></div>
    </div>
    <div class="wa-step-vars row g-2 mt-1" data-show="send_contact send_team"></div>
    <div class="wa-bubble small mt-2" data-preview hidden></div>
  </div>
</template>
<script>
window.__waAuto = <?= json_encode(['steps' => $stepData, 'templates' => $tplData, 'vars' => array_map(fn($v) => $v[0], WaPresets::VARS)], JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS) ?>;
</script>
