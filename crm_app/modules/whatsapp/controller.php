<?php
declare(strict_types=1);

/**
 * WhatsApp hub: shared inbox, automations, Meta templates and setup
 * (Connect with Facebook / manual), plus the compose dialog used on lead,
 * customer, quotation and order pages.
 */
final class WhatsappController extends Controller
{
    protected array $perm = ['whatsapp.use', 'whatsapp.manage'];
    protected array $postOnly = ['send', 'reply', 'connect_facebook', 'connect_manual', 'disconnect', 'test', 'webhook_setup', 'settings_save', 'app_save',
        'templates_sync', 'templates_recommended', 'template_save', 'template_delete', 'automation_save', 'automation_toggle', 'automation_delete',
        'automations_install', 'run_stop', 'optout', 'run_due', 'welcome_setup', 'alert_retry'];

    private function manage(): void
    {
        Auth::require('whatsapp.manage');
    }

    private function tabs(string $active, array $data, string $title): void
    {
        $this->render('whatsapp/' . $active, $data + ['waTab' => $active, 'cfg' => WhatsApp::config()], ['title' => $title, 'active' => 'whatsapp', 'scripts' => ['whatsapp.js']]);
    }

    // =============================================================== compose
    /** Resolves the recipient and template variables for a lead/customer/quotation/order context. */
    private function context(): array
    {
        $ctx = ['lead_id' => null, 'customer_id' => null, 'phone' => '', 'name' => '', 'vars' => []];
        if ($id = input_int('lead_id')) {
            $l = Scope::lead($id);
            $ctx = array_merge($ctx, ['lead_id' => $id, 'customer_id' => $l['customer_id'], 'phone' => $l['mobile'], 'name' => $l['full_name']]);
        } elseif ($id = input_int('customer_id')) {
            $c = Scope::customer($id);
            $ctx = array_merge($ctx, ['customer_id' => $id, 'phone' => $c['mobile'], 'name' => $c['name']]);
        }
        if ($qid = input_int('quotation_id')) {
            $q = Scope::quotation($qid);
            if (!$q['share_token']) {
                $q['share_token'] = bin2hex(random_bytes(20));
                DB::update('quotations', ['share_token' => $q['share_token']], 'id = ?', [$qid]);
            }
            $ctx['lead_id'] = $ctx['lead_id'] ?? $q['lead_id'];
            $ctx['customer_id'] = $ctx['customer_id'] ?? $q['customer_id'];
            $ctx['phone'] = $ctx['phone'] ?: (string)$q['bill_phone'];
            $ctx['name'] = $ctx['name'] ?: $q['bill_name'];
            $ctx['vars'] += ['quote_no' => $q['quote_number'], 'amount' => inr($q['grand_total']), 'valid_until' => fdate($q['valid_until']), 'link' => absolute_url('share/quote', ['t' => $q['share_token']])];
        }
        if ($oid = input_int('order_id')) {
            $o = Scope::order($oid);
            $ctx['customer_id'] = $ctx['customer_id'] ?? $o['customer_id'];
            $ctx['phone'] = $ctx['phone'] ?: (string)$o['bill_phone'];
            $ctx['name'] = $ctx['name'] ?: $o['bill_name'];
            $ctx['vars'] += ['order_no' => $o['order_number'], 'order_status' => lists('order_status')[$o['status']] ?? $o['status'], 'amount' => inr($o['balance_due'] > 0 ? $o['balance_due'] : $o['grand_total'])];
        }
        $ctx['vars'] += ['name' => $ctx['name'], 'company' => setting('company_name', ''), 'agent' => Auth::user()['name'] ?? ''];
        if ($ctx['phone'] === '') {
            abort(422, 'No mobile number is available for this record.');
        }
        return $ctx;
    }

    /**
     * Template variables for the record behind the compose dialog (lead, customer, quotation,
     * order, open invoice, follow-up), so Meta templates can be sent with real details.
     */
    private function composeVars(array $ctx): array
    {
        $lead = $ctx['lead_id'] ? DB::row('SELECT * FROM leads WHERE id = ?', [$ctx['lead_id']]) : null;
        $cust = $ctx['customer_id'] ? DB::row('SELECT * FROM customers WHERE id = ?', [$ctx['customer_id']]) : null;
        $q = ($qid = input_int('quotation_id')) ? DB::row('SELECT * FROM quotations WHERE id = ?', [$qid]) : null;
        $o = ($oid = input_int('order_id')) ? DB::row('SELECT * FROM orders WHERE id = ?', [$oid]) : null;
        $inv = $o ? DB::row("SELECT * FROM invoices WHERE order_id = ? AND status IN ('pending','partially_paid','overdue') AND balance_due > 0 ORDER BY due_date LIMIT 1", [$o['id']]) : null;
        $f = null;
        if ($fid = input_int('followup_id')) {
            $f = DB::row('SELECT * FROM followups WHERE id = ? AND (lead_id = ? OR customer_id = ?)', [$fid, (int)$ctx['lead_id'], (int)$ctx['customer_id']]);
        }
        $c = ['lead' => $lead, 'customer' => $cust, 'followup' => $f, 'quotation' => $q, 'order' => $o, 'invoice' => $inv,
              'name' => (string)$ctx['name'], 'mobile' => (string)$ctx['phone'], 'owner_id' => Auth::id(), 'run' => []];
        return WaAutomation::variables($c);
    }

    /** Best ready-made template for where the dialog was opened from. */
    private function suggestedTemplate(array $vars, array $approved): ?int
    {
        $cat = (string)input('category', '');
        $wanted = match (true) {
            input_int('quotation_id') !== null => ['quotation_shared'],
            $cat === 'payment' && isset($vars['invoice_no']) => ['payment_reminder', 'order_update'],
            input_int('order_id') !== null => ['order_update'],
            isset($vars['followup_time']) => ['followup_reminder', 'lead_followup_day1'],
            default => ['lead_followup_day1', 'lead_followup_day3', 'lead_welcome'],
        };
        foreach ($wanted as $name) {
            foreach ($approved as $t) {
                if ($t['name'] === $name) {
                    return (int)$t['id'];
                }
            }
        }
        return null;
    }

