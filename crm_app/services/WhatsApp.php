<?php
declare(strict_types=1);

/**
 * WhatsApp communication.
 *
 * 1. Click-to-chat (always available): opens wa.me with a prepared message.
 *    The CRM records it as "Opened in WhatsApp" – never as "sent", because
 *    the CRM cannot know whether the user pressed Send.
 * 2. WhatsApp Business Platform – Cloud API (official, Meta). Active once the
 *    number is connected (Connect with Facebook, or token + phone number ID).
 *    A message is "sent" only when the API returns a message id; delivery and
 *    read receipts arrive through the webhook (hooks/whatsapp).
 *
 * WhatsApp rules the code follows:
 *  - Business-initiated messages (automations, reminders, team alerts) must
 *    use a template that Meta has APPROVED.
 *  - Free text and interactive menus are only allowed within 24 hours of the
 *    contact's last message to us (the customer-service window).
 *  - Template variables may not contain new lines, tabs or long runs of spaces.
 */
final class WhatsApp
{
    public const GRAPH_VERSION = 'v23.0';

    // ------------------------------------------------------------------ basics
    public static function render(string $body, array $vars): string
    {
        $repl = [];
        foreach ($vars as $k => $v) {
            $repl['{' . $k . '}'] = (string)$v;
        }
        $repl['{company}'] ??= (string)setting('company_name', '');
        $repl['{agent}'] ??= (string)(Auth::user()['name'] ?? '');
        return strtr($body, $repl);
    }

    public static function link(string $phone, string $text = ''): string
    {
        return 'https://wa.me/' . wa_number($phone) . ($text !== '' ? '?text=' . rawurlencode($text) : '');
    }

    public static function graphVersion(): string
    {
        $v = (string)(setting('wa_graph_version', '') ?: config('wa_graph_version', ''));
        return preg_match('/^v\d+\.\d+$/', $v) ? $v : self::GRAPH_VERSION;
    }

    /** Graph API host. Only overridden in config.php for local testing against a mock server. */
    private static function graphBase(): string
    {
        return rtrim((string)config('wa_graph_base', 'https://graph.facebook.com'), '/');
    }

    public static function config(): array
    {
        $row = DB::row("SELECT * FROM integrations WHERE provider = 'whatsapp_cloud'");
        $cfg = $row && $row['config'] ? (json_decode(decrypt_secret($row['config']), true) ?: []) : [];
        if (empty($cfg['waba_id']) && !empty($cfg['business_account_id'])) {
            $cfg['waba_id'] = $cfg['business_account_id'];
        }
        return ['enabled' => $row && (int)$row['is_enabled'] && !empty($cfg['access_token']) && !empty($cfg['phone_number_id'])] + $cfg;
    }

    public static function saveConfig(array $cfg, bool $enabled, ?string $error = null): void
    {
        unset($cfg['enabled']);
        if (!empty($cfg['waba_id'])) {
            $cfg['business_account_id'] = $cfg['waba_id'];
        }
        $status = $enabled ? 'connected' : (empty($cfg['access_token']) ? 'not_configured' : 'error');
        DB::run('INSERT INTO integrations (provider, is_enabled, config, status, last_error) VALUES (?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE is_enabled = VALUES(is_enabled), config = VALUES(config), status = VALUES(status), last_error = VALUES(last_error)',
            ['whatsapp_cloud', $enabled ? 1 : 0, encrypt_secret(json_encode($cfg)), $status, $error]);
    }

    public static function cloudReady(): bool
    {
        return self::config()['enabled'];
    }

