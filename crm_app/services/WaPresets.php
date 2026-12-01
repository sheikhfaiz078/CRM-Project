<?php
declare(strict_types=1);

/**
 * Ready-made WhatsApp templates (submitted to Meta for approval in one click)
 * and ready-made automations that use them.
 *
 * Meta template rules respected here: lowercase_underscore names, the body
 * never starts or ends with a variable, variables are never side by side,
 * and every variable has an example value.
 */
final class WaPresets
{
    /** Variables an automation can put into a template, with an example for Meta's review. */
    public const VARS = [
        'contact_name' => ['Contact name', 'Rahul Sharma'],
        'contact_first_name' => ['Contact first name', 'Rahul'],
        'contact_mobile' => ['Contact mobile', '+91 98765 43210'],
        'company' => ['Your company name', 'Avon Fitness'],
        'agent_name' => ['Assigned salesperson', 'Priya'],
        'agent_phone' => ['Salesperson mobile', '+91 99887 76655'],
        'city' => ['City', 'Pune'],
        'requirement' => ['Requirement', 'Commercial gym setup for 40 members'],
        'source' => ['Lead source', 'Facebook Ads'],
        'lead_code' => ['Lead ID', 'LD-00125'],
        'crm_link' => ['CRM link to the lead or customer', 'https://crm.example.com/leads/view?id=125'],
        'followup_type' => ['Follow-up type', 'phone call'],
        'followup_time' => ['Follow-up date and time', 'Mon 10 Nov, 04:30 PM'],
        'followup_purpose' => ['Follow-up purpose', 'Discuss quotation'],
        'quote_no' => ['Quotation number', 'QT/2026-27/0012'],
        'quote_amount' => ['Quotation amount', '₹2,45,000.00'],
        'quote_link' => ['Quotation link', 'https://crm.example.com/share/quote?t=abc123'],
        'quote_valid_until' => ['Quotation valid until', '30 Nov 2026'],
        'order_no' => ['Order number', 'SO/2026-27/0007'],
        'order_status' => ['Order status', 'Dispatched'],
        'order_amount' => ['Order balance due', '₹45,000.00'],
        'invoice_no' => ['Invoice number', 'INV/2026-27/0031'],
        'invoice_balance' => ['Invoice balance due', '₹45,000.00'],
        'invoice_due_date' => ['Invoice due date', '05 Nov 2026'],
        'recipient_name' => ['Team member receiving the alert', 'Priya'],
        'request_label' => ['What the customer asked for', 'a call back'],
        'today_count' => ['Follow-ups today (digest)', '6'],
        'overdue_count' => ['Overdue follow-ups (digest)', '2'],
        'first_item' => ['First follow-up today (digest)', '10:30 AM phone call with Rahul Sharma'],
        'followups_link' => ['Link to follow-ups list (digest)', 'https://crm.example.com/followups'],
        'product_interest' => ['Product the customer asked about', 'Commercial Treadmill T-900'],
        'executive_name' => ['Executive who owns the lead', 'Rahul Patil'],
        'team_leader_name' => ['Team leader of that executive', 'Tara Shinde'],
        'assigned_at' => ['Date and time the lead was assigned', '01 Dec 2026, 10:15 AM'],
        'overdue_duration' => ['How long the first call is overdue', '3 hours overdue (assigned 27 hours ago)'],
    ];

