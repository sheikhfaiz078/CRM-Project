<?php
declare(strict_types=1);

/**
 * Public, unauthenticated endpoints. Each one is verified independently:
 *  - hooks/lead      : website / landing-page forms, API key + rate limit + honeypot
 *  - hooks/meta      : Meta Lead Ads webhook, verify token + X-Hub-Signature-256
 *  - hooks/whatsapp  : WhatsApp Cloud API webhook, verify token + signature
 * Nothing runs unless the matching integration is enabled in Settings.
 */
final class HooksController extends Controller
{
    private function integration(string $provider): array
    {
        $row = DB::row('SELECT * FROM integrations WHERE provider = ?', [$provider]);
        $cfg = $row && $row['config'] ? (json_decode(decrypt_secret($row['config']), true) ?: []) : [];
        return [(bool)($row['is_enabled'] ?? false), $cfg];
    }

    private function log(string $provider, string $event, string $status, string $message = '', ?string $payload = null): void
    {
        DB::insert('integration_logs', ['provider' => $provider, 'event' => $event, 'status' => $status, 'message' => mb_substr($message, 0, 255), 'payload' => $payload !== null ? mb_substr($payload, 0, 20000) : null]);
    }

    private function reply(array $data, int $code = 200): never
    {
        http_response_code($code);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode($data);
        exit;
    }

    // ------------------------------------------------------------- website
    public function lead(): void
    {
        [$enabled, $cfg] = $this->integration('website_form');
        $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
        if (!empty($cfg['allowed_origin']) && $origin !== '' && rtrim($origin, '/') === rtrim($cfg['allowed_origin'], '/')) {
            header('Access-Control-Allow-Origin: ' . $origin);
            header('Access-Control-Allow-Headers: Content-Type, X-Api-Key');
            header('Access-Control-Allow-Methods: POST, OPTIONS');
            header('Vary: Origin');
        }
        if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
            http_response_code(204);
            exit;
        }
        if (!is_post()) {
            $this->reply(['ok' => false, 'message' => 'POST required.'], 405);
        }
        if (!$enabled || empty($cfg['api_key'])) {
            $this->reply(['ok' => false, 'message' => 'Lead capture is not enabled.'], 403);
        }
        $raw = file_get_contents('php://input') ?: '';
        $in = str_contains($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') ? (json_decode($raw, true) ?: []) : $_POST;
        $key = $_SERVER['HTTP_X_API_KEY'] ?? ($in['api_key'] ?? '');
        if (!is_string($key) || !hash_equals((string)$cfg['api_key'], $key)) {
            $this->log('website_form', 'lead', 'denied', 'Invalid API key from ' . client_ip());
            $this->reply(['ok' => false, 'message' => 'Invalid API key.'], 401);
        }
        $recent = (int)DB::val("SELECT COUNT(*) FROM integration_logs WHERE provider = 'website_form' AND message LIKE ? AND created_at > DATE_SUB(NOW(), INTERVAL 1 HOUR)", ['%' . client_ip() . '%']);
        if ($recent > 60) {
            $this->reply(['ok' => false, 'message' => 'Too many submissions. Try again later.'], 429);
        }
        if (!empty($in['website']) || !empty($in['hp_field'])) {
            $this->log('website_form', 'lead', 'spam', 'Honeypot filled from ' . client_ip());
            $this->reply(['ok' => true]);
        }
        $map = [
            'full_name' => $in['full_name'] ?? $in['name'] ?? null, 'mobile' => $in['mobile'] ?? $in['phone'] ?? null, 'email' => $in['email'] ?? null,
            'company_name' => $in['company_name'] ?? $in['company'] ?? null, 'city' => $in['city'] ?? null, 'state' => $in['state'] ?? null,
            'requirement' => $in['requirement'] ?? $in['message'] ?? null, 'estimated_budget' => $in['estimated_budget'] ?? $in['budget'] ?? null,
            'customer_category' => $in['customer_category'] ?? null, 'utm_source' => $in['utm_source'] ?? null, 'utm_medium' => $in['utm_medium'] ?? null,
            'utm_campaign' => $in['utm_campaign'] ?? null, 'campaign_name' => $in['campaign_name'] ?? null, 'landing_page' => $in['landing_page'] ?? ($_SERVER['HTTP_REFERER'] ?? null),
            'platform' => 'Website', 'marketing_channel' => $in['utm_medium'] ?? null ? 'Paid Search' : 'Organic Search',
        ];
        $map = array_map(fn($v) => is_scalar($v) ? (string)$v : null, $map);
        $sourceName = (string)($cfg['default_source'] ?? 'Website');
        $map['source_id'] = DB::val('SELECT id FROM lead_sources WHERE name = ?', [$sourceName]) ?: DB::val("SELECT id FROM lead_sources WHERE name = 'Website'");
        [$data, $errors] = LeadService::clean($map);
        if ($errors) {
            $this->log('website_form', 'lead', 'invalid', implode(' ', $errors) . ' (' . client_ip() . ')');
            $this->reply(['ok' => false, 'message' => 'Please provide a name and a valid mobile number.', 'errors' => $errors], 422);
        }
        if (setting('duplicate_mode', 'warn') === 'block' && ($dups = LeadService::duplicates($data['mobile'], $data['email']))) {
            $first = $dups[0];
            if ($first['type'] === 'lead') {
                log_activity($first['id'], null, 'note', 'Repeat enquiry received from the website form: ' . str_limit((string)$data['requirement'], 300), [], null, null, null);
                if ($owner = DB::val('SELECT assigned_to FROM leads WHERE id = ?', [$first['id']])) {
                    Notifier::send((int)$owner, 'lead_assigned', 'Repeat enquiry: ' . $first['name'], 'Submitted the website form again.', Notifier::link('leads/view', ['id' => $first['id']]));
                }
            }
            $this->log('website_form', 'lead', 'ok', 'Repeat enquiry for ' . $first['code'] . ' from ' . client_ip());
            $this->reply(['ok' => true, 'lead_code' => $first['code'], 'duplicate' => true]);
        }
        Auth::actAsSystem();
        $res = LeadService::create($data, ['method' => 'api']);
        $this->log('website_form', 'lead', 'ok', 'Created ' . $res['code'] . ' from ' . client_ip());
        $this->reply(['ok' => true, 'lead_code' => $res['code']]);
    }