    // --------------------------------------------------------------- Graph API
    /**
     * Calls the Graph API. GET params go in the query string, POST params as JSON.
     * $token: null = the connected business token, '' = no Authorization header.
     * @return array{ok:bool, code:int, body:array, error:?string}
     */
    public static function graph(string $method, string $path, array $params = [], ?string $token = null): array
    {
        if (!function_exists('curl_init')) {
            return ['ok' => false, 'code' => 0, 'body' => [], 'error' => 'The PHP cURL extension is required for WhatsApp.'];
        }
        $token ??= (string)(self::config()['access_token'] ?? '');
        $url = self::graphBase() . '/' . self::graphVersion() . '/' . ltrim($path, '/');
        $headers = ['Accept: application/json'];
        if ($token !== '') {
            $headers[] = 'Authorization: Bearer ' . $token;
        }
        $opts = [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 20, CURLOPT_CONNECTTIMEOUT => 8, CURLOPT_PROTOCOLS => CURLPROTO_HTTPS | CURLPROTO_HTTP];
        $method = strtoupper($method);
        if ($method === 'GET') {
            $url .= $params ? (str_contains($url, '?') ? '&' : '?') . http_build_query($params) : '';
        } else {
            $headers[] = 'Content-Type: application/json';
            $opts[CURLOPT_CUSTOMREQUEST] = $method;
            $opts[CURLOPT_POSTFIELDS] = json_encode($params ?: new stdClass(), JSON_UNESCAPED_UNICODE);
        }
        $opts[CURLOPT_HTTPHEADER] = $headers;
        $ch = curl_init($url);
        curl_setopt_array($ch, $opts);
        $resp = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $cerr = curl_error($ch);
        curl_close($ch);
        $body = is_string($resp) ? (json_decode($resp, true) ?: []) : [];
        $ok = $code >= 200 && $code < 300 && !isset($body['error']);
        $error = $ok ? null : ($cerr ?: (string)($body['error']['error_user_msg'] ?? $body['error']['message'] ?? ('HTTP ' . $code)));
        $logPath = preg_replace('/(access_token|client_secret|code|input_token)=[^&]+/', '$1=***', strtok($path, '?') ?: $path);
        DB::insert('integration_logs', ['provider' => 'whatsapp_cloud', 'event' => mb_substr($method . ' ' . $logPath, 0, 60), 'status' => $ok ? 'ok' : 'error',
            'message' => mb_substr((string)$error, 0, 255), 'payload' => is_string($resp) ? mb_substr(preg_replace('/"access_token"\s*:\s*"[^"]+"/', '"access_token":"***"', $resp), 0, 5000) : null]);
        return ['ok' => $ok, 'code' => $code, 'body' => $body, 'error' => $error];
    }

    // --------------------------------------------------------------- contacts
    public static function waId(?string $phone): string
    {
        return mb_substr(wa_number($phone), 0, 20);
    }

    /** Creates/updates the conversation record for a number and links it to a lead / customer / team member. */
    public static function touchContact(string $waId, array $fields = []): array
    {
        $row = DB::row('SELECT * FROM wa_contacts WHERE wa_id = ?', [$waId]);
        if (!$row || (!$row['lead_id'] && !$row['customer_id'] && !$row['user_id'])) {
            // New number, or one not yet matched (e.g. a lead was created later with this mobile).
            $norm = normalize_mobile($waId);
            $lead = DB::row('SELECT id, customer_id FROM leads WHERE mobile_norm = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1', [$norm]);
            $custId = $lead['customer_id'] ?? DB::val('SELECT id FROM customers WHERE mobile_norm = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1', [$norm]);
            $userId = DB::val("SELECT id FROM users WHERE is_active = 1 AND phone IS NOT NULL AND phone <> '' AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', ''), 10) = ? LIMIT 1", [$norm]);
            if (!$row) {
                DB::run('INSERT IGNORE INTO wa_contacts (wa_id, lead_id, customer_id, user_id) VALUES (?, ?, ?, ?)', [$waId, $lead['id'] ?? null, $custId ?: null, $userId ?: null]);
            } elseif ($lead || $custId || $userId) {
                DB::update('wa_contacts', ['lead_id' => $lead['id'] ?? null, 'customer_id' => $custId ?: null, 'user_id' => $userId ?: null], 'wa_id = ?', [$waId]);
            }
            $row = DB::row('SELECT * FROM wa_contacts WHERE wa_id = ?', [$waId]);
        }
        if ($fields) {
            DB::update('wa_contacts', $fields, 'wa_id = ?', [$waId]);
            $row = array_merge($row, $fields);
        }
        return $row;
    }

    /** True while the 24-hour customer-service window is open (free text and menus allowed). */
    public static function inWindow(string $waId): bool
    {
        return (bool)DB::val('SELECT 1 FROM wa_contacts WHERE wa_id = ? AND last_inbound_at > DATE_SUB(NOW(), INTERVAL 24 HOUR)', [$waId]);
    }

    public static function optedOut(string $waId): bool
    {
        return (bool)DB::val('SELECT 1 FROM wa_contacts WHERE wa_id = ? AND opted_out_at IS NOT NULL', [$waId]);
    }

    // ---------------------------------------------------------------- sending
    /** Template variables: no new lines / tabs / runs of spaces, never empty, sensible length. */
    public static function param(mixed $v, int $max = 200): string
    {
        $s = trim(preg_replace('/\s+/u', ' ', (string)$v) ?? '');
        if ($s === '') {
            return '-';
        }
        return mb_strlen($s) > $max ? rtrim(mb_substr($s, 0, $max - 1)) . '…' : $s;
    }

