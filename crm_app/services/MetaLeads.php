<?php
declare(strict_types=1);

/**
 * Meta Lead Ads (Facebook and Instagram) through the official Graph API and webhooks.
 *
 * Flow: Meta calls hooks/meta -> the signature is checked -> the lead id is stored in
 * meta_webhook_events and Meta gets "200 OK" at once -> processQueue() (right after the reply where
 * the server allows it, otherwise the every-minute cron) fetches the lead from the Graph API, maps the
 * form answers, creates the lead through LeadService (same duplicate rules and round-robin as every
 * other source) and records it in meta_lead_imports, whose primary key is Meta's lead id, so the
 * same lead can never be imported twice. Failed fetches are retried after 1, 5, 15, 60 and 240
 * minutes, then shown as failed with the error; reconcile() fetches leads the webhook missed.
 *
 * Nothing here pretends to be connected: the status only becomes "connected" after a successful
 * connection test against Meta with the saved credentials.
 */
final class MetaLeads
{
    public const DEFAULT_VERSION = 'v23.0';
    private const BACKOFF_MINUTES = [1, 5, 15, 60, 240];

    /** CRM fields a Meta form question can fill. */
    public const CRM_FIELDS = [
        'full_name' => 'Full name', 'first_name' => 'First name', 'last_name' => 'Last name', 'mobile' => 'Mobile number', 'alt_mobile' => 'Alternate mobile',
        'email' => 'E-mail', 'city' => 'City', 'state' => 'State', 'pincode' => 'PIN code', 'address' => 'Address', 'company_name' => 'Company / gym name',
        'business_category' => 'Business category', 'product_interest' => 'Product interest (matched to the catalogue)', 'requirement' => 'Requirement',
        'estimated_budget' => 'Budget', 'purchase_timeline' => 'Purchase timeline', 'gym_type' => 'Gym type', 'gym_members' => 'Gym members', 'business_size' => 'Business size',
        'ignore' => 'Do not import',
    ];

    /** Test hook: replaces HTTP calls to Meta (fn(string $method, string $path, array $params): array{ok,body,error,code}). */
    public static ?Closure $http = null;

    // ----------------------------------------------------------------- config
    public static function config(): array
    {
        $row = DB::row("SELECT * FROM integrations WHERE provider = 'meta_lead_ads'");
        $cfg = $row && $row['config'] ? (json_decode(decrypt_secret($row['config']), true) ?: []) : [];
        return $cfg + ['enabled' => (bool)($row['is_enabled'] ?? false), 'status' => $row['status'] ?? 'not_configured',
            'last_error' => $row['last_error'] ?? null, 'last_synced_at' => $row['last_synced_at'] ?? null];
    }

    public static function saveConfig(array $cfg, bool $enabled, ?string $status = null): void
    {
        $keep = array_intersect_key($cfg, array_flip(['app_id', 'app_secret', 'page_id', 'page_access_token', 'graph_version', 'verify_token', 'default_source', 'instagram_source', 'reconcile']));
        $status ??= (!empty($keep['page_access_token']) && !empty($keep['app_secret']) && !empty($keep['verify_token'])) ? 'credentials_saved' : 'not_configured';
        DB::run('INSERT INTO integrations (provider, is_enabled, config, status) VALUES (?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE is_enabled = VALUES(is_enabled), config = VALUES(config), status = VALUES(status)',
            ['meta_lead_ads', $enabled ? 1 : 0, encrypt_secret(json_encode($keep)), $status]);
    }

    public static function setStatus(string $status, ?string $error = null): void
    {
        DB::run("UPDATE integrations SET status = ?, last_error = ? WHERE provider = 'meta_lead_ads'", [$status, $error ? mb_substr($error, 0, 1000) : null]);
    }

    public static function version(?array $cfg = null): string
    {
        $v = (string)(($cfg ?? self::config())['graph_version'] ?? '');
        return preg_match('/^v\d{1,2}\.\d$/', $v) ? $v : self::DEFAULT_VERSION;
    }

    /** X-Hub-Signature-256 check. Without an App Secret nothing is accepted. */
    public static function validSignature(string $raw, ?string $header, ?string $appSecret): bool
    {
        if (!$appSecret || !is_string($header) || !str_starts_with($header, 'sha256=')) {
            return false;
        }
        return hash_equals('sha256=' . hash_hmac('sha256', $raw, $appSecret), $header);
    }

