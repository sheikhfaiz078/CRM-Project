<?php
include __DIR__ . '/_nav.php';
$st = fn($p) => $rows[$p]['status'] ?? 'not_configured';
$light = fn($p) => in_array($st($p), ['connected'], true) ? 'on' : ($st($p) === 'error' ? 'err' : '');
$label = ['connected' => 'Connected', 'disabled' => 'Saved but switched off', 'not_configured' => 'Not configured', 'credentials_saved' => 'Credentials saved – sync not active', 'error' => 'Error'];
$field = function (string $p, string $name, string $lbl, string $help = '') use ($rows) {
    $has = !empty($rows[$p]['has'][$name]);
    echo '<div class="col-md-6"><label class="form-label">' . e($lbl) . '</label><input name="' . e($name) . '" class="form-control form-control-sm" autocomplete="off" placeholder="' . ($has ? e($rows[$p]['cfg'][$name]) . ' (saved – leave empty to keep)' : '') . '">' . ($help ? '<div class="form-text">' . e($help) . '</div>' : '') . '</div>';
};
$hook = fn($r) => absolute_url($r);
?>
<div class="alert alert-soft small">Credentials are stored encrypted with your application key and are never sent to the browser. Nothing syncs until valid credentials are saved and the integration is switched on.</div>

<form class="card mb-4" method="post" action="<?= e(url('settings/integration-save')) ?>" data-ajax>
  <?= csrf_field() ?><input type="hidden" name="provider" value="website_form">
  <div class="card-header"><h6><span class="status-light <?= $light('website_form') ?>"></span>Website / landing-page lead capture</h6><span class="sub"><?= e($label[$st('website_form')] ?? '') ?></span></div>
  <div class="card-body">
    <p class="small">Send leads from your website, landing pages or form tools (e.g. Elementor, WPForms webhooks) straight into the CRM. Duplicates follow your lead rules and leads are assigned automatically.</p>
    <div class="row g-3">
      <div class="col-12"><label class="form-label">Endpoint (POST)</label><div class="input-group input-group-sm"><input class="form-control" readonly value="<?= e($hook('hooks/lead')) ?>"><button class="btn btn-light" type="button" data-copy="<?= e($hook('hooks/lead')) ?>"><i class="fa-regular fa-copy"></i></button></div></div>
      <?php if (!empty($rows['website_form']['has']['api_key'])): ?><div class="col-12"><label class="form-label">API key (send as header <code>X-Api-Key</code> or field <code>api_key</code>)</label><div class="input-group input-group-sm"><input class="form-control" readonly value="<?= e($rows['website_form']['api_key']) ?>" aria-label="API key"><button class="btn btn-light" type="button" data-copy="<?= e($rows['website_form']['api_key']) ?>"><i class="fa-regular fa-copy"></i></button></div><div class="form-text">Keep this key private. Regenerate it if it leaks; old forms stop working immediately.</div></div><?php endif; ?>
      <?php $field('website_form', 'default_source', 'Default lead source name', 'e.g. Website'); ?>
      <?php $field('website_form', 'allowed_origin', 'Allowed website origin (optional, for browser forms)', 'e.g. https://www.yourdomain.com'); ?>
      <div class="col-12"><details class="small"><summary class="fw-600">Fields accepted</summary><p class="mt-2 mb-0">full_name (or name), mobile (or phone), email, company_name, city, state, requirement (or message), estimated_budget, customer_category, utm_source, utm_medium, utm_campaign, campaign_name, landing_page. Response: <code>{"ok":true,"lead_code":"LD-000123"}</code>.</p></details></div>
    </div>
  </div>
  <div class="card-footer d-flex justify-content-between align-items-center flex-wrap gap-2">
    <div class="d-flex gap-3"><label class="form-check mb-0"><input class="form-check-input" type="checkbox" name="is_enabled" value="1"<?= checked(($rows['website_form']['is_enabled'] ?? 0)) ?>> Enabled</label><label class="form-check mb-0"><input class="form-check-input" type="checkbox" name="regenerate" value="1"> Generate a new API key</label></div>
    <button class="btn btn-sm btn-primary" type="submit">Save</button>
  </div>
</form>