    public static function fillTemplate(string $body, array $params): string
    {
        return preg_replace_callback('/\{\{(\d+)\}\}/', fn($m) => (string)($params[(int)$m[1] - 1] ?? $m[0]), $body) ?? $body;
    }

    /**
     * Sends an approved template. $tpl = wa_templates row. $log: lead_id, customer_id, user_id, run_id, source.
     * @return array{ok:bool, id:?string, error:?string}
     */
    public static function sendTemplate(string $to, array $tpl, array $params, array $log = []): array
    {
        $params = array_map(fn($p) => self::param($p), array_values($params));
        $template = ['name' => $tpl['name'], 'language' => ['code' => $tpl['language'] ?: 'en']];
        if ($params) {
            $template['components'] = [['type' => 'body', 'parameters' => array_map(fn($p) => ['type' => 'text', 'text' => $p], $params)]];
        }
        return self::deliver($to, ['type' => 'template', 'template' => $template], self::fillTemplate((string)$tpl['body'], $params), $log + ['template_name' => $tpl['name']]);
    }

    /** Free text: only inside the 24-hour window. */
    public static function sendText(string $to, string $text, array $log = []): array
    {
        return self::deliver($to, ['type' => 'text', 'text' => ['preview_url' => true, 'body' => mb_substr($text, 0, 4096)]], $text, $log);
    }

    /** Interactive list menu (up to 10 rows): only inside the 24-hour window. $rows = [id => [title, description]]. */
    public static function sendList(string $to, string $body, string $button, array $rows, array $log = []): array
    {
        $list = [];
        foreach ($rows as $id => [$title, $desc]) {
            $list[] = ['id' => (string)$id, 'title' => mb_substr($title, 0, 24), 'description' => mb_substr($desc, 0, 72)];
        }
        $payload = ['type' => 'interactive', 'interactive' => ['type' => 'list', 'body' => ['text' => mb_substr($body, 0, 1024)],
            'action' => ['button' => mb_substr($button, 0, 20), 'sections' => [['title' => 'Options', 'rows' => $list]]]]];
        $plain = $body . "\n" . implode("\n", array_map(fn($r) => '• ' . $r['title'], $list));
        return self::deliver($to, $payload, $plain, $log);
    }

    private static function deliver(string $to, array $message, string $display, array $log): array
    {
        $cfg = self::config();
        $waId = self::waId($to);
        $base = ['phone' => $to, 'wa_id' => $waId, 'body' => $display, 'channel' => 'cloud_api', 'provider' => 'whatsapp_cloud'] + $log;
        if (!$cfg['enabled']) {
            $err = 'WhatsApp is not connected.';
            self::log($base + ['status' => 'failed', 'error' => $err]);
            return ['ok' => false, 'id' => null, 'error' => $err];
        }
        if (strlen($waId) < 10) {
            self::log($base + ['status' => 'failed', 'error' => 'Invalid mobile number.']);
            return ['ok' => false, 'id' => null, 'error' => 'Invalid mobile number.'];
        }
        $res = self::graph('POST', rawurlencode((string)$cfg['phone_number_id']) . '/messages', ['messaging_product' => 'whatsapp', 'recipient_type' => 'individual', 'to' => $waId] + $message);
        $id = $res['ok'] ? (string)($res['body']['messages'][0]['id'] ?? '') : '';
        $ok = $id !== '';
        if (!$ok) {
            $res['error'] = self::explain((string)($res['error'] ?: 'No message id returned.'), (int)($res['body']['error']['code'] ?? 0));
        }
        self::log($base + ['status' => $ok ? 'sent' : 'failed', 'provider_message_id' => $ok ? $id : null, 'error' => $ok ? null : $res['error']]);
        self::touchContact($waId, ['last_outbound_at' => now(), 'last_message_at' => now()]);
        return ['ok' => $ok, 'id' => $ok ? $id : null, 'error' => $ok ? null : ($res['error'] ?: 'No message id returned.')];
    }

    // ------------------------------------------------------------------ media
    public const MEDIA_TYPES = ['image', 'sticker', 'video', 'audio', 'document'];
    private const MEDIA_EXT = [
        'image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp', 'image/gif' => 'gif',
        'video/mp4' => 'mp4', 'video/3gpp' => '3gp', 'audio/ogg' => 'ogg', 'audio/mpeg' => 'mp3', 'audio/mp4' => 'm4a', 'audio/aac' => 'aac', 'audio/amr' => 'amr',
        'application/pdf' => 'pdf', 'application/msword' => 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' => 'docx',
        'application/vnd.ms-excel' => 'xls', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' => 'xlsx',
        'application/vnd.ms-powerpoint' => 'ppt', 'application/vnd.openxmlformats-officedocument.presentationml.presentation' => 'pptx', 'text/plain' => 'txt',
    ];
    private const MEDIA_MAX_BYTES = 26214400; // 25 MB (WhatsApp limits: video 16 MB, documents 100 MB)

