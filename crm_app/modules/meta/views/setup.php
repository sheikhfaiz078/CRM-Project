<?php
/** @var array $cfg @var array $masked @var string $callback @var array $pages @var array $forms @var array $sources @var array $defaults */
$st = $cfg['status'];
$stLabel = ['connected' => 'Connected (last test passed)', 'credentials_saved' => 'Saved, not tested yet', 'error' => 'Connection test failed', 'disabled' => 'Disconnected', 'not_configured' => 'Not configured'][$st] ?? $st;
$ready = !empty($cfg['page_access_token']) && !empty($cfg['app_secret']);
$secretField = function (string $name, string $label, string $help) use ($masked) {
    echo '<div class="col-md-6"><label class="form-label" for="m_' . e($name) . '">' . e($label) . '</label>'
        . '<input id="m_' . e($name) . '" name="' . e($name) . '" type="password" class="form-control" autocomplete="new-password" placeholder="' . ($masked[$name] ? e($masked[$name]) . ' (saved, leave empty to keep)' : '') . '">'
        . '<div class="form-text">' . e($help) . '</div></div>';
};
?>
<div class="page-head">
  <div>
    <div class="crumbs"><a href="<?= e(url('meta')) ?>">Meta Lead Ads</a><i class="fa-solid fa-chevron-right"></i>Setup</div>
    <h1 class="page-title">Connect Meta Lead Ads</h1>
    <p class="page-sub"><span class="status-light <?= $st === 'connected' && $cfg['enabled'] ? 'on' : ($st === 'error' ? 'err' : '') ?>"></span><?= e($stLabel) ?><?= !$cfg['enabled'] && $st !== 'not_configured' ? ' · switched off' : '' ?><?= $st === 'error' && $cfg['last_error'] ? ': ' . e(str_limit((string)$cfg['last_error'], 160)) : '' ?></p>
  </div>
  <div class="page-actions">
    <a class="btn btn-light" href="<?= e(url('meta')) ?>#logs"><i class="fa-solid fa-list"></i> View integration logs</a>
  </div>
</div>

<div class="alert alert-soft small">Uses only Meta’s official Graph API and webhooks. You need a Meta app (developers.facebook.com) with the Webhooks product, and a Page access token with the permissions <code>leads_retrieval</code>, <code>pages_show_list</code>, <code>pages_read_engagement</code> and <code>pages_manage_metadata</code>. Instagram lead ads arrive through the Facebook Page linked to the Instagram account. The step-by-step guide is in <code>docs/META_LEAD_ADS_SETUP.md</code>.</div>

<form class="card mb-4" method="post" action="<?= e(url('meta/save')) ?>" data-ajax>
  <?= csrf_field() ?>
  <div class="card-header"><h6>1. Connection details</h6><span class="sub">Stored encrypted; tokens are never shown in full</span></div>
  <div class="card-body"><div class="row g-3">
    <div class="col-md-6"><label class="form-label" for="m_app_id">App ID</label><input id="m_app_id" name="app_id" class="form-control" inputmode="numeric" value="<?= e((string)($cfg['app_id'] ?? '')) ?>"><div class="form-text">Meta app → Settings → Basic.</div></div>
    <?php $secretField('app_secret', 'App Secret', 'Meta app → Settings → Basic. Used to check that webhook calls really come from Meta.'); ?>
    <div class="col-md-6"><label class="form-label" for="m_page_id">Facebook Page ID</label><input id="m_page_id" name="page_id" class="form-control" inputmode="numeric" value="<?= e((string)($cfg['page_id'] ?? '')) ?>"><div class="form-text">The Page that runs the lead ads (linked to your Instagram account).</div></div>
    <?php $secretField('page_access_token', 'Page access token', 'Long-lived token (or a system-user token) from Meta Business Settings.'); ?>
    <div class="col-md-3"><label class="form-label" for="m_ver">Graph API version</label><input id="m_ver" name="graph_version" class="form-control" value="<?= e(MetaLeads::version($cfg)) ?>"></div>
    <?php $secretField('verify_token', 'Webhook verify token', 'Any long random text. Enter the same text in the Meta app’s webhook settings.'); ?>
    <div class="col-md-3"></div>
    <div class="col-12"><label class="form-label" for="m_cb">Callback URL (paste into Meta app → Webhooks → Page → leadgen)</label>
      <div class="input-group"><input id="m_cb" class="form-control" readonly value="<?= e($callback) ?>"><button class="btn btn-light" type="button" data-copy="<?= e($callback) ?>" aria-label="Copy callback URL"><i class="fa-regular fa-copy"></i></button></div></div>
    <div class="col-md-4"><label class="form-label" for="m_src">Lead source for Facebook leads</label><select id="m_src" name="default_source" class="form-select"><?= options($sources, (string)($cfg['default_source'] ?? 'Facebook Ads')) ?></select></div>
    <div class="col-md-4"><label class="form-label" for="m_isrc">Lead source for Instagram leads</label><select id="m_isrc" name="instagram_source" class="form-select"><?= options($sources, (string)($cfg['instagram_source'] ?? 'Instagram Ads')) ?></select></div>
    <div class="col-md-4"><label class="form-label d-block">Safety net</label>
      <div class="form-check form-switch"><input class="form-check-input" type="checkbox" name="reconcile" value="1" id="m_rec"<?= checked(($cfg['reconcile'] ?? '1') === '1') ?>><label class="form-check-label" for="m_rec">Every 30 minutes, fetch leads the webhook missed</label></div></div>
  </div></div>
  <div class="card-footer d-flex justify-content-between align-items-center flex-wrap gap-2">
    <div class="form-check form-switch mb-0"><input class="form-check-input" type="checkbox" name="is_enabled" value="1" id="m_on"<?= checked($cfg['enabled']) ?>><label class="form-check-label" for="m_on">Accept leads from Meta</label></div>
    <button class="btn btn-primary" type="submit">Save</button>
  </div>