    // ---------------------------------------------------------------- meta
    private function verifySubscription(array $cfg): void
    {
        if (($_SERVER['REQUEST_METHOD'] ?? '') === 'GET') {
            $mode = $_GET['hub_mode'] ?? $_GET['hub.mode'] ?? '';
            $token = $_GET['hub_verify_token'] ?? $_GET['hub.verify_token'] ?? '';
            if ($mode === 'subscribe' && !empty($cfg['verify_token']) && is_string($token) && hash_equals((string)$cfg['verify_token'], $token)) {
                header('Content-Type: text/plain');
                echo (string)($_GET['hub_challenge'] ?? $_GET['hub.challenge'] ?? '');
                exit;
            }
            http_response_code(403);
            exit;
        }
    }

    private function verifySignature(array $cfg, string $raw): bool
    {
        if (empty($cfg['app_secret'])) {
            return true;
        }
        $sig = $_SERVER['HTTP_X_HUB_SIGNATURE_256'] ?? '';
        return is_string($sig) && hash_equals('sha256=' . hash_hmac('sha256', $raw, (string)$cfg['app_secret']), $sig);
    }

    public function meta(): void
    {
        [$enabled, $cfg] = $this->integration('meta_lead_ads');
        if (!$enabled) {
            http_response_code(404);
            exit;
        }
        $this->verifySubscription($cfg);
        $raw = file_get_contents('php://input') ?: '';
        if (!$this->verifySignature($cfg, $raw)) {
            $this->log('meta_lead_ads', 'webhook', 'denied', 'Bad signature');
            $this->reply(['ok' => false], 401);
        }
        $body = json_decode($raw, true) ?: [];
        $created = 0;
        Auth::actAsSystem();
        foreach ($body['entry'] ?? [] as $entry) {
            foreach ($entry['changes'] ?? [] as $ch) {
                $leadgenId = (string)($ch['value']['leadgen_id'] ?? '');
                if ($leadgenId === '' || DB::val('SELECT 1 FROM leads WHERE external_ref = ?', ['meta:' . $leadgenId])) {
                    continue;
                }
                $url = 'https://graph.facebook.com/' . WhatsApp::GRAPH_VERSION . '/' . rawurlencode($leadgenId) . '?fields=field_data,campaign_name,adset_name,ad_name,platform,created_time&access_token=' . rawurlencode((string)$cfg['page_access_token']);
                $ctx = stream_context_create(['http' => ['timeout' => 15, 'ignore_errors' => true]]);
                $resp = function_exists('curl_init') ? $this->curlGet($url) : @file_get_contents($url, false, $ctx);
                $lead = $resp ? json_decode($resp, true) : null;
                if (!$lead || isset($lead['error'])) {
                    $this->log('meta_lead_ads', 'fetch', 'error', 'Lead ' . $leadgenId . ': ' . ($lead['error']['message'] ?? 'no response'));
                    DB::run("UPDATE integrations SET last_error = ? WHERE provider = 'meta_lead_ads'", [$lead['error']['message'] ?? 'Graph API request failed']);
                    continue;
                }
                $f = [];
                foreach ($lead['field_data'] ?? [] as $fd) {
                    $f[strtolower((string)$fd['name'])] = (string)($fd['values'][0] ?? '');
                }
                $platform = strtolower((string)($lead['platform'] ?? '')) === 'ig' ? 'Instagram' : 'Facebook';
                $sourceName = (string)($cfg['default_source'] ?? ($platform === 'Instagram' ? 'Instagram Ads' : 'Facebook Ads'));
                $in = [
                    'full_name' => $f['full_name'] ?? trim(($f['first_name'] ?? '') . ' ' . ($f['last_name'] ?? '')) ?: 'Facebook lead',
                    'mobile' => $f['phone_number'] ?? $f['phone'] ?? '', 'email' => $f['email'] ?? null, 'city' => $f['city'] ?? null, 'state' => $f['state'] ?? null,
                    'company_name' => $f['company_name'] ?? null, 'requirement' => implode("\n", array_map(fn($k, $v) => $k . ': ' . $v, array_keys($f), $f)),
                    'campaign_name' => $lead['campaign_name'] ?? null, 'adset_name' => $lead['adset_name'] ?? null, 'ad_name' => $lead['ad_name'] ?? null,
                    'platform' => $platform, 'marketing_channel' => 'Paid Social', 'utm_source' => strtolower($platform), 'utm_medium' => 'paid_social',
                    'source_id' => DB::val('SELECT id FROM lead_sources WHERE name = ?', [$sourceName]),
                ];
                if (!empty($lead['campaign_name'])) {
                    $in['campaign_id'] = DB::val('SELECT id FROM campaigns WHERE name = ? OR external_id = ? ORDER BY id DESC LIMIT 1', [$lead['campaign_name'], (string)($ch['value']['campaign_id'] ?? '')]) ?: null;
                }
                [$data, $errors] = LeadService::clean($in);
                if ($errors) {
                    $this->log('meta_lead_ads', 'lead', 'invalid', 'Lead ' . $leadgenId . ': ' . implode(' ', $errors), json_encode($lead));
                    continue;
                }
                try {
                    $res = LeadService::create($data, ['method' => 'api', 'external_ref' => 'meta:' . $leadgenId, 'created_at' => !empty($lead['created_time']) ? date('Y-m-d H:i:s', strtotime($lead['created_time'])) : null]);
                    $created++;
                    $this->log('meta_lead_ads', 'lead', 'ok', 'Created ' . $res['code']);
                } catch (Throwable $e) {
                    $this->log('meta_lead_ads', 'lead', 'error', $e->getMessage());
                }
            }
        }
        DB::run("UPDATE integrations SET last_synced_at = NOW() WHERE provider = 'meta_lead_ads'");
        $this->reply(['ok' => true, 'created' => $created]);
    }