    public function compose(): void
    {
        Auth::require('whatsapp.use');
        $ctx = $this->context();
        $templates = DB::all('SELECT id, name, category, body, provider_template_name FROM whatsapp_templates WHERE is_active = 1 ORDER BY category, name');
        foreach ($templates as &$t) {
            $t['rendered'] = WhatsApp::render($t['body'], $ctx['vars']);
        }
        unset($t);
        $cloud = WhatsApp::cloudReady();
        $waId = WhatsApp::waId($ctx['phone']);
        $meta = $vars = [];
        $suggested = null;
        if ($cloud && WaAutomation::ready()) {
            $meta = DB::all("SELECT id, name, body, param_count, default_params FROM wa_templates WHERE status = 'APPROVED' AND name <> 'hello_world' ORDER BY name");
            $vars = $this->composeVars($ctx);
            $suggested = $this->suggestedTemplate($vars, $meta);
        }
        $this->modal('whatsapp/_compose', ['ctx' => $ctx, 'templates' => $templates, 'category' => input_in('category', array_keys(lists('wa_category'))), 'cloud' => $cloud,
            'inWindow' => $cloud && WaAutomation::ready() && WhatsApp::inWindow($waId), 'waId' => $waId, 'meta' => $meta, 'metaVars' => $vars, 'suggested' => $suggested,
            'optedOut' => $cloud && WaAutomation::ready() && WhatsApp::optedOut($waId), 'fromNumber' => (string)(WhatsApp::config()['display_phone'] ?? '')]);
    }

    /**
     * channel=cloud_api     → sends from your connected WhatsApp Business number: an approved template
     *                         (meta_template_id + params[], allowed any time) or free text (only within
     *                         24 hours of the customer's last message, WhatsApp's rule).
     * channel=click_to_chat → opens WhatsApp Web / the phone app with the text (logged as "opened").
     */
    public function send(): void
    {
        Auth::require('whatsapp.use');
        $ctx = $this->context();
        $channel = input_in('channel', ['click_to_chat', 'cloud_api'], 'click_to_chat');
        $body = mb_substr(trim((string)($_POST['body'] ?? '')), 0, 4000);
        $log = ['lead_id' => $ctx['lead_id'] ? (int)$ctx['lead_id'] : null, 'customer_id' => $ctx['customer_id'] ? (int)$ctx['customer_id'] : null, 'source' => 'manual', 'sent_by' => Auth::id()];
        if ($channel === 'cloud_api') {
            if (!WhatsApp::cloudReady()) {
                json_fail('WhatsApp Business is not connected. Ask an admin to connect it under WhatsApp → Setup, or use “Open in WhatsApp Web”.');
            }
            $waId = WhatsApp::waId($ctx['phone']);
            if ($tid = input_int('meta_template_id')) {
                $tpl = DB::row("SELECT * FROM wa_templates WHERE id = ? AND status = 'APPROVED'", [$tid]) ?? json_fail('Choose an approved template.');
                $params = array_slice(array_map(fn($v) => trim((string)$v), (array)($_POST['params'] ?? [])), 0, (int)$tpl['param_count']);
                if (count(array_filter($params, fn($v) => $v !== '')) < (int)$tpl['param_count']) {
                    json_fail('Fill in every detail of the template before sending.');
                }
                $res = WhatsApp::sendTemplate($ctx['phone'], $tpl, $params, $log);
                $what = 'template ' . $tpl['name'];
            } else {
                if ($body === '') {
                    json_fail('Write a message first.', ['body' => 'Write a message first.']);
                }
                if (!WhatsApp::inWindow($waId)) {
                    json_fail('This customer has not written to you in the last 24 hours, so WhatsApp only allows an approved template. Choose “Approved template”.');
                }
                $res = WhatsApp::sendText($ctx['phone'], $body, $log);
                $what = 'message: ' . str_limit($body, 300);
            }
            log_activity($log['lead_id'], $log['customer_id'], 'whatsapp', ($res['ok'] ? 'WhatsApp sent from the business number – ' : 'WhatsApp send FAILED (' . $res['error'] . ') – ') . $what);
            if (!$res['ok']) {
                json_fail('WhatsApp did not accept the message: ' . $res['error']);
            }
            WhatsApp::touchContact($waId, ['human_reply_at' => now()]);
            json_ok('Sent from your WhatsApp Business number. Delivery ticks update automatically.', ['reload' => true]);
        }
        if ($body === '') {
            json_fail('Write a message first.', ['body' => 'Write a message first.']);
        }
        WhatsApp::log(['lead_id' => $ctx['lead_id'], 'customer_id' => $ctx['customer_id'], 'phone' => $ctx['phone'], 'template_id' => input_int('template_id'), 'body' => $body, 'channel' => 'click_to_chat', 'status' => 'opened', 'source' => 'manual']);
        log_activity($ctx['lead_id'], $ctx['customer_id'], 'whatsapp', 'WhatsApp chat opened with prepared message: ' . str_limit($body, 300));
        json_ok('WhatsApp opened with your message. Press Send in WhatsApp to deliver it.', ['open' => WhatsApp::link($ctx['phone'], $body), 'reload' => false]);
    }

    // ================================================================= inbox
    /** SQL condition limiting conversations to the user's own leads/customers unless they may see all. */
    private function inboxScope(array &$p): string
    {
        if (Auth::canAny('whatsapp.inbox_all', 'whatsapp.manage')) {
            return '';
        }
        $p[] = Auth::id();
        $p[] = Auth::id();
        return ' AND (l.assigned_to = ? OR cu.account_manager_id = ?)';
    }