    // ------------------------------------------------------------------ graph
    /** @return array{ok:bool, body:array, error:?string, code:int} */
    public static function graph(string $method, string $path, array $params = [], ?string $token = null): array
    {
        if (self::$http) {
            return (self::$http)($method, $path, $params + ($token ? ['access_token' => $token] : []));
        }
        if (!function_exists('curl_init')) {
            return ['ok' => false, 'body' => [], 'error' => 'The PHP cURL extension is not enabled on this server.', 'code' => 0];
        }
        $url = 'https://graph.facebook.com/' . self::version() . '/' . ltrim($path, '/');
        if ($token) {
            $params['access_token'] = $token;
            $params['appsecret_proof'] = ($secret = (string)(self::config()['app_secret'] ?? '')) !== '' ? hash_hmac('sha256', $token, $secret) : null;
            $params = array_filter($params, fn($v) => $v !== null);
        }
        $ch = curl_init();
        $opts = [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 20, CURLOPT_CONNECTTIMEOUT => 8];
        if ($method === 'GET') {
            $opts[CURLOPT_URL] = $url . '?' . http_build_query($params);
        } else {
            $opts[CURLOPT_URL] = $url;
            $opts[CURLOPT_POST] = true;
            $opts[CURLOPT_POSTFIELDS] = http_build_query($params);
        }
        curl_setopt_array($ch, $opts);
        $raw = curl_exec($ch);
        $http = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $cerr = curl_error($ch);
        curl_close($ch);
        if (!is_string($raw)) {
            return ['ok' => false, 'body' => [], 'error' => 'Could not reach Meta: ' . $cerr, 'code' => 0];
        }
        $body = json_decode($raw, true) ?: [];
        if ($http >= 400 || isset($body['error'])) {
            $e = $body['error'] ?? [];
            return ['ok' => false, 'body' => $body, 'error' => trim(($e['message'] ?? 'HTTP ' . $http) . (isset($e['code']) ? ' (code ' . $e['code'] . ')' : '')), 'code' => (int)($e['code'] ?? 0)];
        }
        return ['ok' => true, 'body' => $body, 'error' => null, 'code' => 0];
    }

    /** Page access token for a page: the synced page's own token, else the configured one. */
    public static function tokenFor(?string $pageId, ?array $cfg = null): ?string
    {
        if ($pageId) {
            $enc = DB::val('SELECT access_token FROM meta_pages WHERE page_id = ?', [$pageId]);
            if ($enc) {
                $t = decrypt_secret((string)$enc);
                if ($t) {
                    return $t;
                }
            }
        }
        $t = (string)(($cfg ?? self::config())['page_access_token'] ?? '');
        return $t !== '' ? $t : null;
    }

    // ---------------------------------------------------------------- webhook
    /**
     * Stores every leadgen change of a webhook body. Returns the number of new events.
     * Meta retries webhooks, so a lead id already known is ignored.
     */
    public static function enqueueWebhook(array $body, string $via = 'webhook'): int
    {
        $n = 0;
        foreach ($body['entry'] ?? [] as $entry) {
            foreach ($entry['changes'] ?? [] as $ch) {
                if (($ch['field'] ?? 'leadgen') !== 'leadgen') {
                    continue;
                }
                $v = $ch['value'] ?? [];
                $n += self::enqueue((string)($v['leadgen_id'] ?? ''), [
                    'page_id' => isset($v['page_id']) ? (string)$v['page_id'] : (isset($entry['id']) ? (string)$entry['id'] : null),
                    'form_id' => isset($v['form_id']) ? (string)$v['form_id'] : null, 'ad_id' => isset($v['ad_id']) ? (string)$v['ad_id'] : null,
                    'adgroup_id' => isset($v['adgroup_id']) ? (string)$v['adgroup_id'] : null,
                    'meta_created_at' => isset($v['created_time']) ? date('Y-m-d H:i:s', is_numeric($v['created_time']) ? (int)$v['created_time'] : (int)strtotime((string)$v['created_time'])) : null,
                ], $via, json_encode($ch, JSON_UNESCAPED_UNICODE)) ? 1 : 0;
            }
        }
        return $n;
    }

    public static function enqueue(string $leadgenId, array $meta, string $via, ?string $payload = null): bool
    {
        if (!preg_match('/^\d{1,30}$/', $leadgenId)) {
            return false;
        }
        if (self::known($leadgenId)) {
            return false;
        }
        // Meta sent it again after it had failed here: give the existing record a fresh start.
        if (DB::run("UPDATE meta_webhook_events SET status = 'pending', attempts = 0, next_attempt_at = NOW() WHERE leadgen_id = ? AND status = 'failed'", [$leadgenId])->rowCount()) {
            return true;
        }
        DB::insert('meta_webhook_events', array_merge(array_intersect_key($meta, array_flip(['page_id', 'form_id', 'ad_id', 'adgroup_id', 'meta_created_at'])), [
            'leadgen_id' => $leadgenId, 'via' => $via, 'status' => 'pending', 'next_attempt_at' => now(), 'payload' => $payload,
        ]));
        return true;
    }