    private function curlGet(string $url): ?string
    {
        $ch = curl_init($url);
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15]);
        $r = curl_exec($ch);
        curl_close($ch);
        return is_string($r) ? $r : null;
    }

    // ------------------------------------------------------------ whatsapp
    /**
     * WhatsApp Cloud API webhook: delivery receipts and incoming messages.
     * Incoming: de-duplicated (Meta retries), unknown numbers become leads
     * (Settings), the 24-hour window and unread count are tracked, running
     * "stop on reply" automations end, the owner is alerted, then the
     * self-service bot answers.
     */
    public function whatsapp(): void
    {
        [$enabled, $cfg] = $this->integration('whatsapp_cloud');
        if (!$enabled && empty($cfg['verify_token'])) {
            http_response_code(404);
            exit;
        }
        $this->verifySubscription($cfg);
        if (!$enabled) {
            $this->reply(['ok' => true, 'ignored' => 'not connected']);
        }
        $raw = file_get_contents('php://input') ?: '';
        if (!$this->verifySignature($cfg, $raw)) {
            $this->log('whatsapp_cloud', 'webhook', 'denied', 'Bad signature');
            $this->reply(['ok' => false], 401);
        }
        $body = json_decode($raw, true) ?: [];
        Auth::actAsSystem();
        foreach ($body['entry'] ?? [] as $entry) {
            foreach ($entry['changes'] ?? [] as $ch) {
                $v = $ch['value'] ?? [];
                foreach ($v['statuses'] ?? [] as $st) {
                    $status = in_array($st['status'] ?? '', ['sent', 'delivered', 'read', 'failed'], true) ? $st['status'] : null;
                    if ($status && !empty($st['id'])) {
                        $err = $st['errors'][0] ?? null;
                        $msg = $err ? trim(($err['title'] ?? '') . (isset($err['error_data']['details']) ? ': ' . $err['error_data']['details'] : '')) : null;
                        // Never move a status backwards (receipts can arrive out of order).
                        DB::run("UPDATE whatsapp_messages SET status = ?, error_message = COALESCE(?, error_message) WHERE provider_message_id = ?
                                 AND FIELD(status, 'prepared','opened','queued','sent','delivered','read','failed') < FIELD(?, 'prepared','opened','queued','sent','delivered','read','failed')",
                            [$status, $msg !== null ? mb_substr($msg, 0, 255) : null, $st['id'], $status]);
                    }
                }
                $profiles = [];
                foreach ($v['contacts'] ?? [] as $c) {
                    if (!empty($c['wa_id'])) {
                        $profiles[preg_replace('/\D+/', '', (string)$c['wa_id'])] = (string)($c['profile']['name'] ?? '');
                    }
                }
                foreach ($v['messages'] ?? [] as $m) {
                    try {
                        $this->inbound($m, $profiles);
                    } catch (Throwable $e) {
                        $this->log('whatsapp_cloud', 'inbound', 'error', $e->getMessage());
                        app_log('error', 'WhatsApp inbound: ' . $e->getMessage());
                    }
                }
            }
        }
        $this->reply(['ok' => true]);
    }

    private function inbound(array $m, array $profiles): void
    {
        $from = preg_replace('/\D+/', '', (string)($m['from'] ?? '')) ?? '';
        if ($from === '' || (!empty($m['id']) && DB::val('SELECT 1 FROM whatsapp_messages WHERE provider_message_id = ? LIMIT 1', [$m['id']]))) {
            return;
        }
        [$text, $choice, $media] = self::messageText($m);
        $isReaction = ($media['type'] ?? '') === 'reaction';
        $isNew = !DB::val('SELECT 1 FROM wa_contacts WHERE wa_id = ?', [$from]);
        $profile = trim((string)($profiles[$from] ?? ''));
        $contact = WhatsApp::touchContact($from, $profile !== '' ? ['profile_name' => mb_substr($profile, 0, 120)] : []);
        // Store the message first: a lead created from it below starts its automations AFTER this message,
        // so the message that created the lead never counts as a "reply" that stops them.
        $msgId = WhatsApp::log(['lead_id' => $contact['lead_id'] ? (int)$contact['lead_id'] : null, 'customer_id' => $contact['customer_id'] ? (int)$contact['customer_id'] : null,
            'user_id' => $contact['user_id'] ? (int)$contact['user_id'] : null, 'phone' => '+' . $from, 'wa_id' => $from,
            'body' => $text, 'channel' => 'cloud_api', 'source' => 'inbound', 'direction' => 'in', 'status' => 'delivered', 'provider' => 'whatsapp_cloud',
            'provider_message_id' => $m['id'] ?? null, 'sent_by' => null,
            'media_type' => $media['type'] ?? null, 'media_id' => $media['id'] ?? null, 'media_mime' => $media['mime'] ?? null, 'media_name' => $media['name'] ?? null]);
        // Photos, voice notes, videos and documents are fetched now; if Meta is slow, the inbox retries when the message is opened.
        if ($msgId && in_array($media['type'] ?? '', WhatsApp::MEDIA_TYPES, true) && !empty($media['id'])) {
            try {
                if ($file = WhatsApp::downloadMedia((string)$media['id'], (string)($media['mime'] ?? ''))) {
                    DB::update('whatsapp_messages', ['media_path' => $file['path'], 'media_size' => $file['size'], 'media_mime' => mb_substr($file['mime'], 0, 100)], 'id = ?', [$msgId]);
                }
            } catch (Throwable $e) {
                app_log('warning', 'WhatsApp media download: ' . $e->getMessage());
            }
        }
        $newLead = false;
        if (!$contact['lead_id'] && !$contact['customer_id'] && !$contact['user_id'] && setting('wa_auto_lead', '1') === '1') {
            $mobile = strlen($from) === 12 && str_starts_with($from, '91') ? substr($from, 2) : '+' . $from;
            [$data, $errors] = LeadService::clean(['full_name' => $profile !== '' ? $profile : 'WhatsApp +' . $from, 'mobile' => $mobile, 'requirement' => $text,
                'platform' => 'WhatsApp', 'marketing_channel' => 'Direct', 'source_id' => DB::val("SELECT id FROM lead_sources WHERE name = 'WhatsApp'") ?: null]);
            if (!$errors) {
                try {
                    $res = LeadService::create($data, ['method' => 'whatsapp', 'note' => 'Lead created from an incoming WhatsApp message.']);
                    $contact = WhatsApp::touchContact($from, ['lead_id' => $res['id']]);
                    $newLead = true;
                } catch (Throwable $e) {
                    $this->log('whatsapp_cloud', 'lead', 'error', 'Could not create a lead for +' . $from . ': ' . $e->getMessage());
                }
            }
        }
        $leadId = $contact['lead_id'] ? (int)$contact['lead_id'] : null;
        $custId = $contact['customer_id'] ? (int)$contact['customer_id'] : ($leadId ? ((int)DB::val('SELECT customer_id FROM leads WHERE id = ?', [$leadId]) ?: null) : null);
        if ($msgId) {
            DB::update('whatsapp_messages', ['lead_id' => $leadId, 'customer_id' => $custId], 'id = ?', [$msgId]);
        }
        DB::run('UPDATE wa_contacts SET unread = unread + 1, last_inbound_at = NOW(), last_message_at = NOW() WHERE wa_id = ?', [$from]);
        if ($leadId || $custId) {
            log_activity($leadId, $custId, 'whatsapp', 'WhatsApp message received: ' . str_limit($text, 300), [], null, null, null);
            if (!$newLead) {
                WaAutomation::onReply($leadId, $custId);
            }
            $owner = (int)($leadId ? DB::val('SELECT assigned_to FROM leads WHERE id = ?', [$leadId]) : DB::val('SELECT account_manager_id FROM customers WHERE id = ?', [$custId]));
            if ($owner && !$newLead && !$isReaction) {
                $who = $leadId ? DB::val('SELECT full_name FROM leads WHERE id = ?', [$leadId]) : DB::val('SELECT name FROM customers WHERE id = ?', [$custId]);
                Notifier::send($owner, 'whatsapp_message', 'WhatsApp from ' . $who, str_limit($text, 140), Notifier::link('whatsapp', ['wa' => $from]));
            }
        }
        $contact = DB::row('SELECT * FROM wa_contacts WHERE wa_id = ?', [$from]) ?? $contact;
        if (!$isReaction) {
            WaBot::handle($contact, $text, $choice, $isNew);
        }
    }

    /**
     * @return array{0:string, 1:?string, 2:array} readable text, the id of a tapped menu option,
     *         and media details (type, id, mime, name) for photos, files, locations and reactions
     */
    private static function messageText(array $m): array
    {
        $type = (string)($m['type'] ?? 'text');
        switch ($type) {
            case 'text':
                return [(string)($m['text']['body'] ?? ''), null, []];
            case 'interactive':
                $r = $m['interactive']['list_reply'] ?? $m['interactive']['button_reply'] ?? [];
                return [(string)($r['title'] ?? '[option]'), isset($r['id']) ? (string)$r['id'] : null, []];
            case 'button':
                return [(string)($m['button']['text'] ?? '[button]'), isset($m['button']['payload']) ? (string)$m['button']['payload'] : null, []];
            case 'location':
                $l = $m['location'] ?? [];
                $label = trim(($l['name'] ?? '') . ' ' . ($l['address'] ?? ''));
                return ['📍 ' . ($label !== '' ? $label : 'Location'), null, ['type' => 'location', 'name' => isset($l['latitude'], $l['longitude']) ? (float)$l['latitude'] . ',' . (float)$l['longitude'] : null]];
            case 'reaction':
                $emoji = (string)($m['reaction']['emoji'] ?? '');
                return [$emoji !== '' ? $emoji : '(reaction removed)', null, ['type' => 'reaction', 'id' => (string)($m['reaction']['message_id'] ?? '')]];
            case 'contacts':
                $c = $m['contacts'][0] ?? [];
                return [trim('👤 ' . ($c['name']['formatted_name'] ?? 'Contact card') . ' ' . ($c['phones'][0]['phone'] ?? '')), null, []];
            case 'image':
            case 'video':
            case 'document':
            case 'audio':
            case 'sticker':
                $d = $m[$type] ?? [];
                $name = isset($d['filename']) ? mb_substr(basename((string)$d['filename']), 0, 255) : null;
                $caption = trim((string)($d['caption'] ?? ''));
                return [$caption !== '' ? $caption : WhatsApp::mediaLabel($type, $name, !empty($d['voice'])), null,
                    ['type' => $type, 'id' => (string)($d['id'] ?? ''), 'mime' => (string)($d['mime_type'] ?? ''), 'name' => $name]];
        }
        return ['[' . $type . ']', null, []];
    }
}