    private function contacts(string $filter, string $q): array
    {
        $p = [];
        $where = 'c.last_message_at IS NOT NULL' . $this->inboxScope($p);
        if ($filter === 'unread') {
            $where .= ' AND c.unread > 0';
        } elseif ($filter === 'team') {
            $where .= ' AND c.user_id IS NOT NULL';
        } elseif ($filter === 'customers') {
            $where .= ' AND c.user_id IS NULL';
        }
        if ($q !== '') {
            $like = '%' . $q . '%';
            $digits = preg_replace('/\D+/', '', $q) ?? '';
            $where .= ' AND (l.full_name LIKE ? OR cu.name LIKE ? OR u.name LIKE ? OR c.profile_name LIKE ?' . ($digits !== '' ? ' OR c.wa_id LIKE ?' : '') . ')';
            array_push($p, $like, $like, $like, $like);
            if ($digits !== '') {
                $p[] = '%' . $digits . '%';
            }
        }
        return DB::all("SELECT c.*, COALESCE(l.full_name, cu.name, u.name, NULLIF(c.profile_name, ''), CONCAT('+', c.wa_id)) display_name,
                (SELECT m.body FROM whatsapp_messages m WHERE m.wa_id = c.wa_id ORDER BY m.id DESC LIMIT 1) last_body,
                (SELECT m.direction FROM whatsapp_messages m WHERE m.wa_id = c.wa_id ORDER BY m.id DESC LIMIT 1) last_dir
            FROM wa_contacts c LEFT JOIN leads l ON l.id = c.lead_id LEFT JOIN customers cu ON cu.id = c.customer_id LEFT JOIN users u ON u.id = c.user_id
            WHERE $where ORDER BY c.last_message_at DESC LIMIT 150", $p);
    }

    private function contact(string $waId): ?array
    {
        $p = [$waId];
        return DB::row("SELECT c.*, COALESCE(l.full_name, cu.name, u.name, NULLIF(c.profile_name, ''), CONCAT('+', c.wa_id)) display_name,
                l.lead_code, l.assigned_to lead_owner, cu.customer_code, u.name user_name
            FROM wa_contacts c LEFT JOIN leads l ON l.id = c.lead_id LEFT JOIN customers cu ON cu.id = c.customer_id LEFT JOIN users u ON u.id = c.user_id
            WHERE c.wa_id = ?" . $this->inboxScope($p), $p);
    }

    private function messages(string $waId, int $after = 0): array
    {
        $rows = DB::all('SELECT m.*, u.name sender FROM whatsapp_messages m LEFT JOIN users u ON u.id = m.sent_by WHERE m.wa_id = ? AND m.id > ? ORDER BY m.id DESC LIMIT 200', [$waId, $after]);
        return array_reverse($rows);
    }

    public function index(): void
    {
        Auth::require('whatsapp.use');
        if (!WaAutomation::ready()) {
            abort(503, 'The WhatsApp upgrade is still being installed. Reload the page in a moment.');
        }
        $filter = input_in('filter', ['all', 'unread', 'customers', 'team'], 'all');
        $q = trim((string)input_str('q', 60));
        $waId = preg_replace('/\D+/', '', (string)input('wa', '')) ?? '';
        $contact = $waId !== '' ? $this->contact($waId) : null;
        $messages = [];
        $tplVars = [];
        if ($contact) {
            $messages = $this->messages($waId);
            DB::run('UPDATE wa_contacts SET unread = 0 WHERE wa_id = ?', [$waId]);
            $contact['unread'] = 0;
            $tplVars = $this->contactVars($contact);
        }
        $templates = DB::all("SELECT id, name, language, body, param_count, default_params FROM wa_templates WHERE status = 'APPROVED' ORDER BY name");
        $runs = $contact && ($contact['lead_id'] || $contact['customer_id'])
            ? DB::all("SELECT r.*, a.name automation FROM wa_runs r JOIN wa_automations a ON a.id = r.automation_id WHERE r.status = 'active' AND (r.lead_id = ? OR r.customer_id = ?) ORDER BY r.next_run_at",
                [(int)$contact['lead_id'], (int)$contact['customer_id']]) : [];
        $this->tabs('inbox', ['contacts' => $this->contacts($filter, $q), 'filter' => $filter, 'q' => $q, 'contact' => $contact, 'messages' => $messages,
            'templates' => $templates, 'tplVars' => $tplVars, 'runs' => $runs, 'inWindow' => $contact ? WhatsApp::inWindow($waId) : false], 'WhatsApp inbox');
    }

    /** Template variables for a conversation (prefills the template form when the 24-hour window is closed). */
    private function contactVars(array $contact): array
    {
        $run = ['id' => 0, 'lead_id' => $contact['lead_id'], 'customer_id' => $contact['customer_id'], 'ref_type' => null, 'ref_id' => null];
        $c = ['lead' => $contact['lead_id'] ? DB::row('SELECT * FROM leads WHERE id = ?', [$contact['lead_id']]) : null,
              'customer' => $contact['customer_id'] ? DB::row('SELECT * FROM customers WHERE id = ?', [$contact['customer_id']]) : null,
              'followup' => null, 'quotation' => null, 'order' => null, 'invoice' => null, 'run' => $run];
        $c['name'] = (string)($c['customer']['name'] ?? $c['lead']['full_name'] ?? $contact['display_name']);
        $c['mobile'] = '+' . $contact['wa_id'];
        $c['owner_id'] = (int)($c['lead']['assigned_to'] ?? $c['customer']['account_manager_id'] ?? 0) ?: Auth::id();
        $vars = WaAutomation::variables($c, $contact['user_id'] ? ['name' => (string)$contact['user_name']] : null);
        if ($contact['user_id']) {
            $vars['recipient_name'] = (string)(strtok((string)$contact['user_name'], ' ') ?: '');
        }
        return $vars;
    }

    /** New messages for the open conversation (polled every few seconds). */
    public function thread(): void
    {
        Auth::require('whatsapp.use');
        $waId = preg_replace('/\D+/', '', (string)input('wa', '')) ?? '';
        if ($waId === '' || !$this->contact($waId)) {
            json_fail('Conversation not found.');
        }
        $rows = $this->messages($waId, (int)input_int('after'));
        if ($rows) {
            DB::run('UPDATE wa_contacts SET unread = 0 WHERE wa_id = ?', [$waId]);
        }
        ob_start();
        foreach ($rows as $m) {
            include APP_ROOT . '/modules/whatsapp/views/_message.php';
        }
        $html = ob_get_clean();
        $statuses = DB::pairs("SELECT id, status FROM whatsapp_messages WHERE wa_id = ? AND direction = 'out' ORDER BY id DESC LIMIT 30", [$waId]);
        json_response(['ok' => true, 'html' => $html, 'last' => $rows ? (int)end($rows)['id'] : (int)input_int('after'), 'statuses' => $statuses, 'window' => WhatsApp::inWindow($waId)]);
    }

    public function reply(): void
    {
        Auth::require('whatsapp.use');
        $waId = preg_replace('/\D+/', '', (string)input('wa', '')) ?? '';
        $contact = $waId !== '' ? $this->contact($waId) : null;
        if (!$contact) {
            json_fail('Conversation not found.');
        }
        if (!WhatsApp::cloudReady()) {
            json_fail('WhatsApp Business is not connected yet. Ask an admin to connect it under WhatsApp → Setup.');
        }
        $log = ['lead_id' => $contact['lead_id'] ? (int)$contact['lead_id'] : null, 'customer_id' => $contact['customer_id'] ? (int)$contact['customer_id'] : null,
                'user_id' => $contact['user_id'] ? (int)$contact['user_id'] : null, 'source' => 'inbox', 'sent_by' => Auth::id()];
        if ($tid = input_int('template_id')) {
            $tpl = DB::row("SELECT * FROM wa_templates WHERE id = ? AND status = 'APPROVED'", [$tid]) ?? json_fail('Choose an approved template.');
            $params = array_map(fn($v) => (string)$v, (array)($_POST['params'] ?? []));
            if (count(array_filter($params, fn($v) => trim($v) !== '')) < (int)$tpl['param_count']) {
                json_fail('Fill in every variable of the template.');
            }
            $res = WhatsApp::sendTemplate('+' . $waId, $tpl, array_slice($params, 0, (int)$tpl['param_count']), $log);
        } else {
            $text = trim((string)($_POST['text'] ?? ''));
            if ($text === '') {
                json_fail('Write a message first.', ['text' => 'Write a message first.']);
            }
            if (!WhatsApp::inWindow($waId)) {
                json_fail('More than 24 hours have passed since this contact last wrote, so WhatsApp only allows an approved template. Choose one below.');
            }
            $res = WhatsApp::sendText('+' . $waId, $text, $log);
        }
        if (!$res['ok']) {
            json_fail('WhatsApp did not accept the message: ' . $res['error']);
        }
        WhatsApp::touchContact($waId, ['human_reply_at' => now(), 'unread' => 0]);
        if ($log['lead_id'] || $log['customer_id']) {
            log_activity($log['lead_id'], $log['customer_id'], 'whatsapp', 'WhatsApp reply sent from the inbox.');
        }
        json_ok('', ['sent' => true]);
    }

    /**
     * Streams a photo, video, voice note or document received on WhatsApp, after checking the user may
     * see that conversation. Files live outside the web root; missing ones are fetched from Meta again.
     */
    public function media(): void
    {
        $m = DB::row('SELECT * FROM whatsapp_messages WHERE id = ?', [$this->id()]) ?? abort(404);
        if (!$m['wa_id'] || !$this->contact((string)$m['wa_id']) || !in_array($m['media_type'], WhatsApp::MEDIA_TYPES, true)) {
            abort(404);
        }
        if (!$m['media_path'] && $m['media_id'] && ($file = WhatsApp::downloadMedia((string)$m['media_id'], (string)$m['media_mime']))) {
            DB::update('whatsapp_messages', ['media_path' => $file['path'], 'media_size' => $file['size'], 'media_mime' => mb_substr($file['mime'], 0, 100)], 'id = ?', [$m['id']]);
            $m = array_merge($m, ['media_path' => $file['path'], 'media_mime' => $file['mime']]);
        }
        $base = realpath(STORAGE_PATH . '/wa_media');
        $path = $m['media_path'] && $base ? realpath($base . '/' . $m['media_path']) : false;
        if (!$path || !str_starts_with($path, $base) || !is_file($path)) {
            abort(404, 'This file is no longer available. WhatsApp keeps received files for about 30 days.');
        }
        $mime = strtolower(trim(explode(';', (string)$m['media_mime'])[0]));
        if (WhatsApp::mediaExt($mime) === 'bin') {
            $mime = 'application/octet-stream';
        }
        $inline = input('dl') !== '1' && in_array($mime, ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'application/pdf'], true);
        $name = preg_replace('/[^\w.\- ()]+/u', '_', (string)($m['media_name'] ?: 'whatsapp-' . $m['id'] . '.' . WhatsApp::mediaExt($mime)));
        header('Content-Type: ' . $mime);
        header('Content-Length: ' . filesize($path));
        header('Content-Disposition: ' . ($inline ? 'inline' : 'attachment') . '; filename="' . $name . '"');
        header('X-Content-Type-Options: nosniff');
        header("Content-Security-Policy: default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox");
        header('Cache-Control: private, max-age=86400');
        readfile($path);
        exit;
    }

    public function optout(): void
    {
        $this->manage();
        $waId = preg_replace('/\D+/', '', (string)input('wa', '')) ?? '';
        if (!$this->contact($waId)) {
            json_fail('Conversation not found.');
        }
        $out = (bool)input('out');
        WhatsApp::touchContact($waId, ['opted_out_at' => $out ? now() : null]);
        json_ok($out ? 'Automatic messages are now off for this contact.' : 'Automatic messages are back on for this contact.', ['reload' => true]);
    }

    // =========================================================== automations
    public function automations(): void
    {
        $this->manage();
        $rows = DB::all("SELECT a.*, (SELECT COUNT(*) FROM wa_automation_steps s WHERE s.automation_id = a.id) steps,
                (SELECT COUNT(*) FROM wa_runs r WHERE r.automation_id = a.id AND r.status = 'active') active_runs,
                (SELECT COALESCE(SUM(r.sent_count), 0) FROM wa_runs r WHERE r.automation_id = a.id) sent
            FROM wa_automations a ORDER BY a.is_active DESC, a.name");
        $runs = DB::all("SELECT r.*, a.name automation, COALESCE(l.full_name, c.name) who FROM wa_runs r JOIN wa_automations a ON a.id = r.automation_id
            LEFT JOIN leads l ON l.id = r.lead_id LEFT JOIN customers c ON c.id = r.customer_id ORDER BY r.updated_at IS NULL, COALESCE(r.updated_at, r.started_at) DESC LIMIT 40");
        $this->tabs('automations', ['rows' => $rows, 'runs' => $runs, 'health' => WaAutomation::health()], 'WhatsApp automations');
    }

    // ============================================================ team alerts
    /** WhatsApp alerts to staff (first call overdue): queue, delivery status from Meta, retries. Team-scoped. */
    public function alerts(): void
    {
        Auth::require('whatsapp.use');
        $scope = '';
        $sp = [];
        if (!Auth::can('leads.view_all')) {
            $scope = ' AND q.user_id IN (' . DB::in(Scope::team(), $sp) . ')';
        }
        $counts = DB::pairs("SELECT q.status, COUNT(*) FROM whatsapp_notification_queue q WHERE 1=1$scope GROUP BY q.status", $sp);
        $where = '1=1' . $scope;
        $p = $sp;
        $status = input_in('status', ['pending', 'sent', 'failed', 'cancelled']);
        if ($status) {
            $where .= ' AND q.status = ?';
            $p[] = $status;
        }
        $page = paginate("SELECT COUNT(*) FROM whatsapp_notification_queue q WHERE $where",
            "SELECT q.*, u.name recipient, l.lead_code, l.full_name lead_name, m.status delivery, m.error_message delivery_error, m.updated_at delivery_at
             FROM whatsapp_notification_queue q LEFT JOIN users u ON u.id = q.user_id LEFT JOIN leads l ON l.id = q.lead_id
             LEFT JOIN whatsapp_messages m ON m.id = (SELECT MAX(m2.id) FROM whatsapp_messages m2 WHERE m2.provider_message_id = q.wa_message_id)
             WHERE $where ORDER BY q.id DESC", $p, 50);
        $this->tabs('alerts', ['page' => $page, 'counts' => $counts, 'status' => $status], 'WhatsApp team alerts');
    }

    public function alert_retry(): void
    {
        $this->manage();
        $id = input_int('id');
        $n = NotificationQueue::requeueFailed($id ?: null);
        audit('whatsapp_alert_retry', 'whatsapp_notification_queue', $id ?: null, null, ['requeued' => $n]);
        json_ok($n ? $n . ' alert' . ($n === 1 ? '' : 's') . ' queued again. They go out on the next run of the scheduled job (within a minute).' : 'Nothing to retry.', ['reload' => true]);
    }

    /** One click: every new lead, however it is added, gets the short WhatsApp welcome. */
    public function welcome_setup(): void
    {
        $this->manage();
        [$state, $message] = WaPresets::enableInstantWelcome();
        $state === 'error' ? json_fail($message) : json_ok($message, ['reload' => true, 'toast' => $state === 'ok' ? 'success' : 'info']);
    }

    /** Sends every message that is due now (what the cron job does), e.g. while cron is not set up yet. */
    public function run_due(): void
    {
        $this->manage();
        $n = WaAutomation::processDue(200);
        json_ok($n ? $n . ' due automation steps processed. See Recent activity for the result.' : 'Nothing is due right now.', ['reload' => true]);
    }

    public function automation(): void
    {
        $this->manage();
        $id = input_int('id');
        $a = $id ? (DB::row('SELECT * FROM wa_automations WHERE id = ?', [$id]) ?? abort(404)) : ['id' => null, 'name' => '', 'trigger_event' => 'lead_created', 'conditions' => '{}', 'is_active' => 0, 'stop_on_reply' => 1, 'stop_on_closed' => 1];
        $steps = $id ? WaAutomation::steps($id) : [];
        $this->tabs('automation_form', ['a' => $a, 'cond' => json_decode((string)$a['conditions'], true) ?: [], 'steps' => $steps,
            'templates' => DB::all('SELECT id, name, status, category, body, param_count, default_params FROM wa_templates ORDER BY name'),
            'sources' => DB::pairs('SELECT id, name FROM lead_sources WHERE is_active = 1 ORDER BY sort_order, name'),
            'statuses' => DB::pairs('SELECT id, name FROM lead_statuses WHERE is_active = 1 ORDER BY sort_order')], $id ? 'Edit automation' : 'New automation');
    }

    public function automation_save(): void
    {
        $this->manage();
        $id = input_int('id');
        $name = input_str('name', 120);
        $trigger = input_in('trigger_event', array_keys(WaAutomation::TRIGGERS));
        if (!$name || !$trigger) {
            json_fail('Give the automation a name and choose what starts it.', array_filter(['name' => $name ? null : 'Required', 'trigger_event' => $trigger ? null : 'Required']));
        }
        $ints = fn(string $k) => array_values(array_unique(array_map('intval', array_filter((array)($_POST[$k] ?? []), 'is_numeric'))));
        $strs = fn(string $k, array $allowed) => array_values(array_intersect((array)($_POST[$k] ?? []), $allowed));
        $cond = match ($trigger) {
            'lead_created' => ['sources' => $ints('cond_sources'), 'include_imported' => input('cond_include_imported') ? 1 : 0],
            'lead_status_changed' => ['status_ids' => $ints('cond_status_ids')],
            'followup_scheduled', 'followup_upcoming' => ['followup_types' => $strs('cond_followup_types', array_keys(lists('followup_type')))],
            'order_status_changed' => ['order_statuses' => $strs('cond_order_statuses', array_keys(lists('order_status')))],
            default => [],
        };
        if ($trigger === 'lead_status_changed' && !$cond['status_ids']) {
            json_fail('Choose at least one lead status that starts this automation.');
        }
        $tpls = [];
        foreach (DB::all('SELECT id, name, status, param_count FROM wa_templates') as $t) {
            $tpls[(int)$t['id']] = $t;
        }
        $steps = [];
        foreach (array_values((array)($_POST['steps'] ?? [])) as $n => $s) {
            if (!is_array($s)) {
                continue;
            }
            $action = in_array($s['action'] ?? '', array_keys(WaAutomation::ACTIONS), true) ? $s['action'] : 'send_contact';
            $tid = (int)($s['template_id'] ?? 0);
            if ($action !== 'notify_team' && !isset($tpls[$tid])) {
                json_fail('Step ' . ($n + 1) . ': choose a WhatsApp template.');
            }
            $recipient = $action === 'send_contact' ? 'contact' : (in_array($s['recipient'] ?? '', array_keys(WaAutomation::RECIPIENTS), true) ? $s['recipient'] : 'owner');
            $params = array_values(array_map(fn($k) => isset(WaPresets::VARS[$k]) ? $k : '', array_slice((array)($s['params'] ?? []), 0, 20)));
            $steps[] = ['sort_order' => $n, 'delay_value' => max(0, min(10000, (int)($s['delay_value'] ?? 0))), 'delay_unit' => in_array($s['delay_unit'] ?? '', ['minutes', 'hours', 'days'], true) ? $s['delay_unit'] : 'minutes',
                'action' => $action, 'template_id' => $action === 'notify_team' ? null : $tid, 'params' => json_encode($params), 'recipient' => $recipient,
                'message' => $action === 'notify_team' ? (mb_substr(trim((string)($s['message'] ?? '')), 0, 500) ?: null) : null];
        }
        if (!$steps) {
            json_fail('Add at least one step.');
        }
        $active = (bool)input('is_active');
        if ($active) {
            $notReady = [];
            foreach ($steps as $s) {
                if ($s['template_id'] && $tpls[$s['template_id']]['status'] !== 'APPROVED') {
                    $notReady[] = $tpls[$s['template_id']]['name'] . ' (' . strtolower($tpls[$s['template_id']]['status']) . ')';
                }
            }
            if ($notReady) {
                json_fail('It can be switched on once Meta has approved: ' . implode(', ', array_unique($notReady)) . '. Save it switched off for now, then use “Sync from Meta” on the Templates tab.');
            }
            if (!WhatsApp::cloudReady()) {
                json_fail('Connect WhatsApp under Setup before switching automations on.');
            }
        }
        $data = ['name' => $name, 'trigger_event' => $trigger, 'conditions' => json_encode($cond), 'is_active' => $active ? 1 : 0,
                 'stop_on_reply' => input('stop_on_reply') ? 1 : 0, 'stop_on_closed' => input('stop_on_closed') ? 1 : 0];
        $id = DB::tx(function () use ($id, $data, $steps) {
            if ($id) {
                DB::row('SELECT id FROM wa_automations WHERE id = ?', [$id]) ?? abort(404);
                DB::update('wa_automations', $data, 'id = ?', [$id]);
                DB::run('DELETE FROM wa_automation_steps WHERE automation_id = ?', [$id]);
            } else {
                $id = DB::insert('wa_automations', $data + ['created_by' => Auth::id()]);
            }
            foreach ($steps as $s) {
                DB::insert('wa_automation_steps', $s + ['automation_id' => $id]);
            }
            return $id;
        });
        audit('save', 'wa_automation', $id, null, ['name' => $name, 'active' => $data['is_active']]);
        flash('success', 'Automation saved' . ($active ? ' and switched on.' : '.'));
        json_ok('', ['redirect' => url('whatsapp/automations')]);
    }

    public function automation_toggle(): void
    {
        $this->manage();
        $a = DB::row('SELECT * FROM wa_automations WHERE id = ?', [$this->id()]) ?? abort(404);
        $on = !(int)$a['is_active'];
        if ($on) {
            $pending = DB::col("SELECT DISTINCT t.name FROM wa_automation_steps s JOIN wa_templates t ON t.id = s.template_id WHERE s.automation_id = ? AND t.status <> 'APPROVED'", [$a['id']]);
            if ($pending) {
                json_fail('Waiting for Meta to approve: ' . implode(', ', $pending) . '. Use “Sync from Meta” on the Templates tab to refresh their status.');
            }
            if (DB::val("SELECT 1 FROM wa_automation_steps WHERE automation_id = ? AND action <> 'notify_team' AND template_id IS NULL", [$a['id']])) {
                json_fail('A step has no template. Edit the automation and choose one.');
            }
            if (!WhatsApp::cloudReady()) {
                json_fail('Connect WhatsApp under Setup first.');
            }
        } else {
            DB::run("UPDATE wa_runs SET status = 'stopped', next_run_at = NULL, stop_reason = 'Automation switched off' WHERE automation_id = ? AND status = 'active'", [$a['id']]);
        }
        DB::update('wa_automations', ['is_active' => $on ? 1 : 0], 'id = ?', [$a['id']]);
        json_ok($on ? 'Automation is on. It applies to records from now on.' : 'Automation switched off. Scheduled messages were cancelled.', ['reload' => true]);
    }

    public function automation_delete(): void
    {
        $this->manage();
        DB::run('DELETE FROM wa_automations WHERE id = ?', [$this->id()]);
        json_ok('Automation deleted.', ['reload' => true]);
    }

    public function automations_install(): void
    {
        $this->manage();
        $n = WaPresets::installAutomations();
        json_ok($n ? $n . ' ready-made automations added (switched off). Switch each one on after Meta approves its templates.' : 'All ready-made automations are already added.', ['reload' => true]);
    }

    public function run_stop(): void
    {
        Auth::require('whatsapp.use');
        $run = DB::row('SELECT * FROM wa_runs WHERE id = ?', [$this->id()]) ?? abort(404);
        if (!Auth::can('whatsapp.manage')) {
            $run['lead_id'] ? Scope::lead((int)$run['lead_id']) : Scope::customer((int)$run['customer_id']);
        }
        WaAutomation::stopRun((int)$run['id'], 'Stopped by ' . (Auth::user()['name'] ?? 'a user'));
        json_ok('Automation stopped for this contact.', ['reload' => true]);
    }

    // ============================================================= templates
    public function templates(): void
    {
        $this->manage();
        $rows = DB::all("SELECT * FROM wa_templates ORDER BY FIELD(status, 'REJECTED', 'DRAFT', 'PENDING', 'APPROVED'), name");
        $missing = array_diff(array_keys(WaPresets::TEMPLATES), array_column($rows, 'name'));
        $this->tabs('templates', ['rows' => $rows, 'missing' => $missing], 'WhatsApp templates');
    }

    private function requireConnected(): array
    {
        $cfg = WhatsApp::config();
        if (!$cfg['enabled'] || empty($cfg['waba_id'])) {
            json_fail('Connect WhatsApp (including the WhatsApp Business Account ID) under Setup first.');
        }
        return $cfg;
    }

    /** Pulls every template and its approval status from Meta. */
    public function templates_sync(): void
    {
        $this->manage();
        $cfg = $this->requireConnected();
        $n = WaPresets::sync($cfg);
        if ($n === null) {
            json_fail('Meta did not return the templates. Check the connection under Setup.');
        }
        json_ok('Synced ' . $n . ' templates from Meta.', ['reload' => true]);
    }

    /** Submits the ready-made templates for Meta approval (usually approved within minutes to a day). */
    public function templates_recommended(): void
    {
        $this->manage();
        $cfg = $this->requireConnected();
        $ok = $fail = 0;
        $errors = [];
        foreach (WaPresets::TEMPLATES as $name => [$category, $body, $keys]) {
            if (DB::val("SELECT 1 FROM wa_templates WHERE name = ? AND status IN ('APPROVED','PENDING','IN_APPEAL')", [$name])) {
                continue;
            }
            $res = WaPresets::submit($cfg, $name, $category, 'en', $body, $keys, null);
            if ($res['ok']) {
                $ok++;
            } else {
                $fail++;
                $errors[] = $name . ': ' . $res['error'];
            }
        }
        WaPresets::sync($cfg);
        if (!$ok && !$fail) {
            json_ok('All ready-made templates were already submitted.', ['reload' => true]);
        }
        json_ok($ok . ' templates submitted to Meta for approval.' . ($fail ? ' ' . $fail . ' failed: ' . implode(' · ', array_slice($errors, 0, 3)) : ' Approval usually takes a few minutes; click “Sync from Meta” to refresh.'), ['reload' => true, 'toast' => $fail ? 'warning' : 'success']);
    }

    public function template_form(): void
    {
        $this->manage();
        $this->modal('whatsapp/_template_form', []);
    }

    public function template_save(): void
    {
        $this->manage();
        $cfg = $this->requireConnected();
        $name = strtolower(trim((string)input_str('name', 250)));
        if (!preg_match('/^[a-z0-9_]{3,250}$/', $name)) {
            json_fail('Use lowercase letters, numbers and underscores for the name (for example: diwali_offer).', ['name' => 'Lowercase letters, numbers and _ only']);
        }
        $category = input_in('category', ['UTILITY', 'MARKETING'], 'UTILITY');
        $language = input_in('language', ['en', 'en_US', 'en_GB', 'hi', 'mr', 'gu', 'ta', 'te', 'kn', 'bn'], 'en');
        $body = trim((string)($_POST['body'] ?? ''));
        if ($err = WaPresets::validateBody($body)) {
            json_fail($err, ['body' => $err]);
        }
        $keys = array_values(array_map(fn($k) => isset(WaPresets::VARS[$k]) ? $k : '', (array)($_POST['params'] ?? [])));
        $res = WaPresets::submit($cfg, $name, $category, $language, $body, array_slice($keys, 0, WaPresets::countParams($body)), input_str('footer', 60));
        if (!$res['ok']) {
            json_fail('Meta did not accept the template: ' . $res['error']);
        }
        json_ok('Template submitted to Meta for approval.', ['reload' => true]);
    }

    public function template_delete(): void
    {
        $this->manage();
        $t = DB::row('SELECT * FROM wa_templates WHERE id = ?', [$this->id()]) ?? abort(404);
        $cfg = WhatsApp::config();
        if ($cfg['enabled'] && !empty($cfg['waba_id']) && $t['meta_id']) {
            $res = WhatsApp::graph('DELETE', rawurlencode((string)$cfg['waba_id']) . '/message_templates?' . http_build_query(['name' => $t['name'], 'hsm_id' => $t['meta_id']]));
            if (!$res['ok'] && !str_contains(strtolower((string)$res['error']), 'not found') && !str_contains(strtolower((string)$res['error']), 'does not exist')) {
                json_fail('Meta did not delete the template: ' . $res['error']);
            }
        }
        DB::run('DELETE FROM wa_templates WHERE id = ?', [$t['id']]);
        json_ok('Template deleted.', ['reload' => true]);
    }

    // ================================================================= setup
    public function setup(): void
    {
        $this->manage();
        $cfg = WhatsApp::config();
        if (empty($cfg['verify_token'])) {
            $cfg['verify_token'] = bin2hex(random_bytes(16));
            WhatsApp::saveConfig($cfg, (bool)$cfg['enabled']);
            $cfg = WhatsApp::config();
        }
        $this->tabs('setup', [
            'integration' => DB::row("SELECT status, last_error, updated_at FROM integrations WHERE provider = 'whatsapp_cloud'"),
            'lastInbound' => DB::val("SELECT MAX(created_at) FROM whatsapp_messages WHERE direction = 'in' AND channel = 'cloud_api'"),
            'users' => DB::all('SELECT id, name, phone, wa_alerts FROM users WHERE is_active = 1 ORDER BY name'),
            'logs' => DB::all("SELECT * FROM integration_logs WHERE provider = 'whatsapp_cloud' ORDER BY id DESC LIMIT 12"),
        ], 'WhatsApp setup');
    }

    public function app_save(): void
    {
        $this->manage();
        $cfg = WhatsApp::config();
        foreach (['app_id' => 30, 'config_id' => 30, 'app_secret' => 64] as $k => $max) {
            $v = trim((string)($_POST[$k] ?? ''));
            if ($v !== '') {
                if (!preg_match('/^[A-Za-z0-9]+$/', $v)) {
                    json_fail('The ' . str_replace('_', ' ', $k) . ' should only contain letters and numbers.');
                }
                $cfg[$k] = mb_substr($v, 0, $max);
            }
        }
        WhatsApp::saveConfig($cfg, (bool)$cfg['enabled']);
        json_ok('Meta app details saved.', ['reload' => true]);
    }

    /** Embedded Signup: exchanges the code from Facebook for a business token and finishes the connection. */
    public function connect_facebook(): void
    {
        $this->manage();
        $cfg = WhatsApp::config();
        if (empty($cfg['app_id']) || empty($cfg['app_secret'])) {
            json_fail('Save the Meta App ID and App secret first.');
        }
        $code = trim((string)($_POST['code'] ?? ''));
        if ($code === '' || strlen($code) > 2000) {
            json_fail('Facebook did not return an authorisation code. Please try again.');
        }
        $tok = WhatsApp::graph('GET', 'oauth/access_token', ['client_id' => $cfg['app_id'], 'client_secret' => $cfg['app_secret'], 'code' => $code], '');
        $token = (string)($tok['body']['access_token'] ?? '');
        if (!$tok['ok'] || $token === '') {
            json_fail('Facebook did not confirm the connection: ' . ($tok['error'] ?: 'no token returned'));
        }
        $waba = preg_replace('/\D+/', '', (string)input('waba_id', '')) ?: null;
        $phone = preg_replace('/\D+/', '', (string)input('phone_number_id', '')) ?: null;
        if (!$waba) {
            // Session info not received: find the shared WhatsApp account from the token's granted scopes.
            $dbg = WhatsApp::graph('GET', 'debug_token', ['input_token' => $token, 'access_token' => $cfg['app_id'] . '|' . $cfg['app_secret']], '');
            foreach ($dbg['body']['data']['granular_scopes'] ?? [] as $sc) {
                if (in_array($sc['scope'] ?? '', ['whatsapp_business_management', 'whatsapp_business_messaging'], true) && !empty($sc['target_ids'][0])) {
                    $waba = (string)$sc['target_ids'][0];
                    break;
                }
            }
        }
        if (!$waba) {
            json_fail('No WhatsApp Business Account was shared during sign-up. Please run “Connect with Facebook” again and pick or create a WhatsApp account.');
        }
        if (!$phone) {
            $nums = WhatsApp::graph('GET', $waba . '/phone_numbers', ['fields' => 'id,display_phone_number,verified_name'], $token);
            $phone = (string)($nums['body']['data'][0]['id'] ?? '') ?: null;
        }
        if (!$phone) {
            json_fail('The WhatsApp account has no phone number yet. Add one in WhatsApp Manager, then connect again.');
        }
        $this->finishConnect($cfg, $token, $phone, $waba, 'facebook');
    }

    public function connect_manual(): void
    {
        $this->manage();
        $cfg = WhatsApp::config();
        $token = trim((string)($_POST['access_token'] ?? '')) ?: (string)($cfg['access_token'] ?? '');
        $phone = preg_replace('/\D+/', '', (string)input('phone_number_id', '')) ?: (string)($cfg['phone_number_id'] ?? '');
        $waba = preg_replace('/\D+/', '', (string)input('waba_id', '')) ?: (string)($cfg['waba_id'] ?? '');
        foreach (['app_id', 'app_secret'] as $k) {
            if (($v = trim((string)($_POST[$k] ?? ''))) !== '') {
                $cfg[$k] = mb_substr($v, 0, 64);
            }
        }
        if ($token === '' || $phone === '') {
            json_fail('Enter the access token and the phone number ID.');
        }
        $this->finishConnect($cfg, $token, $phone, $waba ?: null, 'manual');
    }

    private function finishConnect(array $cfg, string $token, string $phone, ?string $waba, string $via): never
    {
        $info = WhatsApp::graph('GET', $phone, ['fields' => 'display_phone_number,verified_name,quality_rating,code_verification_status'], $token);
        if (!$info['ok']) {
            WhatsApp::saveConfig(array_merge($cfg, ['access_token' => $token, 'phone_number_id' => $phone, 'waba_id' => $waba]), false, $info['error']);
            json_fail('Meta did not accept these details: ' . $info['error']);
        }
        $notes = [];
        if ($via === 'facebook') {
            $pin = (string)random_int(100000, 999999);
            $reg = WhatsApp::graph('POST', $phone . '/register', ['messaging_product' => 'whatsapp', 'pin' => $pin], $token);
            if ($reg['ok']) {
                $cfg['two_step_pin'] = $pin;
            } elseif (!str_contains(strtolower((string)$reg['error']), 'already')) {
                $notes[] = 'Number registration: ' . $reg['error'];
            }
        }
        if ($waba) {
            $sub = WhatsApp::graph('POST', $waba . '/subscribed_apps', [], $token);
            if (!$sub['ok']) {
                $notes[] = 'Webhook subscription: ' . $sub['error'];
            }
        }
        $cfg = array_merge($cfg, ['access_token' => $token, 'phone_number_id' => $phone, 'waba_id' => $waba, 'connected_via' => $via, 'connected_at' => now(),
            'display_phone' => (string)($info['body']['display_phone_number'] ?? ''), 'verified_name' => (string)($info['body']['verified_name'] ?? ''),
            'quality' => (string)($info['body']['quality_rating'] ?? '')]);
        $cfg['verify_token'] = $cfg['verify_token'] ?? bin2hex(random_bytes(16));
        WhatsApp::saveConfig($cfg, true, $notes ? implode(' · ', $notes) : null);
        if (!empty($cfg['app_id']) && !empty($cfg['app_secret'])) {
            $hook = $this->appWebhook($cfg);
            if (!$hook['ok']) {
                $notes[] = 'Automatic webhook set-up: ' . $hook['error'] . ' (set it manually, see step 3)';
            }
        }
        if ($waba) {
            WaPresets::sync(WhatsApp::config());
        }
        audit('connect', 'whatsapp', null, null, ['via' => $via, 'number' => $cfg['display_phone']]);
        json_ok('WhatsApp connected: ' . ($cfg['verified_name'] ?: 'your business') . ' · ' . $cfg['display_phone'] . '.' . ($notes ? ' Note: ' . implode(' · ', $notes) : ''),
            ['reload' => true, 'toast' => $notes ? 'warning' : 'success']);
    }

    /** Points the Meta app's WhatsApp webhook at this CRM (needs the App ID and App secret). */
    private function appWebhook(array $cfg): array
    {
        return WhatsApp::graph('POST', rawurlencode((string)$cfg['app_id']) . '/subscriptions', ['object' => 'whatsapp_business_account', 'callback_url' => absolute_url('hooks/whatsapp'),
            'verify_token' => (string)$cfg['verify_token'], 'fields' => 'messages', 'include_values' => true, 'access_token' => $cfg['app_id'] . '|' . $cfg['app_secret']], '');
    }

    public function webhook_setup(): void
    {
        $this->manage();
        $cfg = WhatsApp::config();
        if (empty($cfg['app_id']) || empty($cfg['app_secret'])) {
            json_fail('Save the Meta App ID and App secret first.');
        }
        if (input('regenerate')) {
            $cfg['verify_token'] = bin2hex(random_bytes(16));
            WhatsApp::saveConfig($cfg, (bool)$cfg['enabled']);
        }
        $res = $this->appWebhook($cfg);
        if (!$res['ok']) {
            json_fail('Meta could not set the webhook: ' . $res['error'] . '. The CRM must be reachable on https from the internet.');
        }
        if (!empty($cfg['waba_id']) && $cfg['enabled']) {
            WhatsApp::graph('POST', $cfg['waba_id'] . '/subscribed_apps');
        }
        json_ok('Webhook set up. Incoming messages and delivery receipts will now reach the CRM.', ['reload' => true]);
    }

    public function disconnect(): void
    {
        $this->manage();
        $cfg = WhatsApp::config();
        foreach (['access_token', 'phone_number_id', 'display_phone', 'verified_name', 'quality', 'connected_at', 'two_step_pin'] as $k) {
            unset($cfg[$k]);
        }
        WhatsApp::saveConfig($cfg, false);
        DB::run("UPDATE wa_automations SET is_active = 0");
        DB::run("UPDATE wa_runs SET status = 'stopped', next_run_at = NULL, stop_reason = 'WhatsApp disconnected' WHERE status = 'active'");
        audit('disconnect', 'whatsapp', null);
        json_ok('WhatsApp disconnected and all automations switched off.', ['reload' => true]);
    }

    /** Sends Meta's built-in hello_world template, which every account has, to prove the connection. */
    public function test(): void
    {
        $this->manage();
        $to = WhatsApp::waId((string)input('phone', ''));
        if (strlen($to) < 11) {
            json_fail('Enter a mobile number with country code, for example 91 98765 43210.', ['phone' => 'Required']);
        }
        if (!WhatsApp::cloudReady()) {
            json_fail('Connect WhatsApp first.');
        }
        $res = WhatsApp::sendTemplate('+' . $to, ['name' => 'hello_world', 'language' => 'en_US', 'body' => 'Hello World (Meta test template)', 'param_count' => 0], [], ['source' => 'test', 'sent_by' => Auth::id()]);
        $res['ok'] ? json_ok('Test message accepted by WhatsApp. It should arrive on +' . $to . ' within a minute.') : json_fail('WhatsApp did not accept the test: ' . $res['error']);
    }

    public function settings_save(): void
    {
        $this->manage();
        $time = fn(string $k, string $d) => preg_match('/^\d{2}:\d{2}$/', (string)input($k, '')) ? (string)input($k) : $d;
        setting_set('wa_quiet_start', input('quiet_enabled') ? $time('quiet_start', '21:00') : '');
        setting_set('wa_quiet_end', input('quiet_enabled') ? $time('quiet_end', '09:00') : '');
        setting_set('wa_bot_enabled', input('bot_enabled') ? '1' : '0');
        setting_set('wa_auto_lead', input('auto_lead') ? '1' : '0');
        setting_set('wa_digest_enabled', input('digest_enabled') ? '1' : '0');
        setting_set('wa_digest_time', $time('digest_time', '09:00'));
        $url = trim((string)input_str('catalogue_url', 255));
        if ($url !== '' && !filter_var($url, FILTER_VALIDATE_URL)) {
            json_fail('Enter the full catalogue link, starting with https://', ['catalogue_url' => 'Invalid link']);
        }
        setting_set('wa_catalogue_url', $url);
        $ver = trim((string)input('graph_version', ''));
        if ($ver !== '' && !preg_match('/^v\d{1,2}\.\d$/', $ver)) {
            json_fail('Enter the Graph API version like v23.0.', ['graph_version' => 'Use the form v23.0']);
        }
        setting_set('wa_graph_version', $ver);
        $canUsers = Auth::can('users.manage');
        foreach ((array)($_POST['team'] ?? []) as $uid => $t) {
            if (!ctype_digit((string)$uid) || !is_array($t)) {
                continue;
            }
            $u = ['wa_alerts' => !empty($t['alerts']) ? 1 : 0];
            if ($canUsers && isset($t['phone'])) {
                $ph = trim((string)$t['phone']);
                if ($ph !== '' && strlen(preg_replace('/\D+/', '', $ph) ?? '') < 10) {
                    json_fail('Enter a valid mobile number for every team member (or leave it empty).');
                }
                $u['phone'] = $ph !== '' ? mb_substr($ph, 0, 20) : null;
            }
            DB::update('users', $u, 'id = ?', [(int)$uid]);
        }
        json_ok('WhatsApp settings saved.', ['reload' => true]);
    }
}
