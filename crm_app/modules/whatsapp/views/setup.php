<?php
/** @var array $cfg @var ?array $integration @var ?string $lastInbound @var array $users @var array $logs */
include __DIR__ . '/_tabs.php';
$hookUrl = absolute_url('hooks/whatsapp');
$canUsers = Auth::can('users.manage');
$quietOn = (string)setting('wa_quiet_start', '21:00') !== '';
$fbReady = !empty($cfg['app_id']) && !empty($cfg['config_id']) && !empty($cfg['app_secret']);
$approved = (int)DB::val("SELECT COUNT(*) FROM wa_templates WHERE status = 'APPROVED'");
$autoOn = (int)DB::val('SELECT COUNT(*) FROM wa_automations WHERE is_active = 1');
?>
<div class="row g-4">
  <div class="col-xl-8">
    <!-- Status -->
    <div class="card mb-4">
      <div class="card-body d-flex justify-content-between align-items-center flex-wrap gap-3">
        <div class="d-flex align-items-center gap-3">
          <span class="wa-big-icon<?= $cfg['enabled'] ? ' on' : '' ?>"><i class="fa-brands fa-whatsapp"></i></span>
          <div>
            <?php if ($cfg['enabled']): ?>
              <strong class="d-block"><?= e($cfg['verified_name'] ?? 'WhatsApp Business') ?> · <?= e($cfg['display_phone'] ?? '') ?></strong>
              <small class="text-body-secondary">Connected <?= !empty($cfg['connected_via']) ? 'via ' . ($cfg['connected_via'] === 'facebook' ? 'Facebook' : 'manual details') : '' ?><?= !empty($cfg['connected_at']) ? ' on ' . e(fdatetime($cfg['connected_at'])) : '' ?><?= !empty($cfg['quality']) ? ' · quality ' . e(strtolower($cfg['quality'])) : '' ?></small>
            <?php else: ?>
              <strong class="d-block">Not connected</strong><small class="text-body-secondary">Follow the steps below. It takes about 10 minutes the first time.</small>
            <?php endif; ?>
            <?php if (!empty($integration['last_error'])): ?><div class="small text-danger mt-1"><?= e($integration['last_error']) ?></div><?php endif; ?>
          </div>
        </div>
        <?php if ($cfg['enabled']): ?>
          <button class="btn btn-sm btn-light" data-post="<?= e(url('whatsapp/disconnect')) ?>" data-confirm="Disconnect WhatsApp? All automations are switched off and scheduled messages cancelled." data-danger data-confirm-text="Disconnect"><i class="fa-solid fa-link-slash"></i> Disconnect</button>
        <?php endif; ?>
      </div>
    </div>

    <!-- Step 1 -->
    <div class="card mb-4">
      <div class="card-header"><h6><span class="wa-step-badge">1</span> Connect your WhatsApp Business number</h6></div>
      <div class="card-body">
        <ul class="nav nav-pills-soft mb-3" role="tablist">
          <li class="nav-item"><button class="nav-link active" data-bs-toggle="pill" data-bs-target="#waConnFb" type="button" role="tab"><i class="fa-brands fa-facebook"></i> Connect with Facebook</button></li>
          <li class="nav-item"><button class="nav-link" data-bs-toggle="pill" data-bs-target="#waConnManual" type="button" role="tab"><i class="fa-solid fa-key"></i> Enter details manually</button></li>
        </ul>
        <div class="tab-content">
          <div class="tab-pane fade show active" id="waConnFb" role="tabpanel">
            <p class="small">A Facebook window opens where you log in, choose your Business Manager and WhatsApp number (or add a new one), and approve access. The CRM then finishes everything: token, number registration, webhook and templates.</p>
            <details class="small mb-3"<?= $fbReady ? '' : ' open' ?>>
              <summary><strong>One-time: your Meta app details</strong> <?= $fbReady ? '<span class="badge-soft tone-success">Saved</span>' : '<span class="badge-soft tone-warning">Needed</span>' ?></summary>
              <ol class="mt-2 mb-3 ps-3">
                <li>Go to <a href="https://developers.facebook.com/apps" target="_blank" rel="noopener">developers.facebook.com/apps</a> → <em>Create app</em> → type <em>Business</em>, linked to your Business Manager. Add the <em>WhatsApp</em> product.</li>
                <li>App settings → Basic: copy the <em>App ID</em> and <em>App secret</em>. Add your CRM domain (<code><?= e(parse_url($hookUrl, PHP_URL_HOST) ?: '') ?></code>) under <em>App domains</em>.</li>
                <li>Add the product <em>Facebook Login for Business</em> → Configurations → <em>Create configuration</em> → login variation <em>WhatsApp Embedded Signup</em> → copy the <em>Configuration ID</em>. Add <code><?= e(absolute_url('whatsapp/setup')) ?></code> as a valid OAuth redirect URI and allowed domain for the JavaScript SDK.</li>
                <li>Meta only shows the Facebook sign-up window for apps that completed business verification and app review (Tech Provider). Until then, use <em>Enter details manually</em>; it gives exactly the same features.</li>
              </ol>
              <form method="post" action="<?= e(url('whatsapp/app-save')) ?>" data-ajax class="row g-2">
                <?= csrf_field() ?>
                <div class="col-md-4"><label class="form-label small mb-1">App ID</label><input name="app_id" class="form-control form-control-sm" inputmode="numeric" placeholder="<?= !empty($cfg['app_id']) ? e($cfg['app_id']) : '123456789012345' ?>"></div>
                <div class="col-md-4"><label class="form-label small mb-1">Configuration ID</label><input name="config_id" class="form-control form-control-sm" inputmode="numeric" placeholder="<?= !empty($cfg['config_id']) ? e($cfg['config_id']) : '987654321098765' ?>"></div>
                <div class="col-md-4"><label class="form-label small mb-1">App secret</label><input name="app_secret" type="password" class="form-control form-control-sm" autocomplete="new-password" placeholder="<?= !empty($cfg['app_secret']) ? 'Saved · enter to replace' : '' ?>"></div>
                <div class="col-12"><button class="btn btn-sm btn-light" type="submit">Save app details</button></div>
              </form>
            </details>
            <button type="button" class="btn btn-facebook" id="waFbConnect"<?= $fbReady ? '' : ' disabled' ?>
              data-app-id="<?= e($cfg['app_id'] ?? '') ?>" data-config-id="<?= e($cfg['config_id'] ?? '') ?>" data-version="<?= e(WhatsApp::graphVersion()) ?>" data-url="<?= e(url('whatsapp/connect-facebook')) ?>">
              <i class="fa-brands fa-facebook"></i> <?= $cfg['enabled'] ? 'Reconnect with Facebook' : 'Connect with Facebook' ?></button>
            <span class="small text-body-secondary ms-2" id="waFbStatus"></span>
          </div>
          <div class="tab-pane fade" id="waConnManual" role="tabpanel">
            <ol class="small ps-3">
              <li>In <a href="https://developers.facebook.com/apps" target="_blank" rel="noopener">your Meta app</a> → WhatsApp → <em>API Setup</em>: add your business phone number and copy the <em>Phone number ID</em> and <em>WhatsApp Business Account ID</em>.</li>
              <li>In <a href="https://business.facebook.com/settings/system-users" target="_blank" rel="noopener">Business settings → System users</a>: add an admin system user, assign your app and WhatsApp account, then <em>Generate token</em> with <code>whatsapp_business_messaging</code> and <code>whatsapp_business_management</code> (expiry: never).</li>
            </ol>
            <form method="post" action="<?= e(url('whatsapp/connect-manual')) ?>" data-ajax class="row g-2">
              <?= csrf_field() ?>
              <div class="col-12"><label class="form-label small mb-1">Permanent access token <span class="req">*</span></label><input name="access_token" type="password" class="form-control form-control-sm" autocomplete="off" placeholder="<?= !empty($cfg['access_token']) ? 'Saved · enter to replace' : 'EAAG…' ?>"></div>
              <div class="col-md-6"><label class="form-label small mb-1">Phone number ID <span class="req">*</span></label><input name="phone_number_id" class="form-control form-control-sm" inputmode="numeric" value="<?= e($cfg['phone_number_id'] ?? '') ?>"></div>
              <div class="col-md-6"><label class="form-label small mb-1">WhatsApp Business Account ID</label><input name="waba_id" class="form-control form-control-sm" inputmode="numeric" value="<?= e($cfg['waba_id'] ?? '') ?>"></div>
              <div class="col-md-6"><label class="form-label small mb-1">App ID <small class="text-body-secondary">(for automatic webhook)</small></label><input name="app_id" class="form-control form-control-sm" inputmode="numeric" placeholder="<?= e($cfg['app_id'] ?? '') ?>"></div>
              <div class="col-md-6"><label class="form-label small mb-1">App secret <small class="text-body-secondary">(required: replies and delivery ticks are refused without it)</small></label><input name="app_secret" type="password" class="form-control form-control-sm" autocomplete="new-password" placeholder="<?= !empty($cfg['app_secret']) ? 'Saved · enter to replace' : '' ?>"></div>
              <div class="col-12"><button class="btn btn-sm btn-primary" type="submit"><i class="fa-solid fa-plug"></i> Save and test connection</button></div>
            </form>
          </div>
        </div>
      </div>
    </div>

    <!-- Step 2 -->
    <div class="card mb-4">
      <div class="card-header"><h6><span class="wa-step-badge">2</span> Receive messages (webhook)</h6>
        <span class="sub"><?= $lastInbound ? 'Last message received ' . e(fdatetime($lastInbound)) : 'No incoming message received yet' ?></span></div>
      <div class="card-body">
        <p class="small">Meta sends customer replies and delivery receipts to this address. <?= !empty($cfg['app_id']) && !empty($cfg['app_secret']) ? 'Click “Set up automatically”, or enter it' : 'Enter it' ?> in your Meta app → WhatsApp → <em>Configuration</em> → Webhook, and subscribe to the <code>messages</code> field.</p>
        <div class="row g-2">
          <div class="col-md-7"><label class="form-label small mb-1">Callback URL</label><div class="input-group input-group-sm"><input class="form-control" readonly value="<?= e($hookUrl) ?>"><button class="btn btn-light" type="button" data-copy="<?= e($hookUrl) ?>" aria-label="Copy callback URL"><i class="fa-regular fa-copy"></i></button></div></div>
          <div class="col-md-5"><label class="form-label small mb-1">Verify token</label><div class="input-group input-group-sm"><input class="form-control" readonly value="<?= e($cfg['verify_token'] ?? '') ?>"><button class="btn btn-light" type="button" data-copy="<?= e($cfg['verify_token'] ?? '') ?>" aria-label="Copy verify token"><i class="fa-regular fa-copy"></i></button></div></div>
        </div>
        <?php if (!empty($cfg['app_id']) && !empty($cfg['app_secret'])): ?>
          <button class="btn btn-sm btn-light mt-3" data-post="<?= e(url('whatsapp/webhook-setup')) ?>"><i class="fa-solid fa-bolt"></i> Set up automatically</button>
        <?php endif; ?>
        <?php if (str_starts_with($hookUrl, 'http://')): ?><div class="small text-warning mt-2"><i class="fa-solid fa-triangle-exclamation"></i> Meta only calls https addresses. Open the CRM over https (Hostinger: SSL → Force HTTPS).</div><?php endif; ?>
      </div>
    </div>

    <!-- Step 3 -->
    <div class="card mb-4">
      <div class="card-header"><h6><span class="wa-step-badge">3</span> Templates and automations</h6></div>
      <div class="card-body d-flex flex-wrap gap-4 align-items-center">
        <div><div class="kpi-value wa-kpi"><?= $approved ?></div><small class="text-body-secondary">approved templates</small></div>
        <div><div class="kpi-value wa-kpi"><?= $autoOn ?></div><small class="text-body-secondary">automations on</small></div>
        <div class="ms-auto d-flex gap-2 flex-wrap"><a class="btn btn-light" href="<?= e(url('whatsapp/templates')) ?>"><i class="fa-regular fa-file-lines"></i> Templates</a><a class="btn btn-light" href="<?= e(url('whatsapp/automations')) ?>"><i class="fa-solid fa-diagram-project"></i> Automations</a></div>
        <p class="small text-body-secondary w-100 mb-0">Order: submit the ready-made templates → wait for “Approved” (Sync from Meta) → add the ready-made automations → switch on the ones you want.</p>
      </div>
    </div>

    <!-- Step 4 -->
    <form class="card mb-4" method="post" action="<?= e(url('whatsapp/test')) ?>" data-ajax>
      <?= csrf_field() ?>
      <div class="card-header"><h6><span class="wa-step-badge">4</span> Send a test message</h6></div>
      <div class="card-body row g-2 align-items-end">
        <div class="col-md-6"><label class="form-label small mb-1">Your mobile (with country code)</label><input name="phone" class="form-control form-control-sm" inputmode="tel" placeholder="91 98765 43210" value="<?= e((string)(Auth::user()['phone'] ?? '')) ?>"></div>
        <div class="col-md-6"><button class="btn btn-sm btn-success" type="submit"<?= $cfg['enabled'] ? '' : ' disabled' ?>><i class="fa-brands fa-whatsapp"></i> Send Meta’s “hello world” test</button></div>
      </div>
    </form>
  </div>

  <div class="col-xl-4">
    <form class="card mb-4" method="post" action="<?= e(url('whatsapp/settings-save')) ?>" data-ajax>
      <?= csrf_field() ?>
      <div class="card-header"><h6>Behaviour</h6></div>
      <div class="card-body">
        <div class="form-check form-switch mb-1"><input class="form-check-input" type="checkbox" name="bot_enabled" value="1" id="sBot"<?= checked(setting('wa_bot_enabled', '1') === '1') ?>><label class="form-check-label" for="sBot"><strong>Customer self-service menu</strong></label></div>
        <p class="small text-body-secondary">Customers type MENU (or hi) to see their quotation, order status and payments, browse the catalogue, ask for a call back or reach your team.</p>
        <div class="form-check form-switch mb-1"><input class="form-check-input" type="checkbox" name="auto_lead" value="1" id="sLead"<?= checked(setting('wa_auto_lead', '1') === '1') ?>><label class="form-check-label" for="sLead"><strong>New numbers become leads</strong></label></div>
        <p class="small text-body-secondary">Anyone who messages you and is not in the CRM is added as a lead (source: WhatsApp), so your new-lead automations run for them too.</p>
        <label class="form-label small mb-1">Catalogue link sent by the menu</label>
        <input name="catalogue_url" class="form-control form-control-sm mb-3" type="url" value="<?= e((string)setting('wa_catalogue_url', '')) ?>" placeholder="<?= e((string)setting('company_website', 'https://')) ?>">
        <div class="form-check form-switch mb-1"><input class="form-check-input" type="checkbox" name="quiet_enabled" value="1" id="sQuiet"<?= checked($quietOn) ?>><label class="form-check-label" for="sQuiet"><strong>Quiet hours for customers</strong></label></div>
        <div class="d-flex gap-2 align-items-center mb-1"><input type="time" name="quiet_start" class="form-control form-control-sm" value="<?= e((string)setting('wa_quiet_start', '21:00') ?: '21:00') ?>" aria-label="Quiet hours start"><span class="small">to</span><input type="time" name="quiet_end" class="form-control form-control-sm" value="<?= e((string)setting('wa_quiet_end', '09:00') ?: '09:00') ?>" aria-label="Quiet hours end"></div>
        <p class="small text-body-secondary">Automatic messages to customers wait until the end of quiet hours.</p>
        <div class="form-check form-switch mb-1"><input class="form-check-input" type="checkbox" name="digest_enabled" value="1" id="sDigest"<?= checked(setting('wa_digest_enabled', '0') === '1') ?>><label class="form-check-label" for="sDigest"><strong>Morning summary for the team</strong></label></div>
        <div class="d-flex gap-2 align-items-center mb-1"><span class="small">Send at</span><input type="time" name="digest_time" class="form-control form-control-sm wa-time" value="<?= e((string)setting('wa_digest_time', '09:00')) ?>" aria-label="Summary time"></div>
        <p class="small text-body-secondary">Each salesperson gets today’s follow-ups and overdue count on WhatsApp (template <code>team_daily_digest</code>).</p>
        <label class="form-label small mb-1" for="sVer">Graph API version</label>
        <input id="sVer" name="graph_version" class="form-control form-control-sm input-narrow" value="<?= e((string)setting('wa_graph_version', '')) ?>" placeholder="<?= e(WhatsApp::graphVersion()) ?>">
        <p class="small text-body-secondary mb-0">Leave empty for the default. Change it only when Meta retires the version in use.</p>
      </div>
      <div class="card-header border-top"><h6>Team WhatsApp alerts</h6></div>
      <div class="card-body">
        <p class="small text-body-secondary">Team members with a mobile number and alerts on receive new-lead alerts, call reminders and customer requests. Team leaders and managers also get the “first call overdue” alert for their own team’s leads.</p>
        <?php foreach ($users as $u): ?>
          <div class="d-flex align-items-center gap-2 mb-2">
            <input type="hidden" name="team[<?= (int)$u['id'] ?>][alerts]" value="0">
            <input class="form-check-input mt-0" type="checkbox" name="team[<?= (int)$u['id'] ?>][alerts]" value="1" id="tu<?= (int)$u['id'] ?>"<?= checked((int)$u['wa_alerts']) ?> aria-label="WhatsApp alerts for <?= e($u['name']) ?>">
            <label class="small flex-fill text-truncate" for="tu<?= (int)$u['id'] ?>"><?= e($u['name']) ?></label>
            <?php if ($canUsers): ?><input name="team[<?= (int)$u['id'] ?>][phone]" class="form-control form-control-sm wa-team-phone" inputmode="tel" value="<?= e((string)$u['phone']) ?>" placeholder="Mobile" aria-label="Mobile of <?= e($u['name']) ?>">
            <?php else: ?><small class="text-body-secondary"><?= e($u['phone'] ?: 'no mobile') ?></small><?php endif; ?>
          </div>
        <?php endforeach; ?>
      </div>
      <div class="card-footer text-end"><button class="btn btn-primary btn-sm" type="submit">Save settings</button></div>
    </form>

    <div class="card">
      <div class="card-header"><h6>Recent connection log</h6></div>
      <ul class="list-unstyled small mb-0 wa-log">
        <?php foreach ($logs as $l): ?>
          <li><span class="badge-soft tone-<?= $l['status'] === 'ok' ? 'success' : 'danger' ?>"><?= e($l['status']) ?></span> <?= e($l['event']) ?><?= $l['message'] ? ' · ' . e(str_limit($l['message'], 90)) : '' ?><div class="text-body-secondary"><?= e(fdatetime($l['created_at'])) ?></div></li>
        <?php endforeach; ?>
        <?php if (!$logs): ?><li class="text-body-secondary">Nothing yet.</li><?php endif; ?>
      </ul>
    </div>
  </div>
</div>
