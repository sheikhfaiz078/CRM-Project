<?php
/** @var array $contacts @var ?array $contact @var array $messages @var array $templates @var array $tplVars @var array $runs @var bool $inWindow @var string $filter @var string $q */
include __DIR__ . '/_tabs.php';
$filters = ['all' => 'All', 'unread' => 'Unread', 'customers' => 'Leads & customers', 'team' => 'Team'];
$windowUntil = $contact && $contact['last_inbound_at'] ? strtotime($contact['last_inbound_at']) + 86400 : 0;
?>
<?php if (!$cfg['enabled']): ?>
<div class="alert alert-soft small mb-4"><i class="fa-solid fa-circle-info"></i> WhatsApp is not connected yet, so conversations cannot be received or answered here.
  <?php if (Auth::can('whatsapp.manage')): ?><a href="<?= e(url('whatsapp/setup')) ?>">Connect it now</a>.<?php endif; ?></div>
<?php endif; ?>
<div class="card wa-inbox<?= $contact ? ' has-thread' : '' ?>" id="waInbox"
     data-thread-url="<?= e(url('whatsapp/thread')) ?>" data-reply-url="<?= e(url('whatsapp/reply')) ?>" data-wa="<?= e($contact['wa_id'] ?? '') ?>"
     data-last="<?= $messages ? (int)end($messages)['id'] : 0 ?>">
  <aside class="wa-list" aria-label="Conversations">
    <form method="get" class="wa-list-head">
      <?php if (!config('pretty_urls', true)): ?><input type="hidden" name="r" value="whatsapp"><?php endif; ?>
      <input type="hidden" name="filter" value="<?= e($filter) ?>">
      <div class="input-group input-group-sm"><span class="input-group-text"><i class="fa-solid fa-magnifying-glass"></i></span><input type="search" name="q" value="<?= e($q) ?>" class="form-control" placeholder="Search name or number" aria-label="Search conversations"></div>
      <div class="filter-chips mt-2">
        <?php foreach ($filters as $k => $label): ?><a class="chip<?= $filter === $k ? ' active' : '' ?>" href="<?= e(url('whatsapp', array_filter(['filter' => $k, 'q' => $q]))) ?>"><?= e($label) ?></a><?php endforeach; ?>
      </div>
    </form>
    <?php if (!$contacts): ?>
      <div class="p-4"><?= empty_state('No conversations yet', 'When customers message your WhatsApp Business number, or automations send them messages, the conversations appear here.', 'fa-brands fa-whatsapp') ?></div>
    <?php endif; ?>
    <?php foreach ($contacts as $c): ?>
      <a class="wa-item<?= $contact && $contact['wa_id'] === $c['wa_id'] ? ' active' : '' ?>" href="<?= e(url('whatsapp', array_filter(['wa' => $c['wa_id'], 'filter' => $filter !== 'all' ? $filter : null, 'q' => $q]))) ?>">
        <?= avatar($c['display_name']) ?>
        <span class="wa-meta">
          <span class="d-flex justify-content-between gap-2"><strong class="text-truncate"><?= e($c['display_name']) ?></strong><small class="text-body-secondary text-nowrap"><?= e(date(date('Y-m-d', strtotime($c['last_message_at'])) === date('Y-m-d') ? 'h:i A' : 'd M', strtotime($c['last_message_at']))) ?></small></span>
          <span class="d-flex justify-content-between gap-2 align-items-center">
            <span class="wa-last"><?= $c['last_dir'] === 'out' ? '<i class="fa-solid fa-reply fa-flip-horizontal"></i> ' : '' ?><?= e(str_limit((string)$c['last_body'], 60)) ?></span>
            <?php if ((int)$c['unread'] > 0): ?><span class="wa-unread"><?= (int)$c['unread'] ?></span><?php endif; ?>
          </span>
          <?php if ($c['user_id']): ?><small class="wa-tag">Team</small><?php elseif ($c['opted_out_at']): ?><small class="wa-tag">Opted out</small><?php endif; ?>
        </span>
      </a>
    <?php endforeach; ?>
  </aside>

  <section class="wa-thread" aria-label="Conversation">
    <?php if (!$contact): ?>
      <div class="wa-empty"><?= empty_state('Choose a conversation', 'Messages from customers and leads arrive here in real time. Reply within 24 hours of their last message, or send an approved template after that.', 'fa-regular fa-comments') ?></div>
    <?php else: ?>
      <header class="wa-thread-head">
        <div class="d-flex align-items-center gap-3 min-w-0">
          <a class="btn btn-icon d-lg-none" href="<?= e(url('whatsapp', array_filter(['filter' => $filter !== 'all' ? $filter : null, 'q' => $q]))) ?>" aria-label="Back to conversations"><i class="fa-solid fa-arrow-left"></i></a>
          <?= avatar($contact['display_name']) ?>
          <div class="min-w-0">
            <strong class="d-block text-truncate"><?= e($contact['display_name']) ?></strong>
            <small class="text-body-secondary">+<?= e($contact['wa_id']) ?>
              <?php if ($contact['lead_id']): ?> · <a href="<?= e(url('leads/view', ['id' => $contact['lead_id']])) ?>">Lead <?= e($contact['lead_code']) ?></a><?php endif; ?>
              <?php if ($contact['customer_id']): ?> · <a href="<?= e(url('customers/view', ['id' => $contact['customer_id']])) ?>">Customer <?= e($contact['customer_code'] ?? '') ?></a><?php endif; ?>
              <?php if ($contact['user_id']): ?> · Team member<?php endif; ?>
            </small>
          </div>
        </div>
        <div class="d-flex align-items-center gap-2 flex-wrap">
          <?php if ($windowUntil > time()): ?>
            <span class="badge-soft tone-success" title="Free text replies are allowed until then"><i class="fa-regular fa-clock"></i> Reply window open until <?= e(date(date('Y-m-d', $windowUntil) === date('Y-m-d') ? 'h:i A' : 'd M h:i A', $windowUntil)) ?></span>
          <?php else: ?>
            <span class="badge-soft tone-warning" title="WhatsApp only allows approved templates 24 hours after the contact's last message"><i class="fa-solid fa-lock"></i> Templates only</span>
          <?php endif; ?>
          <?php if (!$contact['lead_id'] && !$contact['customer_id'] && !$contact['user_id'] && Auth::can('leads.create')): ?>
            <a class="btn btn-sm btn-light" href="<?= e(url('leads/create', array_filter(['mobile' => strlen($contact['wa_id']) === 12 && str_starts_with($contact['wa_id'], '91') ? substr($contact['wa_id'], 2) : '+' . $contact['wa_id'], 'full_name' => $contact['profile_name'], 'source' => 'whatsapp']))) ?>"><i class="fa-solid fa-user-plus"></i> Create lead</a>
          <?php endif; ?>
          <?php if (Auth::can('whatsapp.manage') && !$contact['user_id']): ?>
            <button class="btn btn-sm btn-light" data-post="<?= e(url('whatsapp/optout')) ?>" data-params='<?= e(json_encode(['wa' => $contact['wa_id'], 'out' => $contact['opted_out_at'] ? 0 : 1])) ?>'
              <?= $contact['opted_out_at'] ? '' : 'data-confirm="Stop all automatic WhatsApp messages to this contact? Replies from your team still work."' ?>>
              <?= $contact['opted_out_at'] ? '<i class="fa-solid fa-bell"></i> Resume automations' : '<i class="fa-solid fa-bell-slash"></i> Stop automations' ?></button>
          <?php endif; ?>
        </div>
      </header>
      <?php if ($runs): ?>
        <div class="wa-runs">
          <?php foreach ($runs as $r): ?>
            <span class="wa-run"><i class="fa-solid fa-diagram-project"></i> <?= e($r['automation']) ?><?= $r['next_run_at'] ? ' · next ' . e(date('d M h:i A', strtotime($r['next_run_at']))) : '' ?>
              <button class="btn btn-link btn-sm p-0 ms-1" data-post="<?= e(url('whatsapp/run-stop')) ?>" data-params='<?= e(json_encode(['id' => $r['id']])) ?>' data-confirm="Stop “<?= e($r['automation']) ?>” for this contact?">Stop</button></span>
          <?php endforeach; ?>
        </div>
      <?php endif; ?>
      <div class="wa-messages" id="waMessages">
        <?php if (!$messages): ?><div class="text-center small text-body-secondary py-4" data-empty>No messages yet.</div><?php endif; ?>
        <?php foreach ($messages as $m): include __DIR__ . '/_message.php'; endforeach; ?>
      </div>
      <form class="wa-composer" id="waComposer" autocomplete="off">
        <input type="hidden" name="wa" value="<?= e($contact['wa_id']) ?>">
        <div id="waFree"<?= $inWindow ? '' : ' hidden' ?>>
          <div class="d-flex gap-2 align-items-end">
            <textarea name="text" class="form-control" rows="2" maxlength="4096" placeholder="Type a reply… (Enter to send, Shift+Enter for a new line)" aria-label="Reply"></textarea>
            <button class="btn btn-success" type="submit"><i class="fa-solid fa-paper-plane"></i><span class="d-none d-md-inline"> Send</span></button>
          </div>
          <?php if ($templates): ?><button type="button" class="btn btn-link btn-sm px-0" data-wa-mode="template">Send an approved template instead</button><?php endif; ?>
        </div>
        <div id="waTpl"<?= $inWindow ? ' hidden' : '' ?>>
          <?php if (!$templates): ?>
            <div class="small text-body-secondary">More than 24 hours have passed since this contact last wrote. WhatsApp only allows approved templates, and none are approved yet. <?php if (Auth::can('whatsapp.manage')): ?><a href="<?= e(url('whatsapp/templates')) ?>">Create templates</a>.<?php endif; ?></div>
          <?php else: ?>
            <div class="row g-2 align-items-end">
              <div class="col-md-5"><label class="form-label small mb-1">Approved template</label>
                <select name="template_id" class="form-select form-select-sm" id="waTplSelect">
                  <option value="">Choose a template…</option>
                  <?php foreach ($templates as $t): ?><option value="<?= (int)$t['id'] ?>"><?= e($t['name']) ?></option><?php endforeach; ?>
                </select></div>
              <div class="col-md-7 text-md-end"><?php if ($inWindow): ?><button type="button" class="btn btn-link btn-sm" data-wa-mode="free">Write a normal reply</button><?php endif; ?>
                <button class="btn btn-success btn-sm" type="submit"><i class="fa-solid fa-paper-plane"></i> Send template</button></div>
            </div>
            <div id="waTplParams" class="row g-2 mt-1"></div>
            <div id="waTplPreview" class="wa-bubble small mt-2" hidden></div>
          <?php endif; ?>
        </div>
      </form>
    <?php endif; ?>
  </section>
</div>
<script>
window.__waTemplates = <?= json_encode(array_map(fn($t) => ['id' => (int)$t['id'], 'body' => $t['body'], 'n' => (int)$t['param_count'], 'defaults' => json_decode((string)$t['default_params'], true) ?: []], $templates), JSON_HEX_TAG | JSON_HEX_AMP) ?>;
window.__waVars = <?= json_encode($tplVars, JSON_HEX_TAG | JSON_HEX_AMP) ?>;
</script>