    /** name => [category, body, variable keys for {{1}}, {{2}}…, purpose] */
    public const TEMPLATES = [
        'lead_hello' => ['UTILITY', "Hi {{1}}, thanks for your enquiry with {{2}}! 🏋️ {{3}} will call you shortly. Reply here anytime.", ['contact_first_name', 'company', 'agent_name'], 'Short welcome for every new lead'],
        'lead_welcome' => ['MARKETING', "Hi {{1}}, thank you for contacting {{2}} about gym equipment! 🏋️ You will get a call shortly from {{3}}. Reply MENU anytime to see your quotation, order status and more.", ['contact_first_name', 'company', 'agent_name'], 'Instant welcome for every new lead'],
        'lead_followup_day1' => ['MARKETING', "Hi {{1}}, did you get a chance to think about your gym equipment requirement? We can share a quotation and a free gym layout plan. Reply YES and {{2}} will call you back. Thanks, the {{3}} team", ['contact_first_name', 'agent_name', 'company'], 'Follow-up on day 1'],
        'lead_followup_day3' => ['MARKETING', "Hi {{1}}, we supply commercial and home gym equipment with delivery, installation and warranty support. Want our best price for your requirement? Call {{2}} on {{3}} or simply reply here.", ['contact_first_name', 'agent_name', 'agent_phone'], 'Follow-up on day 3'],
        'lead_followup_day7' => ['MARKETING', "Hi {{1}}, a quick final check from {{2}}. If you are still planning your gym, reply YES for a call back or MENU to explore. We are happy to help anytime.", ['contact_first_name', 'company'], 'Follow-up on day 7'],
        'followup_confirmation' => ['UTILITY', "Hi {{1}}, your {{2}} with {{3}} from {{4}} is scheduled for {{5}}. Reply here if you need to change the time.", ['contact_first_name', 'followup_type', 'agent_name', 'company', 'followup_time'], 'Confirms a scheduled call, demo or visit'],
        'followup_reminder' => ['UTILITY', "Hi {{1}}, a reminder that your {{2}} with {{3}} is at {{4}}. Reply here if you need to reschedule. Thank you from the {{5}} team.", ['contact_first_name', 'followup_type', 'agent_name', 'followup_time', 'company'], 'Reminds the customer before a call, demo or visit'],
        'quotation_shared' => ['UTILITY', "Hi {{1}}, your quotation {{2}} for {{3}} is ready. View or download it here: {{4}} It is valid until {{5}}. Reply here with any questions.", ['contact_first_name', 'quote_no', 'quote_amount', 'quote_link', 'quote_valid_until'], 'Sends the quotation link'],
        'order_update' => ['UTILITY', "Hi {{1}}, update on your order {{2}}: it is now {{3}}. Reply MENU for full details or contact {{4}} on {{5}} for help.", ['contact_first_name', 'order_no', 'order_status', 'agent_name', 'agent_phone'], 'Order status updates'],
        'payment_reminder' => ['UTILITY', "Hi {{1}}, a friendly reminder that invoice {{2}} has {{3}} due since {{4}}. Please ignore this message if you have already paid. Thank you!", ['contact_first_name', 'invoice_no', 'invoice_balance', 'invoice_due_date'], 'Overdue invoice reminder'],
        'winback_offer' => ['MARKETING', "Hi {{1}}, it has been a while! If you are still planning your gym, {{2}} has new equipment and offers this month. Reply YES for a call back.", ['contact_first_name', 'company'], 'Win back lost leads'],
        'team_call_reminder' => ['UTILITY', "Reminder for {{1}}: {{2}} with {{3}} at {{4}}. Mobile: {{5}} Open in CRM: {{6}} Please update the outcome after the call.", ['recipient_name', 'followup_type', 'contact_name', 'followup_time', 'contact_mobile', 'crm_link'], 'Reminds the salesperson before a call'],
        'team_new_lead' => ['UTILITY', "New lead for {{1}}: {{2}} from {{3}}, mobile {{4}}. Requirement: {{5}} Open in CRM: {{6}} Please call within 15 minutes.", ['recipient_name', 'contact_name', 'city', 'contact_mobile', 'requirement', 'crm_link'], 'Alerts the salesperson about a new lead'],
        'team_daily_digest' => ['UTILITY', "Good morning {{1}}! Today you have {{2}} follow-ups and {{3}} overdue. First up: {{4}}. Open your list: {{5}} Have a great day of selling!", ['recipient_name', 'today_count', 'overdue_count', 'first_item', 'followups_link'], 'Morning summary for each salesperson'],
        // Exact wording approved by Avon Fitness. Sent only to team leaders and managers when a lead has no recorded first call.
        'avon_first_call_overdue' => ['UTILITY', "AVON FITNESS CRM – FIRST CALL OVERDUE
Dear {{1}},
A customer enquiry has not received a recorded first-call attempt within 24 hours.
Lead ID: {{2}}
Customer: {{3}}
Customer Number: {{4}}
Product: {{5}}
Executive: {{6}}
Team Leader: {{7}}
Assigned Date: {{8}}
Overdue Duration: {{9}}
Please follow up with the responsible executive immediately.
AVON FITNESS MAHARASHTRA.", ['recipient_name', 'lead_code', 'contact_name', 'contact_mobile', 'product_interest', 'executive_name', 'team_leader_name', 'assigned_at', 'overdue_duration'], 'Alerts team leaders and managers when a lead has no first call within 24 hours'],
        'team_customer_request' => ['UTILITY', "Customer request for {{1}}: {{2}} ({{3}}) asked for {{4}} on WhatsApp. Open in CRM: {{5}} Please respond quickly.", ['recipient_name', 'contact_name', 'contact_mobile', 'request_label', 'crm_link'], 'Alerts the team when a customer asks for a call or a person'],
    ];

    /** Ready-made automations. Steps: [delay value, unit, action, template, recipient]. */
    public static function automations(): array
    {
        $lost = DB::col('SELECT id FROM lead_statuses WHERE is_lost = 1');
        return [
            'instant_welcome' => ['Every new lead: instant WhatsApp welcome', 'lead_created', ['sources' => [], 'include_imported' => 1], 1, 1, [
                [0, 'minutes', 'send_contact', 'lead_hello', 'contact'],
            ]],
            'welcome_sequence' => ['New lead: salesperson alert and 7-day follow-up', 'lead_created', ['sources' => [], 'include_imported' => 0], 1, 1, [
                [0, 'minutes', 'send_team', 'team_new_lead', 'owner'],
                [1, 'days', 'send_contact', 'lead_followup_day1', 'contact'],
                [2, 'days', 'send_contact', 'lead_followup_day3', 'contact'],
                [4, 'days', 'send_contact', 'lead_followup_day7', 'contact'],
            ]],
            'followup_confirm' => ['Follow-up booked: confirm to the customer', 'followup_scheduled', ['followup_types' => ['demo', 'meeting', 'site_visit']], 0, 1, [
                [0, 'minutes', 'send_contact', 'followup_confirmation', 'contact'],
            ]],
            'customer_reminder' => ['Before a follow-up: remind the customer', 'followup_upcoming', ['followup_types' => ['call', 'demo', 'meeting', 'site_visit']], 0, 1, [
                [60, 'minutes', 'send_contact', 'followup_reminder', 'contact'],
            ]],
            'team_reminder' => ['Before a follow-up: remind the salesperson', 'followup_upcoming', ['followup_types' => []], 0, 0, [
                [15, 'minutes', 'send_team', 'team_call_reminder', 'owner'],
            ]],
            'quotation_whatsapp' => ['Quotation sent: share it on WhatsApp', 'quotation_sent', [], 0, 0, [
                [0, 'minutes', 'send_contact', 'quotation_shared', 'contact'],
            ]],
            'order_updates' => ['Order dispatched / delivered: update the customer', 'order_status_changed', ['order_statuses' => ['dispatched', 'delivered', 'installation_completed']], 0, 0, [
                [0, 'minutes', 'send_contact', 'order_update', 'contact'],
            ]],
            'payment_overdue' => ['Invoice overdue: payment reminders', 'invoice_overdue', [], 0, 0, [
                [0, 'minutes', 'send_contact', 'payment_reminder', 'contact'],
                [7, 'days', 'send_contact', 'payment_reminder', 'contact'],
            ]],
            'winback' => ['Lost lead: win-back message after 30 days', 'lead_status_changed', ['status_ids' => array_map('intval', $lost)], 1, 0, [
                [30, 'days', 'send_contact', 'winback_offer', 'contact'],
            ]],
        ];
    }

    /** Creates the ready-made automations (switched off) that do not exist yet. Returns how many were added. */
    public static function installAutomations(): int
    {
        $added = 0;
        foreach (self::automations() as $key => [$name, $trigger, $cond, $stopReply, $stopClosed, $steps]) {
            if (DB::val('SELECT 1 FROM wa_automations WHERE preset = ?', [$key])) {
                continue;
            }
            $aid = DB::insert('wa_automations', ['name' => $name, 'trigger_event' => $trigger, 'conditions' => json_encode($cond), 'is_active' => 0,
                'stop_on_reply' => $stopReply, 'stop_on_closed' => $stopClosed, 'preset' => $key, 'created_by' => Auth::id()]);
            foreach ($steps as $i => [$val, $unit, $action, $tplName, $recipient]) {
                $tpl = DB::row('SELECT id, default_params FROM wa_templates WHERE name = ? ORDER BY id LIMIT 1', [$tplName]);
                DB::insert('wa_automation_steps', ['automation_id' => $aid, 'sort_order' => $i, 'delay_value' => $val, 'delay_unit' => $unit, 'action' => $action,
                    'template_id' => $tpl['id'] ?? null, 'params' => $tpl['default_params'] ?? json_encode(self::TEMPLATES[$tplName][2] ?? []), 'recipient' => $recipient]);
            }
            $added++;
        }
        return $added;
    }

    /** Pulls every template and its approval status from Meta, then links preset steps and switches on waiting automations. */
    public static function sync(array $cfg): ?int
    {
        $n = 0;
        $after = null;
        for ($page = 0; $page < 10; $page++) {
            $res = WhatsApp::graph('GET', rawurlencode((string)$cfg['waba_id']) . '/message_templates', array_filter(['fields' => 'id,name,language,status,category,components,rejected_reason', 'limit' => 100, 'after' => $after]));
            if (!$res['ok']) {
                return $page === 0 ? null : $n;
            }
            foreach ($res['body']['data'] ?? [] as $t) {
                $body = '';
                $footer = null;
                foreach ($t['components'] ?? [] as $c) {
                    if (($c['type'] ?? '') === 'BODY') {
                        $body = (string)($c['text'] ?? '');
                    } elseif (($c['type'] ?? '') === 'FOOTER') {
                        $footer = mb_substr((string)($c['text'] ?? ''), 0, 60);
                    }
                }
                $preset = WaPresets::TEMPLATES[$t['name']] ?? null;
                $existing = DB::row('SELECT id, default_params FROM wa_templates WHERE name = ? AND language = ?', [$t['name'], $t['language']]);
                $row = ['meta_id' => (string)($t['id'] ?? ''), 'category' => mb_substr((string)($t['category'] ?? 'UTILITY'), 0, 20), 'status' => mb_substr((string)($t['status'] ?? 'PENDING'), 0, 20),
                    'body' => $body, 'footer' => $footer, 'param_count' => WaPresets::countParams($body), 'synced_at' => now(),
                    'rejected_reason' => isset($t['rejected_reason']) && $t['rejected_reason'] !== 'NONE' ? mb_substr((string)$t['rejected_reason'], 0, 255) : null];
                if ($existing) {
                    if (!$existing['default_params'] && $preset) {
                        $row['default_params'] = json_encode($preset[2]);
                    }
                    DB::update('wa_templates', $row, 'id = ?', [$existing['id']]);
                } else {
                    DB::insert('wa_templates', $row + ['name' => mb_substr((string)$t['name'], 0, 250), 'language' => mb_substr((string)$t['language'], 0, 15), 'default_params' => $preset ? json_encode($preset[2]) : null]);
                }
                $n++;
            }
            $after = $res['body']['paging']['cursors']['after'] ?? null;
            if (!$after || empty($res['body']['paging']['next'])) {
                break;
            }
        }
        setting_set('wa_last_tpl_sync', now());
        self::relinkSteps();
        self::autoEnable();
        return $n;
    }

    /** Submits one template to Meta for approval and records it. */
    public static function submit(array $cfg, string $name, string $category, string $language, string $body, array $keys, ?string $footer): array
    {
        $res = WhatsApp::graph('POST', rawurlencode((string)$cfg['waba_id']) . '/message_templates', ['name' => $name, 'language' => $language, 'category' => $category,
            'components' => WaPresets::components($body, $keys, $footer)]);
        $row = ['name' => $name, 'language' => $language, 'category' => $category, 'body' => $body, 'footer' => $footer, 'param_count' => WaPresets::countParams($body),
                'default_params' => json_encode($keys), 'meta_id' => $res['ok'] ? (string)($res['body']['id'] ?? '') : null,
                'status' => $res['ok'] ? mb_substr((string)($res['body']['status'] ?? 'PENDING'), 0, 20) : 'DRAFT', 'rejected_reason' => $res['ok'] ? null : mb_substr((string)$res['error'], 0, 255)];
        if (!$res['ok'] && $res['body'] && str_contains(strtolower((string)$res['error']), 'already')) {
            $row['status'] = 'PENDING';
            $row['rejected_reason'] = null;
        }
        $id = DB::val('SELECT id FROM wa_templates WHERE name = ? AND language = ?', [$name, $language]);
        $id ? DB::update('wa_templates', $row, 'id = ?', [$id]) : DB::insert('wa_templates', $row);
        return $res;
    }

    /** Gives preset automation steps their template once it exists (steps added before the template was submitted). */
    public static function relinkSteps(): void
    {
        // Steps are matched by action + timing, which is unique inside each ready-made automation.
        $legacy = ['welcome_sequence' => [[0, 'minutes', 'send_contact', 'lead_welcome', 'contact']]];
        foreach (self::automations() as $key => $def) {
            $aid = DB::val('SELECT id FROM wa_automations WHERE preset = ?', [$key]);
            if (!$aid) {
                continue;
            }
            $map = [];
            foreach (array_merge($def[5], $legacy[$key] ?? []) as [$val, $unit, $action, $tplName]) {
                $map[$action . ':' . $val . ':' . $unit] ??= $tplName;
            }
            foreach (DB::all("SELECT id, action, delay_value, delay_unit FROM wa_automation_steps WHERE automation_id = ? AND template_id IS NULL AND action <> 'notify_team'", [$aid]) as $r) {
                $name = $map[$r['action'] . ':' . $r['delay_value'] . ':' . $r['delay_unit']] ?? null;
                $tpl = $name ? DB::row('SELECT id, default_params FROM wa_templates WHERE name = ? ORDER BY id LIMIT 1', [$name]) : null;
                if ($tpl) {
                    DB::update('wa_automation_steps', ['template_id' => $tpl['id'], 'params' => $tpl['default_params'] ?? json_encode(self::TEMPLATES[$name][2] ?? [])], 'id = ?', [$r['id']]);
                }
            }
        }
    }

    /**
     * One click: every new lead (manual, quick lead, website, Facebook / Instagram ads, WhatsApp, import, bulk)
     * gets the short welcome. Submits the template if needed, adds the automation, and switches it on now
     * or as soon as Meta approves the template. @return array{0:string, 1:string} [ok|pending|error, message]
     */
    public static function enableInstantWelcome(): array
    {
        $cfg = WhatsApp::config();
        if (!$cfg['enabled'] || empty($cfg['waba_id'])) {
            return ['error', 'Connect WhatsApp (with the WhatsApp Business Account ID) under Setup first.'];
        }
        $tpl = DB::row("SELECT * FROM wa_templates WHERE name = 'lead_hello' ORDER BY id LIMIT 1");
        if (!$tpl || in_array($tpl['status'], ['DRAFT', 'REJECTED'], true)) {
            [$cat, $body, $keys] = self::TEMPLATES['lead_hello'];
            $res = self::submit($cfg, 'lead_hello', $cat, 'en', $body, $keys, null);
            if (!$res['ok'] && !str_contains(strtolower((string)$res['error']), 'already')) {
                return ['error', 'Meta did not accept the welcome template: ' . $res['error']];
            }
            self::sync($cfg);
        }
        self::installAutomations();
        $aid = (int)DB::val("SELECT id FROM wa_automations WHERE preset = 'instant_welcome'");
        DB::update('wa_automations', ['conditions' => json_encode(['sources' => [], 'include_imported' => 1]), 'stop_on_closed' => 1], 'id = ?', [$aid]);
        self::relinkSteps();
        setting_set('wa_autoenable', (string)$aid);
        if (self::autoEnable()) {
            return ['ok', 'Done. Every new lead now gets an instant WhatsApp welcome, however the lead is added.'];
        }
        return ['pending', 'The short welcome template was sent to Meta for approval. The CRM switches the welcome on by itself as soon as Meta approves it (checked every 30 minutes; “Sync from Meta” checks now).'];
    }

    /** Switches on the automation waiting for approval once all its templates are approved. Returns true when it is on. */
    public static function autoEnable(): bool
    {
        $aid = (int)setting('wa_autoenable', '0');
        if (!$aid || !WhatsApp::cloudReady()) {
            return false;
        }
        $notReady = (int)DB::val("SELECT COUNT(*) FROM wa_automation_steps s LEFT JOIN wa_templates t ON t.id = s.template_id
                                  WHERE s.automation_id = ? AND s.action <> 'notify_team' AND (t.id IS NULL OR t.status <> 'APPROVED')", [$aid]);
        if ($notReady) {
            return false;
        }
        DB::update('wa_automations', ['is_active' => 1], 'id = ?', [$aid]);
        setting_set('wa_autoenable', '');
        if (DB::val("SELECT preset FROM wa_automations WHERE id = ?", [$aid]) === 'instant_welcome') {
            // The older 7-day sequence also greeted at minute 0: drop that step so a new lead gets one short welcome.
            DB::run("DELETE s FROM wa_automation_steps s JOIN wa_automations a ON a.id = s.automation_id JOIN wa_templates t ON t.id = s.template_id
                     WHERE a.trigger_event = 'lead_created' AND a.id <> ? AND s.action = 'send_contact' AND s.delay_value = 0 AND t.name = 'lead_welcome'", [$aid]);
        }
        Notifier::send(Notifier::usersWith('whatsapp.manage'), 'whatsapp_ready', 'WhatsApp welcome is on', 'Meta approved the welcome template. Every new lead now gets a WhatsApp message.', Notifier::link('whatsapp/automations'), 'wa-welcome-on:' . $aid);
        return true;
    }

    /** Meta "components" payload for a body with {{n}} variables (example values come from VARS). */
    public static function components(string $body, array $varKeys, ?string $footer = null): array
    {
        $body = trim($body);
        $comp = ['type' => 'BODY', 'text' => $body];
        $n = self::countParams($body);
        if ($n) {
            $examples = [];
            for ($i = 0; $i < $n; $i++) {
                $examples[] = self::VARS[$varKeys[$i] ?? ''][1] ?? ('example ' . ($i + 1));
            }
            $comp['example'] = ['body_text' => [$examples]];
        }
        $out = [$comp];
        if ($footer !== null && trim($footer) !== '') {
            $out[] = ['type' => 'FOOTER', 'text' => mb_substr(trim($footer), 0, 60)];
        }
        return $out;
    }

    public static function countParams(string $body): int
    {
        preg_match_all('/\{\{(\d+)\}\}/', $body, $m);
        return $m[1] ? max(array_map('intval', $m[1])) : 0;
    }

    /** Checks Meta's body rules before submitting, so the user gets a clear message instead of a rejection. */
    public static function validateBody(string $body): ?string
    {
        $body = trim($body);
        if ($body === '') {
            return 'Write the message text.';
        }
        if (mb_strlen($body) > 1024) {
            return 'The message can be at most 1,024 characters.';
        }
        preg_match_all('/\{\{(\d+)\}\}/', $body, $m);
        $nums = array_map('intval', $m[1]);
        if ($nums && array_values(array_unique($nums)) !== range(1, count(array_unique($nums)))) {
            return 'Number the variables in order: {{1}}, {{2}}, {{3}}…';
        }
        if (preg_match('/^\{\{\d+\}\}/', $body) || preg_match('/\{\{\d+\}\}[\s\p{P}]*$/u', $body)) {
            return 'Meta does not allow the message to start or end with a variable. Add some words before or after it.';
        }
        if (preg_match('/\{\{\d+\}\}\s*\{\{\d+\}\}/', $body)) {
            return 'Two variables cannot be next to each other. Put some words between them.';
        }
        return null;
    }
}