    /** True when the lead is imported or already waiting (also recognises leads imported by the old webhook). */
    public static function known(string $leadgenId): bool
    {
        return (bool)DB::val('SELECT 1 FROM meta_lead_imports WHERE leadgen_id = ?', [$leadgenId])
            || (bool)DB::val("SELECT 1 FROM meta_webhook_events WHERE leadgen_id = ? AND status IN ('pending','processing','imported','duplicate')", [$leadgenId])
            || (bool)DB::val('SELECT 1 FROM leads WHERE external_ref = ?', ['meta:' . $leadgenId]);
    }

    // ------------------------------------------------------------------ queue
    /** Imports waiting leads. Safe to run in parallel: each event is claimed with an atomic update. */
    public static function processQueue(int $limit = 50): array
    {
        $out = ['imported' => 0, 'duplicate' => 0, 'retry' => 0, 'failed' => 0];
        // An event stuck in "processing" (server stopped mid-way) goes back to the queue.
        DB::run("UPDATE meta_webhook_events SET status = 'pending' WHERE status = 'processing' AND next_attempt_at < DATE_SUB(NOW(), INTERVAL 15 MINUTE)");
        $cfg = self::config();
        foreach (DB::col("SELECT id FROM meta_webhook_events WHERE status = 'pending' AND next_attempt_at <= NOW() ORDER BY id LIMIT " . (int)$limit) as $id) {
            $claimed = DB::run("UPDATE meta_webhook_events SET status = 'processing', attempts = attempts + 1, next_attempt_at = NOW() WHERE id = ? AND status = 'pending'", [$id])->rowCount();
            if (!$claimed) {
                continue;
            }
            $ev = DB::row('SELECT * FROM meta_webhook_events WHERE id = ?', [$id]);
            $r = self::importEvent($ev, $cfg);
            $out[$r]++;
        }
        if ($out['imported'] || $out['duplicate']) {
            DB::run("UPDATE integrations SET last_synced_at = NOW() WHERE provider = 'meta_lead_ads'");
        }
        return $out;
    }