    /** Readable text for a media message (used in the conversation list and activity log). */
    public static function mediaLabel(string $type, ?string $name = null, bool $voice = false): string
    {
        return match ($type) {
            'image' => '📷 Photo',
            'sticker' => 'Sticker',
            'video' => '🎥 Video',
            'audio' => $voice ? '🎤 Voice message' : '🎵 Audio',
            'document' => '📄 ' . ($name ?: 'Document'),
            'location' => '📍 Location',
            default => '[' . $type . ']',
        };
    }

    public static function mediaExt(string $mime): string
    {
        return self::MEDIA_EXT[strtolower(trim(explode(';', $mime)[0]))] ?? 'bin';
    }

    /**
     * Downloads an incoming file from Meta into private storage (crm_app/storage/wa_media).
     * Only Meta's own file servers are contacted. @return array{path:string, size:int, mime:string}|null
     */
    public static function downloadMedia(string $mediaId, string $mime = ''): ?array
    {
        $cfg = self::config();
        if (!$cfg['enabled'] || $mediaId === '' || !preg_match('/^[A-Za-z0-9_.-]{1,160}$/', $mediaId)) {
            return null;
        }
        $info = self::graph('GET', rawurlencode($mediaId));
        $url = (string)($info['body']['url'] ?? '');
        if (!$info['ok'] || $url === '') {
            return null;
        }
        $host = strtolower((string)parse_url($url, PHP_URL_HOST));
        $allowed = (bool)preg_match('/(^|\.)(fbsbx\.com|fbcdn\.net|facebook\.com|whatsapp\.net)$/', $host) || $host === strtolower((string)parse_url(self::graphBase(), PHP_URL_HOST));
        if (!$allowed || !in_array(parse_url($url, PHP_URL_SCHEME), ['https', 'http'], true)) {
            return null;
        }
        $mime = (string)($info['body']['mime_type'] ?? $mime);
        if ((int)($info['body']['file_size'] ?? 0) > self::MEDIA_MAX_BYTES) {
            return null;
        }
        $dir = STORAGE_PATH . '/wa_media/' . date('Y/m');
        if (!is_dir($dir) && !@mkdir($dir, 0750, true)) {
            return null;
        }
        $rel = date('Y/m') . '/' . bin2hex(random_bytes(16)) . '.' . self::mediaExt($mime);
        $fh = @fopen(STORAGE_PATH . '/wa_media/' . $rel, 'wb');
        if (!$fh) {
            return null;
        }
        $max = self::MEDIA_MAX_BYTES;
        $ch = curl_init($url);
        curl_setopt_array($ch, [CURLOPT_FILE => $fh, CURLOPT_TIMEOUT => 60, CURLOPT_CONNECTTIMEOUT => 10, CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS | CURLPROTO_HTTP, CURLOPT_USERAGENT => 'AvonFitnessCRM/' . APP_VERSION,
            CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $cfg['access_token']], CURLOPT_NOPROGRESS => false,
            CURLOPT_PROGRESSFUNCTION => static fn($c, $total, $done) => $done > $max ? 1 : 0]);
        $ok = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        fclose($fh);
        $full = STORAGE_PATH . '/wa_media/' . $rel;
        $size = is_file($full) ? (int)filesize($full) : 0;
        if (!$ok || $code !== 200 || $size === 0) {
            @unlink($full);
            DB::insert('integration_logs', ['provider' => 'whatsapp_cloud', 'event' => 'media download', 'status' => 'error', 'message' => 'Media ' . $mediaId . ': HTTP ' . $code]);
            return null;
        }
        return ['path' => $rel, 'size' => $size, 'mime' => $mime];
    }

    /** Adds a plain-language fix to Meta's error message, based on its error code. */
    public static function explain(string $error, int $code = 0): string
    {
        // The detailed code is usually in the text ("(#131042) …"); the numeric field may be a generic one.
        if (preg_match('/#(\d{2,6})/', $error, $m)) {
            $code = (int)$m[1];
        }
        $hint = [
            131042 => 'Add a payment method in WhatsApp Manager (Meta Business Suite → WhatsApp accounts → Payment settings). Without it Meta blocks template messages; replies to customers still work.',
            131030 => 'Your number is in test mode: add this recipient in the Meta app (WhatsApp → API Setup → To), or connect your real business number.',
            132001 => 'This template is not approved in this language yet. WhatsApp → Templates → Sync from Meta, then check its status.',
            132000 => 'The number of template variables does not match. Open the automation step and check the variables.',
            132005 => 'A template variable is too long. Shorten the text it uses.',
            132007 => 'Meta rejected the template text for policy reasons. Edit the template.',
            132012 => 'Template variables are in the wrong format. Re-select the variables in the automation step.',
            132015 => 'Meta paused this template because of low quality. Edit or replace it.',
            132016 => 'Meta disabled this template. Create a new one.',
            132018 => 'A template variable contains a line break or is empty. Check the CRM field it uses.',
            131026 => 'This number cannot receive WhatsApp messages (not on WhatsApp, or an old app version).',
            131047 => 'More than 24 hours since the customer last wrote, so only templates are allowed.',
            131049 => 'Meta limits how many marketing messages one person receives. Try later or use a utility template.',
            131050 => 'This customer has stopped marketing messages from your business in WhatsApp.',
            131051 => 'This message type is not supported.',
            131056 => 'Too many messages to the same number in a short time. Wait a moment.',
            130429 => 'Sending too fast for your current Meta limit. Messages will work again shortly.',
            131048 => 'Spam rate limit reached: Meta limited your number because of low quality. Send fewer marketing messages.',
            131031 => 'Your WhatsApp account is restricted by Meta. Check WhatsApp Manager for account notices.',
            368 => 'Your account is temporarily blocked by Meta for policy violations. Check WhatsApp Manager.',
            133010 => 'The phone number is not registered on the Cloud API. Connect again under WhatsApp → Setup.',
            131005 => 'The access token is missing a permission. Generate a token with whatsapp_business_messaging and whatsapp_business_management.',
            190 => 'The access token has expired or was revoked. Reconnect under WhatsApp → Setup.',
            10 => 'The access token is missing a permission. Generate a token with whatsapp_business_messaging and whatsapp_business_management.',
        ][$code] ?? '';
        return $hint !== '' && !str_contains($error, $hint) ? rtrim($error, '. ') . '. ' . $hint : $error;
    }

    /** Back-compat: compose dialog "Send via API" (free text, or a template without variables). */
    public static function sendCloud(string $phone, string $text, ?string $templateName = null, string $lang = 'en'): array
    {
        if ($templateName) {
            $tpl = DB::row("SELECT * FROM wa_templates WHERE name = ? AND status = 'APPROVED' ORDER BY id LIMIT 1", [$templateName]) ?? ['name' => $templateName, 'language' => $lang, 'body' => $text];
            return self::sendTemplate($phone, $tpl, [], ['source' => 'manual', 'sent_by' => Auth::id(), 'no_log' => true]);
        }
        return self::sendText($phone, $text, ['source' => 'manual', 'sent_by' => Auth::id(), 'no_log' => true]);
    }

    public static function log(array $d): int
    {
        if (!empty($d['no_log'])) {
            return 0;
        }
        return DB::insert('whatsapp_messages', [
            'lead_id' => $d['lead_id'] ?? null,
            'customer_id' => $d['customer_id'] ?? null,
            'user_id' => $d['user_id'] ?? null,
            'phone' => mb_substr((string)$d['phone'], 0, 20),
            'wa_id' => mb_substr((string)($d['wa_id'] ?? self::waId((string)$d['phone'])), 0, 20),
            'template_id' => $d['template_id'] ?? null,
            'template_name' => isset($d['template_name']) ? mb_substr((string)$d['template_name'], 0, 250) : null,
            'run_id' => $d['run_id'] ?? null,
            'body' => (string)$d['body'],
            'media_type' => $d['media_type'] ?? null,
            'media_id' => isset($d['media_id']) ? mb_substr((string)$d['media_id'], 0, 160) : null,
            'media_mime' => isset($d['media_mime']) ? mb_substr((string)$d['media_mime'], 0, 100) : null,
            'media_name' => isset($d['media_name']) ? mb_substr((string)$d['media_name'], 0, 255) : null,
            'channel' => $d['channel'] ?? 'click_to_chat',
            'source' => $d['source'] ?? 'manual',
            'direction' => $d['direction'] ?? 'out',
            'status' => $d['status'] ?? 'opened',
            'provider' => $d['provider'] ?? null,
            'provider_message_id' => $d['provider_message_id'] ?? null,
            'error_message' => isset($d['error']) ? mb_substr((string)$d['error'], 0, 255) : null,
            'sent_by' => array_key_exists('sent_by', $d) ? $d['sent_by'] : Auth::id(),
        ]);
    }
}
