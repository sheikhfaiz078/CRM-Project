<?php
declare(strict_types=1);

/**
 * WhatsApp self-service for customers (replies inside the 24-hour window, so
 * no templates are needed). A customer can type MENU (or hi / hello) at any
 * time, tap an option in the list, or type its number:
 *   1 My quotation · 2 Order status · 3 Payments · 4 Product catalogue
 *   5 Request a call back · 6 Talk to our team
 * STOP opts out of automatic messages, START opts back in. YES (used in the
 * follow-up templates) books a call back. Any other text is left for the team,
 * with at most one automatic menu every 12 hours.
 */
final class WaBot
{
    public const MENU = [
        'quote' => ['My quotation', 'See and download your latest quotation'],
        'order' => ['Order status', 'Where is my order?'],
        'payment' => ['Payments', 'Amount due and invoices'],
        'catalogue' => ['Product catalogue', 'Browse our gym equipment'],
        'callback' => ['Request a call back', 'Our expert will call you'],
        'agent' => ['Talk to our team', 'Chat with a person here'],
    ];
    private const NUMBERS = ['1' => 'quote', '2' => 'order', '3' => 'payment', '4' => 'catalogue', '5' => 'callback', '6' => 'agent'];
    private const MENU_WORDS = ['hi', 'hii', 'hello', 'hey', 'menu', 'help', 'options', '0', 'namaste'];

    /** @param array $contact wa_contacts row  @param string $text what the customer typed  @param ?string $choice id of a tapped list option */
    public static function handle(array $contact, string $text, ?string $choice, bool $isNew): void
    {
        if (setting('wa_bot_enabled', '1') !== '1' || !WhatsApp::cloudReady() || $contact['user_id']) {
            return;
        }
        $t = strtolower(trim(preg_replace('/[^\p{L}\p{N} ]+/u', '', $text) ?? ''));
        $to = (string)$contact['wa_id'];
        $log = ['lead_id' => $contact['lead_id'] ? (int)$contact['lead_id'] : null, 'customer_id' => $contact['customer_id'] ? (int)$contact['customer_id'] : null, 'source' => 'bot', 'sent_by' => null];
        $company = (string)setting('company_name', 'our team');

        if (in_array($t, ['stop', 'unsubscribe', 'stop all'], true)) {
            WhatsApp::touchContact($to, ['opted_out_at' => now()]);
            WaAutomation::onReply($log['lead_id'], $log['customer_id']);
            WhatsApp::sendText($to, 'You will no longer receive automatic WhatsApp messages from ' . $company . '. Reply START to subscribe again.', $log);
            return;
        }
        if (in_array($t, ['start', 'subscribe'], true)) {
            WhatsApp::touchContact($to, ['opted_out_at' => null]);
            WhatsApp::sendText($to, 'Welcome back! You will receive updates from ' . $company . ' again. Reply MENU to see what we can help with.', $log);
            return;
        }
        $key = ($choice !== null && isset(self::MENU[$choice])) ? $choice : (self::NUMBERS[$t] ?? (in_array($t, ['yes', 'yes please', 'call me', 'callback', 'call back'], true) ? 'callback' : null));
        if ($key) {
            self::answer($contact, $key, $log);
            return;
        }
        $humanActive = $contact['human_reply_at'] && strtotime((string)$contact['human_reply_at']) > time() - 7200;
        $recentMenu = $contact['bot_prompted_at'] && strtotime((string)$contact['bot_prompted_at']) > time() - 43200;
        if (in_array($t, self::MENU_WORDS, true) || $isNew || (!$humanActive && !$recentMenu)) {
            self::menu($contact, $log);
        }
    }

    public static function menu(array $contact, array $log): void
    {
        $name = self::firstName($contact);
        $body = 'Hi' . ($name !== '' ? ' ' . $name : '') . '! 👋 Welcome to ' . setting('company_name', 'our store') . '. Choose an option below, or simply type your question and our team will reply here.';
        $res = WhatsApp::sendList((string)$contact['wa_id'], $body, 'Choose option', self::MENU, $log);
        if ($res['ok']) {
            WhatsApp::touchContact((string)$contact['wa_id'], ['bot_prompted_at' => now()]);
        }
    }