    /** @return string imported|duplicate|retry|failed */
    private static function importEvent(array $ev, array $cfg): string
    {
        $leadgenId = (string)$ev['leadgen_id'];
        if ($existing = DB::row('SELECT lead_id FROM meta_lead_imports WHERE leadgen_id = ?', [$leadgenId])) {
            self::finish((int)$ev['id'], 'duplicate', $existing['lead_id'] ? (int)$existing['lead_id'] : null, 'Already imported.');
            return 'duplicate';
        }
        $token = self::tokenFor($ev['page_id'] ?? null, $cfg);
        if (!$token) {
            return self::retry($ev, 'No Page access token saved for page ' . ($ev['page_id'] ?: '?') . '.');
        }
        $full = 'id,created_time,field_data,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,form_id,platform,is_organic';
        $res = self::graph('GET', rawurlencode($leadgenId), ['fields' => $full], $token);
        if (!$res['ok'] && $res['code'] === 100) {
            // Ad names need ads permissions some accounts do not grant: fetch the essentials instead.
            $res = self::graph('GET', rawurlencode($leadgenId), ['fields' => 'id,created_time,field_data,ad_id,adset_id,campaign_id,form_id,platform'], $token);
        }
        if (!$res['ok']) {
            self::logError('fetch', 'Lead ' . $leadgenId . ': ' . $res['error']);
            return self::retry($ev, (string)$res['error']);
        }
        $lead = $res['body'];
        try {
            $mapped = self::map($lead, $ev, $cfg);
        } catch (DomainException $e) {
            self::logError('invalid', 'Lead ' . $leadgenId . ': ' . $e->getMessage(), json_encode($lead));
            self::finish((int)$ev['id'], 'failed', null, $e->getMessage(), true);
            return 'failed';
        }
        try {
            [$status, $leadId] = DB::txRetry(function () use ($lead, $ev, $mapped, $leadgenId) {
                // The primary key on leadgen_id makes the import idempotent even if two runs race.
                $ins = DB::run('INSERT IGNORE INTO meta_lead_imports (leadgen_id, page_id, form_id, ad_id, adset_id, campaign_id, campaign_name, adset_name, ad_name, platform, meta_created_at, field_data)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
                    $leadgenId, $ev['page_id'], $lead['form_id'] ?? $ev['form_id'], $lead['ad_id'] ?? $ev['ad_id'], $lead['adset_id'] ?? $ev['adgroup_id'], $lead['campaign_id'] ?? null,
                    $lead['campaign_name'] ?? null, $lead['adset_name'] ?? null, $lead['ad_name'] ?? null, $mapped['platform'], $mapped['created_at'],
                    json_encode($lead['field_data'] ?? [], JSON_UNESCAPED_UNICODE),
                ])->rowCount();
                if (!$ins) {
                    return ['duplicate', (int)DB::val('SELECT lead_id FROM meta_lead_imports WHERE leadgen_id = ?', [$leadgenId]) ?: null];
                }
                try {
                    $res = LeadService::create($mapped['data'], ['method' => 'meta', 'external_ref' => 'meta:' . $leadgenId, 'created_at' => $mapped['created_at'], 'note' => $mapped['note']]);
                    $leadId = $res['id'];
                    $status = 'imported';
                } catch (DomainException $e) {
                    // Duplicate mode "block": the enquiry is added to the existing lead instead of a new record.
                    $dup = LeadService::duplicates($mapped['data']['mobile'], $mapped['data']['email']);
                    $first = array_values(array_filter($dup, fn($d) => $d['type'] === 'lead'))[0] ?? null;
                    if (!$first) {
                        throw $e;
                    }
                    $leadId = (int)$first['id'];
                    $status = 'duplicate';
                    log_activity($leadId, null, 'note', 'Repeat enquiry from a ' . ucfirst($mapped['platform']) . ' lead form (Meta lead ' . $leadgenId . ').' . ($mapped['note'] ? "\n" . $mapped['note'] : ''), ['meta_lead' => $leadgenId], null, null, null);
                    if ($owner = DB::val('SELECT assigned_to FROM leads WHERE id = ?', [$leadId])) {
                        Notifier::send((int)$owner, 'lead_assigned', 'Repeat enquiry: ' . $first['name'], 'Submitted a ' . ucfirst($mapped['platform']) . ' lead form again.', Notifier::link('leads/view', ['id' => $leadId]));
                    }
                }
                DB::run('UPDATE meta_lead_imports SET lead_id = ? WHERE leadgen_id = ?', [$leadId, $leadgenId]);
                if (!empty($mapped['product_interest_id'])) {
                    DB::run('UPDATE leads SET product_interest_id = COALESCE(product_interest_id, ?) WHERE id = ?', [$mapped['product_interest_id'], $leadId]);
                }
                return [$status, $leadId];
            });
        } catch (Throwable $e) {
            self::logError('import', 'Lead ' . $leadgenId . ': ' . $e->getMessage());
            return self::retry($ev, $e->getMessage());
        }
        self::finish((int)$ev['id'], $status, $leadId, null);
        DB::insert('integration_logs', ['provider' => 'meta_lead_ads', 'event' => 'lead', 'status' => 'ok',
            'message' => ($status === 'imported' ? 'Imported ' : 'Repeat enquiry for ') . DB::val('SELECT lead_code FROM leads WHERE id = ?', [$leadId]) . ' (' . $mapped['platform'] . ', Meta lead ' . $leadgenId . ')']);
        return $status;
    }

    private static function finish(int $eventId, string $status, ?int $leadId, ?string $error, bool $final = false): void
    {
        DB::run('UPDATE meta_webhook_events SET status = ?, lead_id = ?, last_error = ?, processed_at = NOW()' . ($final ? ', next_attempt_at = DATE_ADD(NOW(), INTERVAL 100 YEAR)' : '') . ' WHERE id = ?',
            [$status, $leadId, $error ? mb_substr($error, 0, 500) : null, $eventId]);
    }

    private static function retry(array $ev, string $error): string
    {
        $attempt = (int)$ev['attempts']; // already counted for this run
        if ($attempt > count(self::BACKOFF_MINUTES)) {
            // Given up for now; the "retry" job tries again every 6 hours, up to 10 attempts in total.
            DB::run("UPDATE meta_webhook_events SET status = 'failed', last_error = ?, processed_at = NOW(), next_attempt_at = DATE_ADD(NOW(), INTERVAL 6 HOUR) WHERE id = ?", [mb_substr($error, 0, 500), $ev['id']]);
            DB::run("UPDATE integrations SET last_error = ? WHERE provider = 'meta_lead_ads'", [mb_substr($error, 0, 1000)]);
            return 'failed';
        }
        DB::run("UPDATE meta_webhook_events SET status = 'pending', last_error = ?, next_attempt_at = DATE_ADD(NOW(), INTERVAL ? MINUTE) WHERE id = ?",
            [mb_substr($error, 0, 500), self::BACKOFF_MINUTES[$attempt - 1] ?? 240, $ev['id']]);
        return 'retry';
    }

    /** Cron "retry": failed imports get another chance every 6 hours (10 attempts in total). Admin retry: any failed event now. */
    public static function retryFailed(?int $eventId = null, bool $now = false): int
    {
        if ($eventId || $now) {
            return DB::run("UPDATE meta_webhook_events SET status = 'pending', attempts = 0, next_attempt_at = NOW() WHERE status = 'failed'" . ($eventId ? ' AND id = ' . (int)$eventId : ''))->rowCount();
        }
        return DB::run("UPDATE meta_webhook_events SET status = 'pending' WHERE status = 'failed' AND attempts < 10 AND next_attempt_at <= NOW()")->rowCount();
    }

    private static function logError(string $event, string $message, ?string $payload = null): void
    {
        DB::insert('integration_logs', ['provider' => 'meta_lead_ads', 'event' => $event, 'status' => 'error', 'message' => mb_substr($message, 0, 255), 'payload' => $payload]);
    }

    // ---------------------------------------------------------------- mapping
    /** form answers -> lead fields, using the form's own mapping first, then the default one. */
    public static function map(array $lead, array $ev, array $cfg): array
    {
        $formId = (string)($lead['form_id'] ?? $ev['form_id'] ?? '');
        $rules = DB::pairs("SELECT meta_field, crm_field FROM meta_field_mappings WHERE form_id = '' ORDER BY id");
        if ($formId !== '') {
            $rules = array_merge($rules, DB::pairs('SELECT meta_field, crm_field FROM meta_field_mappings WHERE form_id = ? ORDER BY id', [$formId]));
        }
        $rules = array_change_key_case($rules, CASE_LOWER);
        $in = [];
        $extra = [];
        $product = null;
        foreach ($lead['field_data'] ?? [] as $fd) {
            $name = strtolower(trim((string)($fd['name'] ?? '')));
            $value = trim(implode(', ', array_map('strval', (array)($fd['values'] ?? []))));
            if ($name === '' || $value === '') {
                continue;
            }
            $target = $rules[$name] ?? null;
            if ($target === 'ignore') {
                continue;
            }
            if ($target === 'product_interest') {
                $product = $value;
                $extra[] = self::label($name) . ': ' . $value;
                continue;
            }
            if ($target && isset(self::CRM_FIELDS[$target])) {
                $in[$target] = isset($in[$target]) && $target === 'requirement' ? $in[$target] . "\n" . $value : $value;
                continue;
            }
            $extra[] = self::label($name) . ': ' . $value;   // unmapped question: kept in the requirement, nothing is lost
        }
        $name = $in['full_name'] ?? trim(($in['first_name'] ?? '') . ' ' . ($in['last_name'] ?? ''));
        unset($in['first_name'], $in['last_name']);
        $in['full_name'] = $name !== '' ? $name : 'Meta lead ' . substr((string)$lead['id'], -6);
        if (empty($in['mobile'])) {
            throw new DomainException('The form answer has no phone number. Add a phone question to the form, or map the right question to Mobile number.');
        }
        $platform = match (strtolower((string)($lead['platform'] ?? ''))) {
            'ig', 'instagram' => 'instagram',
            'fb', 'facebook' => 'facebook',
            default => 'facebook',
        };
        $sourceName = $platform === 'instagram'
            ? (((string)($cfg['instagram_source'] ?? '')) ?: 'Instagram Ads')
            : (((string)($cfg['default_source'] ?? '')) ?: 'Facebook Ads');
        $in['requirement'] = trim(($in['requirement'] ?? '') . ($extra ? "\n" . implode("\n", $extra) : '')) ?: null;
        $in += [
            'source_id' => DB::val('SELECT id FROM lead_sources WHERE name = ?', [$sourceName]) ?: DB::val("SELECT id FROM lead_sources WHERE name = 'Facebook Ads'"),
            'platform' => $platform === 'instagram' ? 'Instagram' : 'Facebook', 'marketing_channel' => 'Paid Social',
            'utm_source' => $platform, 'utm_medium' => 'paid_social',
            'campaign_name' => $lead['campaign_name'] ?? null, 'adset_name' => $lead['adset_name'] ?? null, 'ad_name' => $lead['ad_name'] ?? null,
        ];
        if (!empty($lead['campaign_id']) || !empty($lead['campaign_name'])) {
            $in['campaign_id'] = DB::val('SELECT id FROM campaigns WHERE external_id = ? OR (? <> \'\' AND name = ?) ORDER BY id DESC LIMIT 1',
                [(string)($lead['campaign_id'] ?? ''), (string)($lead['campaign_name'] ?? ''), (string)($lead['campaign_name'] ?? '')]) ?: null;
        }
        [$data, $errors] = LeadService::clean($in);
        if ($errors) {
            throw new DomainException(implode(' ', $errors));
        }
        $productId = $product !== null ? self::matchProduct($product) : null;
        if ($productId) {
            $data['product_interest_id'] = $productId;
        }
        $created = !empty($lead['created_time']) ? date('Y-m-d H:i:s', (int)strtotime((string)$lead['created_time'])) : ($ev['meta_created_at'] ?? null);
        return ['data' => $data, 'platform' => $platform, 'created_at' => $created, 'product_interest_id' => $productId,
            'note' => 'Received from a ' . ucfirst($platform) . ' lead form' . (!empty($lead['campaign_name']) ? ' (campaign ' . $lead['campaign_name'] . ')' : '') . '.'];
    }

    /** Catalogue product for a form answer: exact name or SKU first, then a single partial match. */
    public static function matchProduct(string $answer): ?int
    {
        $answer = trim($answer);
        if ($answer === '') {
            return null;
        }
        $id = DB::val("SELECT id FROM products WHERE status = 'active' AND (name = ? OR sku = ?) ORDER BY id LIMIT 1", [$answer, $answer]);
        if ($id) {
            return (int)$id;
        }
        $ids = DB::col("SELECT id FROM products WHERE status = 'active' AND name LIKE ? ORDER BY id LIMIT 2", ['%' . str_replace(['%', '_'], ['\\%', '\\_'], $answer) . '%']);
        return count($ids) === 1 ? (int)$ids[0] : null;
    }

    private static function label(string $metaField): string
    {
        return ucfirst(trim(str_replace('_', ' ', rtrim($metaField, '?')))) ?: $metaField;
    }

    // ------------------------------------------------------------- reconcile
    /** Fetches leads from each active form since the last check and queues those the webhook missed. */
    public static function reconcile(int $maxPagesPerForm = 5): array
    {
        $cfg = self::config();
        if (!$cfg['enabled'] || ($cfg['reconcile'] ?? '1') !== '1' || $cfg['status'] !== 'connected') {
            return ['skipped' => 'Meta is not connected or reconciliation is off.'];
        }
        $found = 0;
        $errors = 0;
        foreach (DB::all("SELECT form_id, page_id FROM meta_lead_forms WHERE status = 'ACTIVE'") as $f) {
            $token = self::tokenFor($f['page_id'], $cfg);
            if (!$token) {
                continue;
            }
            $since = (int)setting('meta_cursor_' . $f['form_id'], (string)(time() - 86400));
            $max = $since;
            $params = ['fields' => 'id,created_time', 'limit' => 100,
                'filtering' => json_encode([['field' => 'time_created', 'operator' => 'GREATER_THAN', 'value' => $since - 3600]])];
            $path = rawurlencode((string)$f['form_id']) . '/leads';
            for ($page = 0; $page < $maxPagesPerForm; $page++) {
                $res = self::graph('GET', $path, $params, $token);
                if (!$res['ok']) {
                    $errors++;
                    self::logError('reconcile', 'Form ' . $f['form_id'] . ': ' . $res['error']);
                    break;
                }
                foreach ($res['body']['data'] ?? [] as $l) {
                    $ts = (int)strtotime((string)($l['created_time'] ?? ''));
                    $max = max($max, $ts);
                    if (self::enqueue((string)$l['id'], ['page_id' => $f['page_id'], 'form_id' => $f['form_id'], 'meta_created_at' => $ts ? date('Y-m-d H:i:s', $ts) : null], 'reconcile')) {
                        $found++;
                    }
                }
                $after = $res['body']['paging']['cursors']['after'] ?? null;
                if (!$after || empty($res['body']['paging']['next'])) {
                    break;
                }
                $params['after'] = $after;
            }
            setting_set('meta_cursor_' . $f['form_id'], (string)$max);
        }
        setting_set('meta_last_reconcile', now());
        return ['missed_leads_queued' => $found, 'errors' => $errors];
    }

    // --------------------------------------------------------- admin actions
    /** Checks the saved credentials against Meta. Only a full pass marks the integration connected. */
    public static function testConnection(): array
    {
        $cfg = self::config();
        $checks = [];
        $ok = true;
        $token = (string)($cfg['page_access_token'] ?? '');
        if ($token === '' || empty($cfg['app_secret']) || empty($cfg['verify_token'])) {
            self::setStatus('not_configured', 'Save the App Secret, verify token and Page access token first.');
            return [false, [['fail', 'Save the App Secret, verify token and Page access token first.']]];
        }
        $me = self::graph('GET', 'me', ['fields' => 'id,name'], $token);
        if ($me['ok']) {
            $checks[] = ['ok', 'Token works for: ' . ($me['body']['name'] ?? '?') . ' (' . ($me['body']['id'] ?? '?') . ')'];
        } else {
            $checks[] = ['fail', 'Meta rejected the token: ' . $me['error']];
            $ok = false;
        }
        if (!empty($cfg['app_id']) && $ok) {
            $dbg = self::graph('GET', 'debug_token', ['input_token' => $token, 'access_token' => $cfg['app_id'] . '|' . $cfg['app_secret']]);
            if ($dbg['ok']) {
                $d = $dbg['body']['data'] ?? [];
                $scopes = $d['scopes'] ?? [];
                $need = ['leads_retrieval', 'pages_manage_metadata', 'pages_show_list', 'pages_read_engagement'];
                $missing = array_values(array_diff($need, $scopes));
                $checks[] = [empty($d['is_valid']) ? 'fail' : 'ok', 'Token valid: ' . (!empty($d['is_valid']) ? 'yes' : 'no') . (!empty($d['expires_at']) ? ', expires ' . date('d M Y', (int)$d['expires_at']) : ', does not expire')];
                $checks[] = [$missing ? 'fail' : 'ok', $missing ? 'Missing permissions: ' . implode(', ', $missing) : 'Permissions present: ' . implode(', ', $need)];
                $ok = $ok && !empty($d['is_valid']) && !$missing;
            } else {
                $checks[] = ['warn', 'Could not inspect the token (check the App ID and App Secret): ' . $dbg['error']];
            }
        } elseif (empty($cfg['app_id']) && $ok) {
            $checks[] = ['warn', 'Add the App ID to check the token’s permissions and expiry.'];
        }
        if (!empty($cfg['page_id']) && $ok) {
            $pg = self::graph('GET', rawurlencode((string)$cfg['page_id']), ['fields' => 'id,name'], self::tokenFor((string)$cfg['page_id'], $cfg));
            $checks[] = [$pg['ok'] ? 'ok' : 'fail', $pg['ok'] ? 'Page reachable: ' . ($pg['body']['name'] ?? $cfg['page_id']) : 'Page ' . $cfg['page_id'] . ' not reachable: ' . $pg['error']];
            $ok = $ok && $pg['ok'];
        }
        self::setStatus($ok ? 'connected' : 'error', $ok ? null : implode(' ', array_column(array_filter($checks, fn($c) => $c[0] === 'fail'), 1)));
        return [$ok, $checks];
    }

    /** Stores the Page(s) the token can manage, each with its own Page token when Meta gives one. */
    public static function fetchPages(): array
    {
        $cfg = self::config();
        $token = (string)($cfg['page_access_token'] ?? '');
        $pages = [];
        $acc = self::graph('GET', 'me/accounts', ['fields' => 'id,name,access_token', 'limit' => 100], $token);
        if ($acc['ok'] && !empty($acc['body']['data'])) {
            foreach ($acc['body']['data'] as $p) {
                $pages[(string)$p['id']] = [(string)($p['name'] ?? ''), (string)($p['access_token'] ?? '')];
            }
        } else {
            $me = self::graph('GET', 'me', ['fields' => 'id,name'], $token);
            if (!$me['ok']) {
                throw new DomainException('Meta did not return any Page: ' . ($acc['error'] ?: $me['error']));
            }
            $pages[(string)$me['body']['id']] = [(string)($me['body']['name'] ?? ''), $token];
        }
        foreach ($pages as $id => [$name, $pt]) {
            DB::run('INSERT INTO meta_pages (page_id, name, access_token, synced_at) VALUES (?, ?, ?, NOW())
                     ON DUPLICATE KEY UPDATE name = VALUES(name), access_token = VALUES(access_token), synced_at = NOW()', [$id, $name, $pt !== '' ? encrypt_secret($pt) : null]);
        }
        return $pages ? array_map(fn($p) => $p[0], $pages) : [];
    }

    /** Lead forms of every stored Page. */
    public static function syncForms(): int
    {
        $n = 0;
        foreach (DB::all('SELECT page_id FROM meta_pages') as $p) {
            $res = self::graph('GET', rawurlencode((string)$p['page_id']) . '/leadgen_forms', ['fields' => 'id,name,status,leads_count,questions', 'limit' => 100], self::tokenFor((string)$p['page_id']));
            if (!$res['ok']) {
                throw new DomainException('Page ' . $p['page_id'] . ': ' . $res['error']);
            }
            foreach ($res['body']['data'] ?? [] as $f) {
                $q = array_map(fn($x) => ['key' => $x['key'] ?? '', 'label' => $x['label'] ?? '', 'type' => $x['type'] ?? ''], $f['questions'] ?? []);
                DB::run('INSERT INTO meta_lead_forms (form_id, page_id, name, status, leads_count, questions, synced_at) VALUES (?, ?, ?, ?, ?, ?, NOW())
                         ON DUPLICATE KEY UPDATE page_id = VALUES(page_id), name = VALUES(name), status = VALUES(status), leads_count = VALUES(leads_count), questions = VALUES(questions), synced_at = NOW()',
                    [(string)$f['id'], $p['page_id'], mb_substr((string)($f['name'] ?? ''), 0, 200), (string)($f['status'] ?? ''), isset($f['leads_count']) ? (int)$f['leads_count'] : null, json_encode($q, JSON_UNESCAPED_UNICODE)]);
                $n++;
            }
        }
        return $n;
    }

    /** Subscribes this app to the leadgen webhook of every stored Page. */
    public static function subscribe(): array
    {
        $out = [];
        foreach (DB::all('SELECT page_id, name FROM meta_pages') as $p) {
            $res = self::graph('POST', rawurlencode((string)$p['page_id']) . '/subscribed_apps', ['subscribed_fields' => 'leadgen'], self::tokenFor((string)$p['page_id']));
            $ok = $res['ok'] && !empty($res['body']['success']);
            DB::run('UPDATE meta_pages SET subscribed = ? WHERE page_id = ?', [$ok ? 1 : 0, $p['page_id']]);
            $out[] = [$ok ? 'ok' : 'fail', ($p['name'] ?: $p['page_id']) . ': ' . ($ok ? 'subscribed to new leads' : $res['error'])];
        }
        return $out;
    }

    /** Imports the newest lead of a form now (use after creating a test lead with Meta's Lead Ads Testing Tool). */
    public static function testRetrieval(string $formId): array
    {
        $f = DB::row('SELECT * FROM meta_lead_forms WHERE form_id = ?', [$formId]) ?? throw new DomainException('Sync the lead forms first.');
        $res = self::graph('GET', rawurlencode($formId) . '/leads', ['fields' => 'id,created_time', 'limit' => 1], self::tokenFor((string)$f['page_id']));
        if (!$res['ok']) {
            throw new DomainException('Meta: ' . $res['error']);
        }
        $l = $res['body']['data'][0] ?? null;
        if (!$l) {
            throw new DomainException('This form has no leads yet. Create a test lead with Meta’s Lead Ads Testing Tool, then try again.');
        }
        $leadgenId = (string)$l['id'];
        if (!self::known($leadgenId)) {
            self::enqueue($leadgenId, ['page_id' => $f['page_id'], 'form_id' => $formId], 'test');
        }
        self::processQueue(10);
        $ev = DB::row('SELECT * FROM meta_webhook_events WHERE leadgen_id = ? ORDER BY id DESC LIMIT 1', [$leadgenId]);
        $imp = DB::row('SELECT i.*, l.lead_code, l.full_name FROM meta_lead_imports i LEFT JOIN leads l ON l.id = i.lead_id WHERE i.leadgen_id = ?', [$leadgenId]);
        return ['leadgen_id' => $leadgenId, 'event' => $ev, 'import' => $imp];
    }

    /** Switches the integration off and removes every saved token. History and mappings are kept. */
    public static function disconnect(): void
    {
        $cfg = self::config();
        unset($cfg['page_access_token'], $cfg['app_secret']);
        self::saveConfig($cfg, false, 'disabled');
        DB::run('UPDATE meta_pages SET access_token = NULL, subscribed = 0');
    }

    // -------------------------------------------------------------- dashboard
    public static function stats(?string $from = null, ?string $to = null): array
    {
        $w = '1=1';
        $p = [];
        if ($from) {
            $w .= ' AND i.imported_at >= ?';
            $p[] = $from . ' 00:00:00';
        }
        if ($to) {
            $w .= ' AND i.imported_at <= ?';
            $p[] = $to . ' 23:59:59';
        }
        $imp = DB::row("SELECT COUNT(*) total, SUM(i.platform = 'facebook') facebook, SUM(i.platform = 'instagram') instagram, SUM(DATE(i.imported_at) = CURDATE()) today
            FROM meta_lead_imports i WHERE $w", $p);
        $ev = DB::pairs('SELECT status, COUNT(*) FROM meta_webhook_events GROUP BY status');
        return [
            'total' => (int)$imp['total'], 'facebook' => (int)$imp['facebook'], 'instagram' => (int)$imp['instagram'], 'today' => (int)$imp['today'],
            'imported' => (int)($ev['imported'] ?? 0), 'waiting' => (int)($ev['pending'] ?? 0) + (int)($ev['processing'] ?? 0),
            'failed' => (int)($ev['failed'] ?? 0), 'duplicates' => (int)($ev['duplicate'] ?? 0),
            'last_lead' => DB::val('SELECT MAX(imported_at) FROM meta_lead_imports'), 'last_reconcile' => setting('meta_last_reconcile', ''),
        ];
    }
}