<form class="card mb-4" method="post" action="<?= e(url('settings/integration-save')) ?>" data-ajax>
  <?= csrf_field() ?><input type="hidden" name="provider" value="meta_lead_ads">
  <div class="card-header"><h6><span class="status-light <?= $light('meta_lead_ads') ?>"></span>Meta Lead Ads (Facebook &amp; Instagram)</h6><span class="sub"><?= e($label[$st('meta_lead_ads')] ?? '') ?></span></div>
  <div class="card-body"><div class="row g-3">
    <div class="col-12 small">In your Meta app, subscribe the Page to the <code>leadgen</code> webhook with this callback URL and your verify token. Each new form submission is fetched from the Graph API with the Page access token and created as a lead (source “Facebook Ads”, campaign / ad set / ad names attached).</div>
    <div class="col-12"><label class="form-label">Callback URL</label><div class="input-group input-group-sm"><input class="form-control" readonly value="<?= e($hook('hooks/meta')) ?>"><button class="btn btn-light" type="button" data-copy="<?= e($hook('hooks/meta')) ?>"><i class="fa-regular fa-copy"></i></button></div></div>
    <?php $field('meta_lead_ads', 'verify_token', 'Verify token', 'Any secret string; enter the same in Meta.'); $field('meta_lead_ads', 'app_secret', 'App secret', 'Used to verify the X-Hub-Signature-256 header.'); $field('meta_lead_ads', 'page_access_token', 'Page access token', 'Long-lived token with leads_retrieval permission.'); $field('meta_lead_ads', 'default_source', 'Lead source name', 'Defaults to Facebook Ads'); ?>
  </div></div>
  <div class="card-footer d-flex justify-content-between"><label class="form-check mb-0"><input class="form-check-input" type="checkbox" name="is_enabled" value="1"<?= checked(($rows['meta_lead_ads']['is_enabled'] ?? 0)) ?>> Enabled</label><button class="btn btn-sm btn-primary" type="submit">Save</button></div>
</form>

<div class="card mb-4">
  <div class="card-header"><h6><span class="status-light <?= $light('whatsapp_cloud') ?>"></span>WhatsApp Business Platform (Cloud API)</h6><span class="sub"><?= e($label[$st('whatsapp_cloud')] ?? '') ?></span></div>
  <div class="card-body d-flex justify-content-between align-items-center flex-wrap gap-3">
    <div class="small">Connection (including Connect with Facebook), webhook, templates, automations and team alerts are managed in the WhatsApp section.</div>
    <a class="btn btn-sm btn-success" href="<?= e(url('whatsapp/setup')) ?>"><i class="fa-brands fa-whatsapp"></i> Open WhatsApp setup</a>
  </div>
</div>

<form class="card mb-4" method="post" action="<?= e(url('settings/integration-save')) ?>" data-ajax>
  <?= csrf_field() ?><input type="hidden" name="provider" value="google_ads">
  <div class="card-header"><h6><span class="status-light <?= $light('google_ads') ?>"></span>Google Ads</h6><span class="sub"><?= e($label[$st('google_ads')] ?? '') ?></span></div>
  <div class="card-body"><div class="row g-3">
    <div class="col-12"><div class="alert alert-warning small mb-0">Automatic spend import from Google Ads is <strong>not active</strong> in this version. Credentials can be stored now so a sync job can be added later; until then enter daily spend on each campaign. The CRM never shows synced figures that were not actually synced.</div></div>
    <?php $field('google_ads', 'developer_token', 'Developer token'); $field('google_ads', 'customer_id', 'Customer ID (123-456-7890)'); $field('google_ads', 'client_id', 'OAuth client ID'); $field('google_ads', 'client_secret', 'OAuth client secret'); $field('google_ads', 'refresh_token', 'Refresh token'); ?>
  </div></div>
  <div class="card-footer d-flex justify-content-between"><label class="form-check mb-0"><input class="form-check-input" type="checkbox" name="is_enabled" value="1"<?= checked(($rows['google_ads']['is_enabled'] ?? 0)) ?>> Store as active</label><button class="btn btn-sm btn-primary" type="submit">Save</button></div>
</form>

<div class="card">
  <div class="card-header"><h6>Recent integration events</h6></div>
  <?php if (!$logs): ?><?= empty_state('No events yet', 'Webhook calls and API sends are logged here for troubleshooting.', 'fa-solid fa-plug') ?><?php else: ?>
  <div class="table-responsive"><table class="table table-sm">
    <thead><tr><th>When</th><th>Provider</th><th>Event</th><th>Status</th><th>Message</th></tr></thead>
    <tbody><?php foreach ($logs as $l): ?><tr><td><?= e(fdatetime($l['created_at'])) ?></td><td><?= e($l['provider']) ?></td><td><?= e($l['event']) ?></td><td><?= $l['status'] === 'ok' ? '<span class="badge-soft tone-success">ok</span>' : '<span class="badge-soft tone-danger">' . e($l['status']) . '</span>' ?></td><td class="small"><?= e($l['message'] ?? '') ?></td></tr><?php endforeach; ?></tbody>
  </table></div><?php endif; ?>
</div>
</div></div>
