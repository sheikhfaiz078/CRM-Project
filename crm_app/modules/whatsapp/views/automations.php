<?php
/** @var array $rows @var array $runs */
include __DIR__ . '/_tabs.php';
$statusNames = DB::pairs('SELECT id, name FROM lead_statuses');
$sourceNames = DB::pairs('SELECT id, name FROM lead_sources');
$describe = function (array $a) use ($statusNames, $sourceNames): string {
    $c = json_decode((string)$a['conditions'], true) ?: [];
    $parts = [];
    if (!empty($c['sources'])) {
        $parts[] = 'source: ' . implode(', ', array_map(fn($i) => $sourceNames[$i] ?? '?', $c['sources']));
    }
    if (!empty($c['status_ids'])) {
        $parts[] = implode(', ', array_map(fn($i) => $statusNames[$i] ?? '?', $c['status_ids']));
    }
    if (!empty($c['followup_types'])) {
        $parts[] = implode(', ', array_map(fn($t) => lists('followup_type')[$t] ?? $t, $c['followup_types']));
    }
    if (!empty($c['order_statuses'])) {
        $parts[] = implode(', ', array_map(fn($t) => lists('order_status')[$t] ?? $t, $c['order_statuses']));
    }
    if (!empty($c['include_imported'])) {
        $parts[] = 'including imported leads';
    }
    return $parts ? implode(' · ', $parts) : '';
};
$runTone = ['active' => 'info', 'done' => 'success', 'stopped' => 'muted', 'failed' => 'danger'];
?>
<div class="d-flex justify-content-between align-items-start flex-wrap gap-3 mb-4">
  <p class="text-body-secondary mb-0 wa-intro">Each automation starts when something happens in the CRM and sends approved WhatsApp templates on a schedule. Sequences stop automatically when the contact replies, opts out with STOP, or the lead is won or lost.</p>
  <div class="d-flex gap-2 flex-wrap">
    <button class="btn btn-light" data-post="<?= e(url('whatsapp/automations-install')) ?>"><i class="fa-solid fa-wand-magic-sparkles"></i> Add ready-made automations</button>
    <a class="btn btn-primary" href="<?= e(url('whatsapp/automation')) ?>"><i class="fa-solid fa-plus"></i> New automation</a>
  </div>
</div>

<?php $problems = array_filter($health, fn($h) => $h[0] !== 'ok');
$welcomeOn = (bool)DB::val("SELECT 1 FROM wa_automations WHERE preset = 'instant_welcome' AND is_active = 1");
$welcomeWaiting = setting('wa_autoenable', '') !== '';
if (!$welcomeOn): ?>
<div class="card mb-4 wa-welcome-card">
  <div class="card-body d-flex justify-content-between align-items-center flex-wrap gap-3">
    <div>
      <h6 class="mb-1"><i class="fa-brands fa-whatsapp text-success"></i> Welcome every new lead on WhatsApp</h6>
      <div class="small text-body-secondary">A short message the moment a lead is added: manually, quick lead, website form, Facebook / Instagram ads, WhatsApp, file import or bulk add.<br>
        <em>“Hi Rohan, thanks for your enquiry with <?= e((string)setting('company_name', 'us')) ?>! 🏋️ Priya will call you shortly. Reply here anytime.”</em></div>
      <?php if ($welcomeWaiting): ?><div class="small text-warning mt-1"><i class="fa-regular fa-clock"></i> Waiting for Meta to approve the template. It switches on by itself.</div><?php endif; ?>
    </div>
    <button class="btn btn-success" data-post="<?= e(url($welcomeWaiting ? 'whatsapp/templates-sync' : 'whatsapp/welcome-setup')) ?>"><i class="fa-solid <?= $welcomeWaiting ? 'fa-rotate' : 'fa-bolt' ?>"></i> <?= $welcomeWaiting ? 'Check approval now' : 'Welcome every new lead' ?></button>
  </div>
</div>
<?php endif; ?>
<div class="card mb-4">
  <div class="card-header"><h6><?= $problems ? '<i class="fa-solid fa-triangle-exclamation text-warning"></i> Health check: ' . count($problems) . ' thing' . (count($problems) > 1 ? 's' : '') . ' to fix' : '<i class="fa-solid fa-circle-check text-success"></i> Health check: everything is ready' ?></h6>
    <button class="btn btn-sm btn-light" data-post="<?= e(url('whatsapp/run-due')) ?>"><i class="fa-solid fa-paper-plane"></i> Send due messages now</button></div>
  <ul class="list-unstyled mb-0 wa-health">
    <?php foreach ($health as [$level, $title, $detail]): ?>
      <li class="wa-health-<?= e($level) ?>"><i class="fa-solid <?= ['ok' => 'fa-circle-check', 'warn' => 'fa-circle-exclamation', 'bad' => 'fa-circle-xmark'][$level] ?>"></i>
        <div><strong><?= e($title) ?></strong><?php if ($detail !== ''): ?><div class="small text-body-secondary"><?= e($detail) ?></div><?php endif; ?></div></li>
    <?php endforeach; ?>
  </ul>
</div>