    private static function firstName(array $contact): string
    {
        $name = '';
        if ($contact['lead_id']) {
            $name = (string)DB::val('SELECT full_name FROM leads WHERE id = ?', [$contact['lead_id']]);
        } elseif ($contact['customer_id']) {
            $name = (string)DB::val('SELECT name FROM customers WHERE id = ?', [$contact['customer_id']]);
        }
        $name = $name !== '' ? $name : (string)$contact['profile_name'];
        return (string)(strtok(trim($name), ' ') ?: '');
    }

    private static function customerId(array $contact): ?int
    {
        if ($contact['customer_id']) {
            return (int)$contact['customer_id'];
        }
        $id = $contact['lead_id'] ? DB::val('SELECT customer_id FROM leads WHERE id = ?', [$contact['lead_id']]) : null;
        return $id ? (int)$id : null;
    }

    private static function answer(array $contact, string $key, array $log): void
    {
        $to = (string)$contact['wa_id'];
        $leadId = $contact['lead_id'] ? (int)$contact['lead_id'] : 0;
        $custId = self::customerId($contact) ?? 0;
        $footer = "\n\nReply MENU for more options.";
        switch ($key) {
            case 'quote':
                $q = DB::row("SELECT * FROM quotations WHERE deleted_at IS NULL AND (lead_id = ? OR customer_id = ?) AND status IN ('sent','viewed','negotiation','approved','converted','expired') ORDER BY id DESC LIMIT 1", [$leadId, $custId]);
                if (!$q) {
                    WhatsApp::sendText($to, "We have not sent you a quotation yet. Reply 5 and our expert will call you to prepare one." . $footer, $log);
                    return;
                }
                if (!$q['share_token']) {
                    $q['share_token'] = bin2hex(random_bytes(20));
                    DB::update('quotations', ['share_token' => $q['share_token']], 'id = ?', [$q['id']]);
                }
                WhatsApp::sendText($to, "📄 Quotation " . $q['quote_number'] . "\nAmount: " . inr($q['grand_total']) . "\nValid until: " . fdate($q['valid_until'])
                    . ($q['status'] === 'expired' ? ' (expired, reply 5 for an updated quote)' : '') . "\n\nView or download: " . absolute_url('share/quote', ['t' => $q['share_token']]) . $footer, $log);
                return;
            case 'order':
                $o = $custId ? DB::row("SELECT * FROM orders WHERE customer_id = ? AND status <> 'cancelled' ORDER BY id DESC LIMIT 1", [$custId]) : null;
                if (!$o) {
                    WhatsApp::sendText($to, "We could not find an order for this number. Reply 6 to talk to our team." . $footer, $log);
                    return;
                }
                WhatsApp::sendText($to, "📦 Order " . $o['order_number'] . "\nStatus: " . (lists('order_status')[$o['status']] ?? $o['status'])
                    . ($o['expected_delivery_date'] ? "\nExpected delivery: " . fdate($o['expected_delivery_date']) : '')
                    . "\nOrder value: " . inr($o['grand_total']) . ((float)$o['balance_due'] > 0 ? "\nBalance due: " . inr($o['balance_due']) : "\nFully paid ✅") . $footer, $log);
                return;
            case 'payment':
                $inv = $custId ? DB::all("SELECT invoice_number, balance_due, due_date FROM invoices WHERE customer_id = ? AND status IN ('pending','partially_paid','overdue') AND balance_due > 0 ORDER BY due_date LIMIT 5", [$custId]) : [];
                if (!$inv) {
                    WhatsApp::sendText($to, "You have no pending payments with us. Thank you! 🙏" . $footer, $log);
                    return;
                }
                $total = array_sum(array_map(fn($i) => (float)$i['balance_due'], $inv));
                $lines = array_map(fn($i) => '• ' . $i['invoice_number'] . ': ' . inr($i['balance_due']) . ($i['due_date'] ? ' (due ' . fdate($i['due_date']) . ')' : ''), $inv);
                $bank = trim((string)setting('bank_details', ''));
                WhatsApp::sendText($to, "💳 Amount due: " . inr($total) . "\n" . implode("\n", $lines) . ($bank !== '' ? "\n\nBank details:\n" . $bank : '') . $footer, $log);
                return;
            case 'catalogue':
                $url = trim((string)setting('wa_catalogue_url', '')) ?: trim((string)setting('company_website', ''));
                // Each category once, and only categories that actually contain active products.
                $cats = DB::col("SELECT c.name FROM product_categories c WHERE c.parent_id IS NULL AND c.is_active = 1
                    AND EXISTS (SELECT 1 FROM products p WHERE p.category_id = c.id AND p.status = 'active') GROUP BY c.name ORDER BY MIN(c.sort_order), c.name LIMIT 8");
                WhatsApp::sendText($to, "🏋️ Our range: " . ($cats ? implode(', ', $cats) : 'commercial and home gym equipment') . '.'
                    . ($url !== '' ? "\n\nBrowse the catalogue: " . $url : '') . "\n\nTell us what you are looking for and we will share the best price." . $footer, $log);
                return;
            case 'callback':
            case 'agent':
                $owner = self::owner($contact);
                $label = $key === 'callback' ? 'a call back' : 'to chat with the team';
                if ($key === 'callback' && ($leadId || $custId)) {
                    $exists = DB::val("SELECT 1 FROM followups WHERE status = 'pending' AND followup_type = 'call' AND scheduled_at < NOW() + INTERVAL 2 HOUR AND (lead_id = ? OR customer_id = ?) LIMIT 1", [$leadId, $custId]);
                    if ($exists) {
                        WhatsApp::sendText($to, '👍 Your call-back request is already with our team. We will call you shortly.', $log);
                        return;
                    }
                    FollowupService::schedule(['lead_id' => $leadId ?: null, 'customer_id' => $custId ?: null, 'followup_type' => 'call', 'scheduled_at' => date('Y-m-d H:i:s', time() + 1200),
                        'remind_before_min' => 0, 'purpose' => 'Customer asked for a call back on WhatsApp', 'assigned_to' => $owner]);
                }
                $who = $leadId ? DB::val('SELECT full_name FROM leads WHERE id = ?', [$leadId]) : ($custId ? DB::val('SELECT name FROM customers WHERE id = ?', [$custId]) : ($contact['profile_name'] ?: '+' . $to));
                $path = $leadId ? Notifier::link('leads/view', ['id' => $leadId]) : ($custId ? Notifier::link('customers/view', ['id' => $custId]) : Notifier::link('whatsapp', ['wa' => $to]));
                $team = $owner ? [$owner] : Notifier::usersWith('whatsapp.manage');
                Notifier::send($team, 'whatsapp_request', 'WhatsApp: ' . $who . ' asked for ' . $label, '+' . $to, $path);
                WaAutomation::alertTeam($team, 'team_customer_request', ['contact_name' => (string)$who, 'contact_mobile' => '+' . $to, 'request_label' => $label,
                    'crm_link' => absolute_url($leadId ? 'leads/view' : ($custId ? 'customers/view' : 'whatsapp'), $leadId ? ['id' => $leadId] : ($custId ? ['id' => $custId] : ['wa' => $to]))]);
                $agent = $owner ? (string)DB::val('SELECT name FROM users WHERE id = ?', [$owner]) : '';
                WhatsApp::sendText($to, $key === 'callback'
                    ? '✅ Thank you! ' . ($agent !== '' ? $agent : 'Our expert') . ' will call you shortly on +' . $to . '.'
                    : '👋 Thank you! ' . ($agent !== '' ? $agent : 'Someone from our team') . ' will reply to you here shortly.', $log);
                return;
        }
    }

    /** Salesperson responsible for this contact (lead owner, account manager, else round robin). */
    private static function owner(array $contact): ?int
    {
        $id = 0;
        if ($contact['lead_id']) {
            $id = (int)DB::val('SELECT assigned_to FROM leads WHERE id = ?', [$contact['lead_id']]);
        }
        if (!$id && ($cid = self::customerId($contact))) {
            $id = (int)DB::val('SELECT account_manager_id FROM customers WHERE id = ?', [$cid]);
        }
        if (!$id && setting('assignment_mode', 'manual') === 'round_robin') {
            $id = (int)LeadService::nextRoundRobin();
        }
        return $id ?: null;
    }
}
