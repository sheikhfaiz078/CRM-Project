<?php
declare(strict_types=1);

// Meta Lead Ads: signature, queue, Graph retrieval (simulated), mapping, source, idempotency, retries, reconcile.
// The Graph API is replaced by a fake: these tests prove the CRM side only, not a live Meta connection.
DB::run('UPDATE users SET in_round_robin = 0');
setting_set('assignment_mode', 'round_robin');
setting_set('duplicate_mode', 'warn');
foreach (DB::col("SELECT setting_key FROM company_settings WHERE setting_key LIKE 'dist_pool_%'") as $k) {
    setting_set((string)$k, '0');
}
$tl = T::user('Meta Leader', 'team_leader');
$e1 = T::user('Meta Exec One', 'sales_executive', $tl, ['in_round_robin' => 1]);
$e2 = T::user('Meta Exec Two', 'sales_executive', $tl, ['in_round_robin' => 1]);
DB::run('DELETE FROM meta_webhook_events');
DB::run('DELETE FROM meta_lead_imports');
MetaLeads::saveConfig(['app_id' => '1234567890', 'app_secret' => 'test-secret', 'page_access_token' => 'PAGE-TOKEN', 'verify_token' => 'verify-me', 'page_id' => '111'], true);
$productId = (int)DB::val("SELECT id FROM products WHERE status = 'active' ORDER BY id LIMIT 1");
$productName = $productId ? (string)DB::val('SELECT name FROM products WHERE id = ?', [$productId]) : '';
DB::run("INSERT INTO meta_field_mappings (form_id, meta_field, crm_field) VALUES ('900', 'which_product_are_you_interested_in?', 'product_interest'), ('900', 'your_gym_name', 'company_name')
         ON DUPLICATE KEY UPDATE crm_field = VALUES(crm_field)");

// Signature
$raw = '{"object":"page"}';
T::ok(MetaLeads::validSignature($raw, 'sha256=' . hash_hmac('sha256', $raw, 'test-secret'), 'test-secret'), 'Valid X-Hub-Signature-256 is accepted');
T::ok(!MetaLeads::validSignature($raw, 'sha256=' . hash_hmac('sha256', $raw, 'wrong'), 'test-secret'), 'Signature made with another secret is refused');
T::ok(!MetaLeads::validSignature($raw, null, 'test-secret'), 'Missing signature is refused');
T::ok(!MetaLeads::validSignature($raw, 'sha256=abc', null), 'Without an App Secret nothing is accepted');

// Fake Graph API
$leads = [
    '5001' => ['id' => '5001', 'created_time' => '2026-12-01T04:00:00+0000', 'platform' => 'fb', 'form_id' => '900', 'ad_id' => 'A1', 'adset_id' => 'S1', 'campaign_id' => 'C1', 'campaign_name' => 'Winter Gym Offer',
        'field_data' => [['name' => 'full_name', 'values' => ['Rohit Kale']], ['name' => 'phone_number', 'values' => ['+919812345671']], ['name' => 'email', 'values' => ['ROHIT@example.com']],
            ['name' => 'city', 'values' => ['Nagpur']], ['name' => 'which_product_are_you_interested_in?', 'values' => [$productName ?: 'Treadmill']], ['name' => 'your_gym_name', 'values' => ['Kale Fitness']],
            ['name' => 'when_do_you_plan_to_buy?', 'values' => ['This month']]]],
    '5002' => ['id' => '5002', 'created_time' => '2026-12-01T04:05:00+0000', 'platform' => 'ig', 'form_id' => '901',
        'field_data' => [['name' => 'first_name', 'values' => ['Sana']], ['name' => 'last_name', 'values' => ['Shaikh']], ['name' => 'phone_number', 'values' => ['9812345672']]]],
    '5003' => ['id' => '5003', 'created_time' => '2026-12-01T04:10:00+0000', 'platform' => 'fb', 'form_id' => '901',
        'field_data' => [['name' => 'full_name', 'values' => ['Rohit Kale']], ['name' => 'phone_number', 'values' => ['+91 98123 45671']]]],
    '5004' => ['id' => '5004', 'platform' => 'fb', 'form_id' => '901', 'field_data' => [['name' => 'full_name', 'values' => ['No Phone']]]],
];
$calls = [];
$down = false;
MetaLeads::$http = function (string $method, string $path, array $params) use (&$leads, &$calls, &$down): array {
    $calls[] = $method . ' ' . $path;
    if ($down) {
        return ['ok' => false, 'body' => [], 'error' => 'Service temporarily unavailable (code 2)', 'code' => 2];
    }
    if (($params['access_token'] ?? '') !== 'PAGE-TOKEN') {
        return ['ok' => false, 'body' => [], 'error' => 'Invalid OAuth access token (code 190)', 'code' => 190];
    }
    if (isset($leads[$path])) {
        return ['ok' => true, 'body' => $leads[$path], 'error' => null, 'code' => 0];
    }
    if ($path === '900/leads') {
        return ['ok' => true, 'body' => ['data' => [['id' => '5001', 'created_time' => '2026-12-01T04:00:00+0000'], ['id' => '5005', 'created_time' => '2026-12-01T05:00:00+0000']]], 'error' => null, 'code' => 0];
    }
    return ['ok' => false, 'body' => [], 'error' => 'Unsupported get request (code 100)', 'code' => 100];
};
$leads['5005'] = ['id' => '5005', 'created_time' => '2026-12-01T05:00:00+0000', 'platform' => 'ig', 'form_id' => '900', 'field_data' => [['name' => 'full_name', 'values' => ['Missed By Webhook']], ['name' => 'phone_number', 'values' => ['9812345675']]]];

$hook = fn(string $id, string $form) => ['object' => 'page', 'entry' => [['id' => '111', 'time' => time(), 'changes' => [['field' => 'leadgen', 'value' => ['leadgen_id' => $id, 'page_id' => '111', 'form_id' => $form, 'created_time' => time()]]]]]];

T::eq(1, MetaLeads::enqueueWebhook($hook('5001', '900')), 'Webhook event is queued');
T::eq(0, MetaLeads::enqueueWebhook($hook('5001', '900')), 'The same webhook sent again by Meta is ignored');
$r = MetaLeads::processQueue();
T::eq(1, $r['imported'], 'Queued lead is fetched from the Graph API and imported');
$imp = DB::row("SELECT * FROM meta_lead_imports WHERE leadgen_id = '5001'");
$lead = DB::row('SELECT l.*, s.name src FROM leads l JOIN lead_sources s ON s.id = l.source_id WHERE l.id = ?', [$imp['lead_id'] ?? 0]);
T::ok($lead !== null, 'Lead record created');
if ($lead) {
    T::eq(['Rohit Kale', '9812345671', 'rohit@example.com', 'Nagpur', 'Kale Fitness'], [$lead['full_name'], $lead['mobile_norm'], $lead['email'], $lead['city'], $lead['company_name']], 'Standard and form-specific fields are mapped');
    T::eq('Facebook Ads', $lead['src'], 'Facebook lead gets source Facebook Ads');
    T::eq('Winter Gym Offer', $lead['campaign_name'], 'Campaign name is saved');
    T::ok(str_contains((string)$lead['requirement'], 'When do you plan to buy: This month'), 'Unmapped questions are kept in the requirement', $lead['requirement']);
    if ($productId) {
        T::eq($productId, (int)$lead['product_interest_id'], 'Product answer is matched to the catalogue');
    }
    T::ok(in_array((int)$lead['assigned_to'], [$e1, $e2], true), 'Meta lead is assigned by the same round-robin');
    T::ok((bool)DB::val("SELECT 1 FROM lead_first_call_sla WHERE lead_id = ? AND status = 'open'", [$lead['id']]), 'First-call SLA starts for the Meta lead');
    T::eq('meta:5001', $lead['external_ref'], 'Meta lead id stored on the lead');
}
T::eq(['facebook', 'C1', 'S1', 'A1', '900'], [$imp['platform'], $imp['campaign_id'], $imp['adset_id'], $imp['ad_id'], $imp['form_id']], 'Source tracking ids are stored');

MetaLeads::enqueueWebhook($hook('5002', '901'));
MetaLeads::processQueue();
$ig = DB::row("SELECT l.full_name, s.name src, l.platform FROM meta_lead_imports i JOIN leads l ON l.id = i.lead_id JOIN lead_sources s ON s.id = l.source_id WHERE i.leadgen_id = '5002'");
T::eq(['Sana Shaikh', 'Instagram Ads', 'Instagram'], [$ig['full_name'] ?? null, $ig['src'] ?? null, $ig['platform'] ?? null], 'Instagram lead: first + last name joined, source Instagram Ads');
$owners = array_map('intval', DB::col("SELECT l.assigned_to FROM meta_lead_imports i JOIN leads l ON l.id = i.lead_id WHERE i.leadgen_id IN ('5001','5002') ORDER BY i.leadgen_id"));
T::ok(count(array_unique($owners)) === 2, 'Two Meta leads went to two different executives', $owners);

// Same person enquires again (new Meta lead id): separate enquiry, linked
MetaLeads::enqueueWebhook($hook('5003', '901'));
MetaLeads::processQueue();
$second = DB::row("SELECT l.id, l.duplicate_of, l.duplicate_status FROM meta_lead_imports i JOIN leads l ON l.id = i.lead_id WHERE i.leadgen_id = '5003'");
T::ok($second && (int)$second['duplicate_of'] === (int)($lead['id'] ?? 0) && $second['duplicate_status'] === 'pending', 'Repeat enquiry is a separate lead linked to the first one', $second);

// Duplicate mode "block": no new lead, added to the existing one
setting_set('duplicate_mode', 'block');
$leads['5006'] = ['id' => '5006', 'platform' => 'fb', 'form_id' => '901', 'field_data' => [['name' => 'full_name', 'values' => ['Rohit K']], ['name' => 'phone_number', 'values' => ['9812345671']]]];
$before = (int)DB::val('SELECT COUNT(*) FROM leads');
MetaLeads::enqueueWebhook($hook('5006', '901'));
$r = MetaLeads::processQueue();
T::eq([1, $before], [$r['duplicate'], (int)DB::val('SELECT COUNT(*) FROM leads')], "Duplicate mode 'block': repeat enquiry is added to the existing lead");
setting_set('duplicate_mode', 'warn');

// Invalid answer: failed with a clear reason, no retry storm
MetaLeads::enqueueWebhook($hook('5004', '901'));
MetaLeads::processQueue();
$ev = DB::row("SELECT * FROM meta_webhook_events WHERE leadgen_id = '5004'");
T::eq('failed', $ev['status'], 'Lead without a phone number is marked failed');
T::ok(str_contains((string)$ev['last_error'], 'no phone number'), 'Reason is shown', $ev['last_error']);

// Graph API down: logged and retried with back-off, then failed, then retried by the retry job
$leads['5007'] = ['id' => '5007', 'platform' => 'fb', 'form_id' => '901', 'field_data' => [['name' => 'full_name', 'values' => ['Later Lead']], ['name' => 'phone_number', 'values' => ['9812345677']]]];
MetaLeads::enqueueWebhook($hook('5007', '901'));
$down = true;
$logsBefore = (int)DB::val("SELECT COUNT(*) FROM integration_logs WHERE provider = 'meta_lead_ads' AND status = 'error'");
MetaLeads::processQueue();
$ev = DB::row("SELECT * FROM meta_webhook_events WHERE leadgen_id = '5007'");
T::eq(['pending', 1], [$ev['status'], (int)$ev['attempts']], 'Failed Graph request stays queued for a retry');
T::ok(strtotime($ev['next_attempt_at']) > time(), 'Retry waits (back-off)');
T::ok((int)DB::val("SELECT COUNT(*) FROM integration_logs WHERE provider = 'meta_lead_ads' AND status = 'error'") > $logsBefore, 'Failed request is logged');
for ($i = 0; $i < 6; $i++) {
    DB::run("UPDATE meta_webhook_events SET next_attempt_at = NOW() WHERE leadgen_id = '5007' AND status = 'pending'");
    MetaLeads::processQueue();
}
T::eq('failed', DB::val("SELECT status FROM meta_webhook_events WHERE leadgen_id = '5007'"), 'After 6 attempts the lead shows as failed');
$down = false;
DB::run("UPDATE meta_webhook_events SET next_attempt_at = NOW() WHERE leadgen_id = '5007'");
T::eq(1, MetaLeads::retryFailed(), 'Retry job puts the failed lead back in the queue');
MetaLeads::processQueue();
T::eq('imported', DB::val("SELECT status FROM meta_webhook_events WHERE leadgen_id = '5007'"), 'It imports once Meta answers again');

// Wrong token: error from Meta is kept on the event
MetaLeads::saveConfig(['app_secret' => 'test-secret', 'page_access_token' => 'EXPIRED', 'verify_token' => 'verify-me'], true);
$leads['5008'] = $leads['5007'];
$leads['5008']['id'] = '5008';
MetaLeads::enqueueWebhook($hook('5008', '901'));
MetaLeads::processQueue();
T::ok(str_contains((string)DB::val("SELECT last_error FROM meta_webhook_events WHERE leadgen_id = '5008'"), 'code 190'), "Meta's token error is recorded on the lead event");
MetaLeads::saveConfig(['app_id' => '1234567890', 'app_secret' => 'test-secret', 'page_access_token' => 'PAGE-TOKEN', 'verify_token' => 'verify-me', 'page_id' => '111'], true);

// Reconciliation finds the lead the webhook missed, skips the one already imported
MetaLeads::setStatus('connected');
DB::run("INSERT INTO meta_lead_forms (form_id, page_id, name, status) VALUES ('900', '111', 'Winter offer form', 'ACTIVE') ON DUPLICATE KEY UPDATE status = 'ACTIVE'");
setting_set('meta_cursor_900', (string)(time() - 86400));
$r = MetaLeads::reconcile();
T::eq(1, $r['missed_leads_queued'] ?? null, 'Reconciliation queues only the lead the webhook missed');
MetaLeads::processQueue();
T::eq('imported', DB::val("SELECT status FROM meta_webhook_events WHERE leadgen_id = '5005'"), 'Missed lead is imported');
T::eq(1, (int)DB::val("SELECT COUNT(*) FROM meta_lead_imports WHERE leadgen_id = '5001'"), 'Lead 5001 still imported exactly once');

$st = MetaLeads::stats();
T::ok($st['facebook'] >= 1 && $st['instagram'] >= 1 && $st['failed'] >= 1, 'Dashboard counts Facebook, Instagram and failed leads', $st);
MetaLeads::$http = null;