<div class="card mb-4">
  <?php if (!$rows): ?>
    <?= empty_state('No automations yet', 'Click “Add ready-made automations” for a welcome sequence, follow-up reminders for customers and your team, quotation sharing, order updates and payment reminders.', 'fa-solid fa-diagram-project') ?>
  <?php else: ?>
  <div class="table-responsive"><table class="table table-stack align-middle mb-0">
    <thead><tr><th>Automation</th><th>Starts when</th><th class="num">Steps</th><th class="num">Running</th><th class="num">Sent</th><th>Status</th><th class="col-actions"></th></tr></thead>
    <tbody>
    <?php foreach ($rows as $a): $desc = $describe($a); ?>
      <tr>
        <td data-label="Automation"><a href="<?= e(url('whatsapp/automation', ['id' => $a['id']])) ?>"><strong><?= e($a['name']) ?></strong></a>
          <div class="small text-body-secondary"><?= (int)$a['stop_on_reply'] ? 'Stops on reply' : 'Runs even after a reply' ?><?= (int)$a['stop_on_closed'] ? ' · stops when won/lost' : '' ?></div></td>
        <td data-label="Starts when"><?= e(WaAutomation::TRIGGERS[$a['trigger_event']] ?? $a['trigger_event']) ?><?php if ($desc !== ''): ?><div class="small text-body-secondary"><?= e($desc) ?></div><?php endif; ?></td>
        <td data-label="Steps" class="num"><?= (int)$a['steps'] ?></td>
        <td data-label="Running" class="num"><?= num($a['active_runs']) ?></td>
        <td data-label="Sent" class="num"><?= num($a['sent']) ?></td>
        <td data-label="Status">
          <button class="btn btn-sm <?= (int)$a['is_active'] ? 'btn-success' : 'btn-light' ?>" data-post="<?= e(url('whatsapp/automation-toggle')) ?>" data-params='<?= e(json_encode(['id' => $a['id']])) ?>'
            <?= (int)$a['is_active'] ? 'data-confirm="Switch off “' . e($a['name']) . '”? Messages already scheduled by it will be cancelled."' : '' ?>>
            <i class="fa-solid <?= (int)$a['is_active'] ? 'fa-toggle-on' : 'fa-toggle-off' ?>"></i> <?= (int)$a['is_active'] ? 'On' : 'Off' ?></button>
        </td>
        <td class="col-actions">
          <a class="icon-btn" href="<?= e(url('whatsapp/automation', ['id' => $a['id']])) ?>" title="Edit"><i class="fa-solid fa-pen"></i></a>
          <button class="icon-btn danger" data-post="<?= e(url('whatsapp/automation-delete')) ?>" data-params='<?= e(json_encode(['id' => $a['id']])) ?>' data-confirm="Delete “<?= e($a['name']) ?>” and cancel its scheduled messages?" data-danger title="Delete"><i class="fa-solid fa-trash"></i></button>
        </td>
      </tr>
    <?php endforeach; ?>
    </tbody>
  </table></div>
  <?php endif; ?>
</div>

<div class="card">
  <div class="card-header"><h6>Recent activity</h6><span class="sub">Who is in which automation, and why a sequence stopped</span></div>
  <?php if (!$runs): ?>
    <div class="card-body small text-body-secondary">Nothing has run yet. Activity appears here once an automation is switched on and a matching lead, follow-up, quotation or order comes in.</div>
  <?php else: ?>
  <div class="table-responsive"><table class="table table-stack align-middle mb-0">
    <thead><tr><th>Contact</th><th>Automation</th><th>Status</th><th class="num">Sent</th><th>Next / note</th><th class="col-actions"></th></tr></thead>
    <tbody>
    <?php foreach ($runs as $r): ?>
      <tr>
        <td data-label="Contact"><?php if ($r['lead_id']): ?><a href="<?= e(url('leads/view', ['id' => $r['lead_id']])) ?>"><?= e($r['who'] ?? 'Lead') ?></a><?php elseif ($r['customer_id']): ?><a href="<?= e(url('customers/view', ['id' => $r['customer_id']])) ?>"><?= e($r['who'] ?? 'Customer') ?></a><?php else: ?>–<?php endif; ?>
          <div class="small text-body-secondary"><?= e(fdatetime($r['started_at'])) ?></div></td>
        <td data-label="Automation"><?= e($r['automation']) ?></td>
        <td data-label="Status"><span class="badge-soft tone-<?= e($runTone[$r['status']] ?? 'neutral') ?>"><?= e(ucfirst($r['status'])) ?></span></td>
        <td data-label="Sent" class="num"><?= (int)$r['sent_count'] ?></td>
        <td data-label="Next / note" class="small"><?= $r['status'] === 'active' && $r['next_run_at'] ? 'Next message ' . e(fdatetime($r['next_run_at'])) : e((string)$r['stop_reason']) ?></td>
        <td class="col-actions"><?php if ($r['status'] === 'active'): ?><button class="btn btn-sm btn-light" data-post="<?= e(url('whatsapp/run-stop')) ?>" data-params='<?= e(json_encode(['id' => $r['id']])) ?>' data-confirm="Stop this automation for <?= e($r['who'] ?? 'this contact') ?>?">Stop</button><?php endif; ?></td>
      </tr>
    <?php endforeach; ?>
    </tbody>
  </table></div>
  <?php endif; ?>
</div>