</form>

<div class="card mb-4">
  <div class="card-header"><h6>2. Connect and check</h6><span class="sub">Each button talks to Meta with the saved details</span></div>
  <div class="card-body d-flex flex-wrap gap-2">
    <button class="btn btn-primary" data-post="<?= e(url('meta/test')) ?>"<?= $ready ? '' : ' disabled' ?>><i class="fa-solid fa-plug-circle-check"></i> Test connection</button>
    <button class="btn btn-light" data-post="<?= e(url('meta/pages')) ?>"<?= $ready ? '' : ' disabled' ?>><i class="fa-regular fa-flag"></i> Fetch Pages</button>
    <button class="btn btn-light" data-post="<?= e(url('meta/forms')) ?>"<?= $pages ? '' : ' disabled' ?>><i class="fa-solid fa-rotate"></i> Sync lead forms</button>
    <button class="btn btn-light" data-post="<?= e(url('meta/subscribe')) ?>"<?= $pages ? '' : ' disabled' ?>><i class="fa-solid fa-bell"></i> Subscribe to lead webhooks</button>
    <button class="btn btn-light text-danger ms-auto" data-post="<?= e(url('meta/disconnect')) ?>" data-confirm="Disconnect Meta? Saved tokens are deleted and new leads stop arriving. Imported leads and their history are kept." data-danger data-confirm-text="Disconnect"<?= $st === 'not_configured' ? ' disabled' : '' ?>><i class="fa-solid fa-link-slash"></i> Disconnect</button>
  </div>
  <?php if ($pages): ?>
  <div class="table-responsive"><table class="table table-stack align-middle mb-0">
    <thead><tr><th>Page</th><th>Page ID</th><th>Own token</th><th>New-lead webhook</th><th>Checked</th></tr></thead>
    <tbody><?php foreach ($pages as $pg): ?><tr>
      <td data-label="Page"><?= e($pg['name'] ?: '—') ?></td>
      <td data-label="Page ID"><code><?= e($pg['page_id']) ?></code></td>
      <td data-label="Own token"><?= $pg['has_token'] ? 'Yes' : 'Uses the main token' ?></td>
      <td data-label="Webhook"><span class="badge-soft tone-<?= $pg['subscribed'] ? 'success' : 'warning' ?>"><?= $pg['subscribed'] ? 'Subscribed' : 'Not subscribed' ?></span></td>
      <td data-label="Checked" class="small"><?= $pg['synced_at'] ? e(fdatetime($pg['synced_at'])) : '—' ?></td>
    </tr><?php endforeach; ?></tbody>
  </table></div>
  <?php endif; ?>
</div>

<div class="card mb-4">
  <div class="card-header"><h6>3. Lead forms and field mapping</h6>
    <button class="btn btn-sm btn-light" data-modal="<?= e(url('meta/mapping')) ?>" data-modal-size="lg"><i class="fa-solid fa-sliders"></i> Default mapping</button></div>
  <?php if (!$forms): ?>
    <div class="card-body small text-body-secondary">Click “Sync lead forms” to list your Instant Forms. Until then every form uses the default mapping (<?= num(count($defaults)) ?> standard fields such as full name, phone number, e-mail and city).</div>
  <?php else: ?>
  <div class="table-responsive"><table class="table table-stack align-middle mb-0">
    <thead><tr><th>Form</th><th>Page</th><th>Status</th><th class="num">Leads on Meta</th><th class="num">Imported</th><th>Mapping</th><th class="col-actions"></th></tr></thead>
    <tbody><?php foreach ($forms as $f): ?><tr>
      <td data-label="Form"><?= e($f['name']) ?><span class="cell-sub"><code><?= e($f['form_id']) ?></code></span></td>
      <td data-label="Page" class="small"><?= e($f['page_name'] ?? $f['page_id']) ?></td>
      <td data-label="Status"><span class="badge-soft tone-<?= $f['status'] === 'ACTIVE' ? 'success' : 'neutral' ?>"><?= e(ucfirst(strtolower((string)$f['status']))) ?></span></td>
      <td data-label="Leads on Meta" class="num"><?= $f['leads_count'] !== null ? num($f['leads_count']) : '—' ?></td>
      <td data-label="Imported" class="num"><?= num($f['imported']) ?></td>
      <td data-label="Mapping" class="small"><?= (int)$f['mapped'] ? num($f['mapped']) . ' custom' : 'Default' ?></td>
      <td class="col-actions text-nowrap">
        <button class="btn btn-sm btn-light" data-modal="<?= e(url('meta/mapping', ['form_id' => $f['form_id']])) ?>" data-modal-size="lg">Map fields</button>
        <button class="btn btn-sm btn-light" data-post="<?= e(url('meta/test-lead')) ?>" data-params='<?= e(json_encode(['form_id' => $f['form_id']])) ?>' data-confirm="Fetch the newest lead of this form from Meta and import it now? Create a test lead with Meta’s Lead Ads Testing Tool first." data-confirm-text="Fetch test lead">Test lead retrieval</button>
      </td>
    </tr><?php endforeach; ?></tbody>
  </table></div>
  <?php endif; ?>
</div>
