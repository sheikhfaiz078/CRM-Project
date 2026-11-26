<?php
declare(strict_types=1);

/**
 * WhatsApp automation engine.
 *
 * An automation = trigger + conditions + ordered steps. When a CRM event
 * happens, fire() enrols the record in every matching active automation
 * (one "run" per record, de-duplicated). processDue() executes due steps:
 * right after the request that caused them, and from cron for later steps.
 *
 * Safety rules applied before every step:
 *  - stop when the contact replies (if enabled), opts out (STOP), or the
 *    lead is won/lost (if enabled) or moved off the triggering status;
 *  - stop when the follow-up was completed, cancelled or rescheduled, the
 *    order moved on, or the invoice was paid;
 *  - messages to customers wait for the end of quiet hours (team alerts don't);
 *  - only Meta-APPROVED templates are sent.
 */
final class WaAutomation
{
    public const TRIGGERS = [
        'lead_created' => 'A new lead is created',
        'lead_status_changed' => 'A lead moves to a status',
        'followup_scheduled' => 'A follow-up is scheduled',
        'followup_upcoming' => 'Before a scheduled follow-up (reminder)',
        'quotation_sent' => 'A quotation is marked as sent',
        'order_status_changed' => 'An order moves to a status',
        'invoice_overdue' => 'An invoice becomes overdue',
    ];
    public const ACTIONS = [
        'send_contact' => 'Send WhatsApp to the lead / customer',
        'send_team' => 'Send WhatsApp to the team',
        'notify_team' => 'Notify the team in the CRM',
    ];
    public const RECIPIENTS = [
        'owner' => 'Assigned salesperson',
        'manager' => "Salesperson's manager",
        'admins' => 'WhatsApp managers (admins)',
    ];

    private static array $pending = [];
    private static bool $flushRegistered = false;

    public static function ready(): bool
    {
        return (int)setting('schema_version', '1') >= 2;
    }

    // ------------------------------------------------------------------ enrol
    /** Called by the CRM when something happens. Never throws: automations must not break normal work. */
    public static function fire(string $event, array $ref): void
    {
        if (!self::ready() || !isset(self::TRIGGERS[$event])) {
            return;
        }
        try {
            $autos = DB::all('SELECT * FROM wa_automations WHERE is_active = 1 AND trigger_event = ?', [$event]);
            if (!$autos) {
                return;
            }
            $s = self::subject($event, $ref);
            if (!$s) {
                return;
            }
            foreach ($autos as $a) {
                $cond = json_decode((string)$a['conditions'], true) ?: [];
                if (!self::matches($event, $cond, $s)) {
                    continue;
                }
                $steps = self::steps((int)$a['id']);
                if (!$steps) {
                    continue;
                }
                if ($s['lead_id'] && in_array($event, ['lead_created', 'lead_status_changed'], true)
                    && DB::val("SELECT 1 FROM wa_runs WHERE automation_id = ? AND lead_id = ? AND status = 'active'", [$a['id'], $s['lead_id']])) {
                    continue;
                }
                $first = 0;
                $runAt = null;
                foreach ($steps as $i => $st) {
                    if (($runAt = self::timeFor($a, $st, $s, time())) !== null) {
                        $first = $i;
                        break;
                    }
                }
                if ($runAt === null) {
                    continue;
                }
                $key = 'a' . $a['id'] . ':' . $s['key'];
                $ins = DB::run('INSERT IGNORE INTO wa_runs (automation_id, dedupe_key, lead_id, customer_id, ref_type, ref_id, next_step, next_run_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                    [$a['id'], $key, $s['lead_id'], $s['customer_id'], $s['ref_type'], $s['ref_id'], $first, date('Y-m-d H:i:s', $runAt), 'active']);
                if ($ins->rowCount() === 1 && $runAt <= time()) {
                    self::$pending[] = (int)DB::val('SELECT id FROM wa_runs WHERE dedupe_key = ?', [$key]);
                }
            }
            if (self::$pending) {
                self::flushLater();
            }
        } catch (Throwable $e) {
            app_log('error', 'WhatsApp automation (' . $event . '): ' . $e->getMessage());
        }
    }

    /** Facts about the record that triggered the event (used for conditions and timing). */
    private static function subject(string $event, array $ref): ?array
    {
        $s = ['key' => '', 'lead_id' => null, 'customer_id' => null, 'ref_type' => null, 'ref_id' => null, 'method' => $ref['method'] ?? null,
              'source_id' => null, 'status_id' => null, 'followup_type' => null, 'followup_at' => null, 'order_status' => null];
        switch ($event) {
            case 'lead_created':
            case 'lead_status_changed':
                $l = DB::row('SELECT id, customer_id, source_id, status_id FROM leads WHERE id = ? AND deleted_at IS NULL', [(int)($ref['lead_id'] ?? 0)]);
                if (!$l) {
                    return null;
                }
                $s = array_merge($s, ['lead_id' => (int)$l['id'], 'customer_id' => $l['customer_id'] ? (int)$l['customer_id'] : null, 'source_id' => $l['source_id'], 'status_id' => (int)$l['status_id']]);
                $s['key'] = $event === 'lead_created' ? 'lead:' . $l['id'] : 'lead:' . $l['id'] . ':s' . $l['status_id'] . ':' . time();
                return $s;
            case 'followup_scheduled':
            case 'followup_upcoming':
                $f = DB::row('SELECT * FROM followups WHERE id = ?', [(int)($ref['followup_id'] ?? 0)]);
                if (!$f || $f['status'] !== 'pending') {
                    return null;
                }
                return array_merge($s, ['key' => 'followup:' . $f['id'], 'lead_id' => $f['lead_id'] ? (int)$f['lead_id'] : null, 'customer_id' => $f['customer_id'] ? (int)$f['customer_id'] : null,
                    'ref_type' => 'followup', 'ref_id' => (int)$f['id'], 'followup_type' => $f['followup_type'], 'followup_at' => strtotime($f['scheduled_at']), 'followup_created' => strtotime($f['created_at'])]);
            case 'quotation_sent':
                $q = DB::row('SELECT id, lead_id, customer_id FROM quotations WHERE id = ?', [(int)($ref['quotation_id'] ?? 0)]);
                return $q ? array_merge($s, ['key' => 'quotation:' . $q['id'], 'lead_id' => $q['lead_id'] ? (int)$q['lead_id'] : null, 'customer_id' => $q['customer_id'] ? (int)$q['customer_id'] : null, 'ref_type' => 'quotation', 'ref_id' => (int)$q['id']]) : null;
            case 'order_status_changed':
                $o = DB::row('SELECT id, lead_id, customer_id, status FROM orders WHERE id = ?', [(int)($ref['order_id'] ?? 0)]);
                return $o ? array_merge($s, ['key' => 'order:' . $o['id'] . ':' . $o['status'], 'lead_id' => $o['lead_id'] ? (int)$o['lead_id'] : null, 'customer_id' => (int)$o['customer_id'], 'ref_type' => 'order', 'ref_id' => (int)$o['id'], 'order_status' => $o['status']]) : null;
            case 'invoice_overdue':
                $i = DB::row('SELECT i.id, i.customer_id, o.lead_id FROM invoices i JOIN orders o ON o.id = i.order_id WHERE i.id = ?', [(int)($ref['invoice_id'] ?? 0)]);
                return $i ? array_merge($s, ['key' => 'invoice:' . $i['id'], 'lead_id' => $i['lead_id'] ? (int)$i['lead_id'] : null, 'customer_id' => (int)$i['customer_id'], 'ref_type' => 'invoice', 'ref_id' => (int)$i['id']]) : null;
        }
        return null;
    }

    private static function matches(string $event, array $cond, array $s): bool
    {
        $ints = static fn($v) => array_map('intval', (array)$v);
        switch ($event) {
            case 'lead_created':
                if (in_array($s['method'], ['import', 'bulk'], true) && empty($cond['include_imported'])) {
                    return false;
                }
                return empty($cond['sources']) || in_array((int)$s['source_id'], $ints($cond['sources']), true);
            case 'lead_status_changed':
                return !empty($cond['status_ids']) && in_array((int)$s['status_id'], $ints($cond['status_ids']), true);
            case 'followup_scheduled':
            case 'followup_upcoming':
                return empty($cond['followup_types']) || in_array($s['followup_type'], (array)$cond['followup_types'], true);
            case 'order_status_changed':
                return empty($cond['order_statuses']) || in_array($s['order_status'], (array)$cond['order_statuses'], true);
        }
        return true;
    }

    public static function steps(int $automationId): array
    {
        return DB::all('SELECT * FROM wa_automation_steps WHERE automation_id = ? ORDER BY sort_order, id', [$automationId]);
    }

    private static function delaySeconds(array $step): int
    {
        $unit = ['minutes' => 60, 'hours' => 3600, 'days' => 86400][$step['delay_unit']] ?? 60;
        return max(0, (int)$step['delay_value']) * $unit;
    }

    /** When a step should run, or null when it can no longer be useful (e.g. a reminder after the appointment). */
    private static function timeFor(array $a, array $step, array $s, int $base): ?int
    {
        $secs = self::delaySeconds($step);
        if ($a['trigger_event'] === 'followup_upcoming') {
            $at = (int)($s['followup_at'] ?? 0);
            if ($at <= time()) {
                return null;
            }
            // Booked only minutes ahead (e.g. a call-back request): the customer needs no extra reminder.
            if ($step['action'] === 'send_contact' && $at - time() < $secs && time() - (int)($s['followup_created'] ?? 0) < 600) {
                return null;
            }
            $t = max(time(), $at - $secs);
        } else {
            $t = $base + $secs;
        }
        if ($step['action'] === 'send_contact') {
            $t = self::outsideQuietHours($t);
            if ($a['trigger_event'] === 'followup_upcoming' && $t >= (int)$s['followup_at'] - 300) {
                return null;
            }
        }
        return $t;
    }

    /** Messages to customers are held until the end of quiet hours (default 21:00 to 09:00). */
    public static function outsideQuietHours(int $t): int
    {
        $start = (string)setting('wa_quiet_start', '21:00');
        $end = (string)setting('wa_quiet_end', '09:00');
        if (!preg_match('/^\d{2}:\d{2}$/', $start) || !preg_match('/^\d{2}:\d{2}$/', $end) || $start === $end) {
            return $t;
        }
        $hm = date('H:i', $t);
        $quiet = $start < $end ? ($hm >= $start && $hm < $end) : ($hm >= $start || $hm < $end);
        if (!$quiet) {
            return $t;
        }
        $endToday = (int)strtotime(date('Y-m-d', $t) . ' ' . $end);
        return $endToday > $t ? $endToday : (int)strtotime('+1 day', $endToday);
    }

    // ---------------------------------------------------------------- execute
    private static function flushLater(): void
    {
        if (self::$flushRegistered) {
            return;
        }
        self::$flushRegistered = true;
        register_shutdown_function(static function (): void {
            // Send the response to the browser first, then talk to WhatsApp.
            if (PHP_SAPI !== 'cli') {
                if (function_exists('fastcgi_finish_request')) {
                    @fastcgi_finish_request();
                } elseif (function_exists('litespeed_finish_request')) {
                    @litespeed_finish_request();
                }
            }
            try {
                self::processDue(25, self::$pending);
            } catch (Throwable $e) {
                app_log('error', 'WhatsApp automation flush: ' . $e->getMessage());
            }
        });
    }

    /** Runs due steps. $ids limits it to specific runs (used right after an event). Returns runs processed. */
    public static function processDue(int $limit = 100, ?array $ids = null): int
    {
        if (!self::ready()) {
            return 0;
        }
        // Compare with PHP's clock: next_run_at is written with it, and on shared hosting the database server's
        // clock can be seconds apart. Runs created by this request get extra slack so they always go out at once.
        $p = [date('Y-m-d H:i:s', time() + ($ids !== null ? 300 : 0))];
        $sql = "SELECT * FROM wa_runs WHERE status = 'active' AND next_run_at IS NOT NULL AND next_run_at <= ?";
        if ($ids !== null) {
            $ids = array_values(array_filter(array_map('intval', $ids)));
            if (!$ids) {
                return 0;
            }
            $sql .= ' AND id IN (' . DB::in($ids, $p) . ')';
        }
        $n = 0;
        foreach (DB::all($sql . ' ORDER BY next_run_at LIMIT ' . max(1, $limit), $p) as $run) {
            // Claim the run so a parallel cron cannot send the same step twice.
            if (!DB::run("UPDATE wa_runs SET next_run_at = NULL WHERE id = ? AND status = 'active' AND next_run_at IS NOT NULL", [$run['id']])->rowCount()) {
                continue;
            }
            try {
                self::advance($run);
            } catch (Throwable $e) {
                self::finish((int)$run['id'], 'failed', 'Error: ' . $e->getMessage());
                app_log('error', 'WhatsApp automation run ' . $run['id'] . ': ' . $e->getMessage());
            }
            $n++;
        }
        return $n;
    }

    private static function advance(array $run): void
    {
        $id = (int)$run['id'];
        $a = DB::row('SELECT * FROM wa_automations WHERE id = ?', [$run['automation_id']]);
        if (!$a || !(int)$a['is_active']) {
            self::finish($id, 'stopped', 'Automation switched off');
            return;
        }
        $steps = self::steps((int)$a['id']);
        $i = (int)$run['next_step'];
        $sent = (int)$run['sent_count'];
        for ($guardLoop = 0; $guardLoop < 10; $guardLoop++) {
            if (!isset($steps[$i])) {
                self::finish($id, 'done', null, $i, $sent);
                return;
            }
            $ctx = self::context($run);
            if ($ctx === null) {
                self::finish($id, 'stopped', 'The record no longer exists', $i, $sent);
                return;
            }
            if ($why = self::guard($a, $run, $ctx)) {
                self::finish($id, 'stopped', $why, $i, $sent);
                return;
            }
            $step = $steps[$i];
            if ($step['action'] === 'send_contact' && ($later = self::outsideQuietHours(time())) > time() + 30) {
                $t = self::timeFor($a, $step, $ctx['subject'], $later - self::delaySeconds($step));
                if ($t !== null) {
                    DB::update('wa_runs', ['next_step' => $i, 'next_run_at' => date('Y-m-d H:i:s', $t), 'sent_count' => $sent], 'id = ?', [$id]);
                    return;
                }
                $i++;
                continue;
            }
            $res = self::execute($a, $run, $step, $ctx);
            if (!empty($res['stop'])) {
                self::finish($id, 'stopped', $res['stop'], $i, $sent);
                return;
            }
            if (!$res['ok']) {
                self::finish($id, 'failed', $res['error'], $i, $sent);
                self::alertFailure($a, (string)$res['error']);
                return;
            }
            $sent += (int)($res['sent'] ?? 0);
            $i++;
            $next = null;
            while (isset($steps[$i]) && ($next = self::timeFor($a, $steps[$i], $ctx['subject'], time())) === null) {
                $i++;
            }
            if (!isset($steps[$i])) {
                self::finish($id, 'done', null, $i, $sent);
                return;
            }
            if ($next > time()) {
                DB::update('wa_runs', ['next_step' => $i, 'next_run_at' => date('Y-m-d H:i:s', $next), 'sent_count' => $sent], 'id = ?', [$id]);
                return;
            }
        }
        DB::update('wa_runs', ['next_step' => $i, 'next_run_at' => now(), 'sent_count' => $sent], 'id = ?', [$id]);
    }

    private static function finish(int $id, string $status, ?string $reason = null, ?int $step = null, ?int $sent = null): void
    {
        $u = ['status' => $status, 'next_run_at' => null, 'stop_reason' => $reason !== null ? mb_substr($reason, 0, 160) : null];
        if ($step !== null) {
            $u['next_step'] = $step;
        }
        if ($sent !== null) {
            $u['sent_count'] = $sent;
        }
        DB::update('wa_runs', $u, 'id = ?', [$id]);
    }

    /** Everything needed to decide and to fill template variables. */
    private static function context(array $run): ?array
    {
        $c = ['lead' => null, 'customer' => null, 'followup' => null, 'quotation' => null, 'order' => null, 'invoice' => null, 'name' => '', 'mobile' => '', 'owner_id' => null, 'subject' => []];
        if ($run['lead_id']) {
            $c['lead'] = DB::row('SELECT * FROM leads WHERE id = ?', [$run['lead_id']]);
            if (!$c['lead']) {
                return null;
            }
        }
        $custId = $run['customer_id'] ?: ($c['lead']['customer_id'] ?? null);
        if ($custId) {
            $c['customer'] = DB::row('SELECT * FROM customers WHERE id = ?', [$custId]);
        }
        if ($run['ref_type'] && $run['ref_id']) {
            $table = ['followup' => 'followups', 'quotation' => 'quotations', 'order' => 'orders', 'invoice' => 'invoices'][$run['ref_type']] ?? null;
            if ($table) {
                $c[$run['ref_type']] = DB::row('SELECT * FROM ' . $table . ' WHERE id = ?', [$run['ref_id']]);
                if (!$c[$run['ref_type']]) {
                    return null;
                }
            }
        }
        $doc = $c['quotation'] ?? $c['order'] ?? $c['invoice'];
        if ($c['lead'] && !$c['customer']) {
            $c['name'] = (string)$c['lead']['full_name'];
            $c['mobile'] = (string)$c['lead']['mobile'];
        } elseif ($c['customer']) {
            $c['name'] = (string)$c['customer']['name'];
            $c['mobile'] = (string)$c['customer']['mobile'];
        }
        if ($doc) {
            $c['name'] = $c['name'] ?: (string)($doc['bill_name'] ?? '');
            $c['mobile'] = $c['mobile'] ?: (string)($doc['bill_phone'] ?? '');
        }
        $c['wa_id'] = $c['mobile'] !== '' ? WhatsApp::waId($c['mobile']) : '';
        $c['owner_id'] = (int)($c['followup']['assigned_to'] ?? $c['quotation']['assigned_to'] ?? $c['order']['assigned_to'] ?? 0)
            ?: (int)($c['lead']['assigned_to'] ?? 0) ?: (int)($c['customer']['account_manager_id'] ?? 0) ?: null;
        if ($c['invoice'] && !$c['owner_id']) {
            $c['owner_id'] = (int)DB::val('SELECT assigned_to FROM orders WHERE id = ?', [$c['invoice']['order_id']]) ?: null;
        }
        $c['subject'] = ['followup_at' => $c['followup'] ? strtotime($c['followup']['scheduled_at']) : null, 'followup_created' => $c['followup'] ? strtotime($c['followup']['created_at']) : null];
        $c['run'] = $run;
        return $c;
    }

    /** Returns why the run must stop, or null to continue. */
    private static function guard(array $a, array $run, array $c): ?string
    {
        if ($l = $c['lead']) {
            if ($l['deleted_at']) {
                return 'Lead deleted';
            }
            if ($a['trigger_event'] === 'lead_status_changed') {
                $want = array_map('intval', (array)((json_decode((string)$a['conditions'], true) ?: [])['status_ids'] ?? []));
                if (!in_array((int)$l['status_id'], $want, true)) {
                    return 'Lead moved to another status';
                }
            } elseif ((int)$a['stop_on_closed'] && DB::val('SELECT 1 FROM lead_statuses WHERE id = ? AND (is_won = 1 OR is_lost = 1)', [$l['status_id']])) {
                return 'Lead closed (won or lost)';
            }
        }
        if ((int)$a['stop_on_reply'] && $c['wa_id'] !== ''
            && DB::val("SELECT 1 FROM whatsapp_messages WHERE wa_id = ? AND direction = 'in' AND created_at > ? LIMIT 1", [$c['wa_id'], $run['started_at']])) {
            return 'Contact replied on WhatsApp';
        }
        if ($f = $c['followup']) {
            if ($f['status'] !== 'pending') {
                return 'Follow-up ' . $f['status'];
            }
            if ($a['trigger_event'] === 'followup_upcoming' && strtotime($f['scheduled_at']) <= time()) {
                return 'Follow-up time has passed';
            }
        }
        if ($o = $c['order']) {
            $want = substr((string)strrchr((string)$run['dedupe_key'], ':'), 1);
            if ($want !== '' && $o['status'] !== $want) {
                return 'Order moved to ' . (lists('order_status')[$o['status']] ?? $o['status']);
            }
        }
        if ($inv = $c['invoice']) {
            if ((float)$inv['balance_due'] <= 0.009 || in_array($inv['status'], ['paid', 'cancelled', 'refunded'], true)) {
                return 'Invoice paid or cancelled';
            }
        }
        return null;
    }

    /** @return array{ok:bool, error?:?string, stop?:string, sent?:int} */
    private static function execute(array $a, array $run, array $step, array $c): array
    {
        $tpl = $step['template_id'] ? DB::row('SELECT * FROM wa_templates WHERE id = ?', [$step['template_id']]) : null;
        $keys = json_decode((string)$step['params'], true) ?: [];
        $log = ['lead_id' => isset($c['lead']['id']) ? (int)$c['lead']['id'] : null, 'customer_id' => isset($c['customer']['id']) ? (int)$c['customer']['id'] : null,
                'run_id' => (int)$run['id'], 'source' => 'automation', 'sent_by' => null];
        switch ($step['action']) {
            case 'send_contact':
                if ($c['wa_id'] === '') {
                    return ['ok' => false, 'error' => 'No mobile number on the record'];
                }
                if (!$tpl || $tpl['status'] !== 'APPROVED') {
                    return ['ok' => false, 'error' => 'Template ' . ($tpl['name'] ?? '(none)') . ' is not approved by Meta'];
                }
                if (WhatsApp::optedOut($c['wa_id'])) {
                    return ['ok' => false, 'stop' => 'Contact opted out (replied STOP)'];
                }
                // A new lead gets one welcome, even when several new-lead automations are switched on.
                if ($a['trigger_event'] === 'lead_created' && (int)$step['delay_value'] === 0
                    && DB::val("SELECT 1 FROM whatsapp_messages WHERE wa_id = ? AND direction = 'out' AND source = 'automation' AND created_at > DATE_SUB(NOW(), INTERVAL 10 MINUTE) LIMIT 1", [$c['wa_id']])) {
                    return ['ok' => true, 'sent' => 0];
                }
                $res = WhatsApp::sendTemplate($c['mobile'], $tpl, self::params($tpl, $keys, self::variables($c)), $log);
                log_activity($log['lead_id'], $log['customer_id'], 'whatsapp', 'WhatsApp automation "' . $a['name'] . '": ' . ($res['ok'] ? 'sent ' : 'FAILED (' . $res['error'] . ') ') . $tpl['name'] . '.', ['automatic' => true], null, null, null);
                return $res['ok'] ? ['ok' => true, 'sent' => 1] : ['ok' => false, 'error' => 'WhatsApp did not accept the message: ' . $res['error']];
            case 'send_team':
                if (!$tpl || $tpl['status'] !== 'APPROVED') {
                    return ['ok' => false, 'error' => 'Template ' . ($tpl['name'] ?? '(none)') . ' is not approved by Meta'];
                }
                $sent = 0;
                foreach (self::recipients((string)$step['recipient'], $c) as $u) {
                    if (!(int)$u['wa_alerts'] || trim((string)$u['phone']) === '') {
                        continue;
                    }
                    $r = WhatsApp::sendTemplate((string)$u['phone'], $tpl, self::params($tpl, $keys, self::variables($c, $u)), ['user_id' => (int)$u['id']] + $log);
                    $sent += $r['ok'] ? 1 : 0;
                    if (!$r['ok']) {
                        self::alertFailure($a, 'Team alert to ' . $u['name'] . ': ' . $r['error']);
                    }
                }
                return ['ok' => true, 'sent' => $sent];
            case 'notify_team':
                $ids = array_map(fn($u) => (int)$u['id'], self::recipients((string)$step['recipient'], $c));
                $vars = self::variables($c);
                $text = trim((string)$step['message']) !== '' ? strtr((string)$step['message'], self::braces($vars)) : $a['name'];
                Notifier::send($ids, 'whatsapp_automation', mb_substr($text, 0, 150), $vars['contact_name'] . ' · ' . $vars['contact_mobile'], self::crmPath($c));
                return ['ok' => true, 'sent' => 0];
        }
        return ['ok' => false, 'error' => 'Unknown action'];
    }

    private static function braces(array $vars): array
    {
        $out = [];
        foreach ($vars as $k => $v) {
            $out['{' . $k . '}'] = (string)$v;
        }
        return $out;
    }

    /** Values for {{1}}, {{2}}… in template order. */
    public static function params(array $tpl, array $keys, array $vars): array
    {
        $defaults = json_decode((string)($tpl['default_params'] ?? ''), true) ?: [];
        $out = [];
        for ($i = 0; $i < (int)$tpl['param_count']; $i++) {
            $key = $keys[$i] ?? $defaults[$i] ?? '';
            $out[] = $vars[$key] ?? '-';
        }
        return $out;
    }

    private static function recipients(string $recipient, array $c): array
    {
        $ids = [];
        if ($recipient === 'owner' && $c['owner_id']) {
            $ids = [(int)$c['owner_id']];
        } elseif ($recipient === 'manager' && $c['owner_id']) {
            $ids = array_filter([(int)DB::val('SELECT reports_to FROM users WHERE id = ?', [$c['owner_id']])]);
        } elseif ($recipient === 'admins') {
            $ids = Notifier::usersWith('whatsapp.manage');
        }
        if (!$ids) {
            return [];
        }
        $p = [];
        return DB::all('SELECT id, name, phone, wa_alerts FROM users WHERE is_active = 1 AND id IN (' . DB::in(array_values($ids), $p) . ')', $p);
    }

    /** [route, query] of the CRM page for the record. */
    private static function crmRoute(array $c): array
    {
        if ($c['lead']) {
            return ['leads/view', ['id' => (int)$c['lead']['id']]];
        }
        return $c['customer'] ? ['customers/view', ['id' => (int)$c['customer']['id']]] : ['whatsapp', []];
    }

    private static function crmPath(array $c): string
    {
        return Notifier::link(...self::crmRoute($c));
    }

    /** All template variables for a context; $user = team member receiving an alert. */
    public static function variables(array $c, ?array $user = null): array
    {
        $l = $c['lead'];
        $cu = $c['customer'];
        $owner = $c['owner_id'] ? DB::row('SELECT name, phone FROM users WHERE id = ?', [$c['owner_id']]) : null;
        $name = trim((string)$c['name']);
        $company = (string)setting('company_name', '');
        $v = [
            'contact_name' => $name,
            'contact_first_name' => (string)(strtok($name, ' ') ?: $name),
            'contact_mobile' => $c['mobile'] !== '' ? '+' . wa_number($c['mobile']) : '',
            'company' => $company,
            'agent_name' => $owner['name'] ?? 'our sales team',
            'agent_phone' => !empty($owner['phone']) ? '+' . wa_number($owner['phone']) : ((string)setting('company_phone', '') ?: (string)(WhatsApp::config()['display_phone'] ?? '')),
            'city' => (string)($l['city'] ?? $cu['city'] ?? ''),
            'requirement' => str_limit((string)($l['requirement'] ?? ''), 120),
            'source' => $l && $l['source_id'] ? (string)DB::val('SELECT name FROM lead_sources WHERE id = ?', [$l['source_id']]) : '',
            'lead_code' => (string)($l['lead_code'] ?? ''),
            'crm_link' => absolute_url(...self::crmRoute($c)),
            'recipient_name' => (string)(strtok((string)($user['name'] ?? ''), ' ') ?: ''),
            'request_label' => '',
        ];
        if ($f = $c['followup']) {
            $v['followup_type'] = strtolower(lists('followup_type')[$f['followup_type']] ?? $f['followup_type']);
            $v['followup_time'] = date('D d M, h:i A', strtotime($f['scheduled_at']));
            $v['followup_purpose'] = (string)$f['purpose'];
        }
        if ($q = $c['quotation']) {
            if (!$q['share_token']) {
                $q['share_token'] = bin2hex(random_bytes(20));
                DB::update('quotations', ['share_token' => $q['share_token']], 'id = ?', [$q['id']]);
            }
            $v += ['quote_no' => $q['quote_number'], 'quote_amount' => inr($q['grand_total']), 'quote_link' => absolute_url('share/quote', ['t' => $q['share_token']]), 'quote_valid_until' => fdate($q['valid_until'])];
        }
        if ($o = $c['order']) {
            $v += ['order_no' => $o['order_number'], 'order_status' => lists('order_status')[$o['status']] ?? $o['status'], 'order_amount' => inr((float)$o['balance_due'] > 0 ? $o['balance_due'] : $o['grand_total'])];
        }
        if ($inv = $c['invoice']) {
            $v += ['invoice_no' => $inv['invoice_number'], 'invoice_balance' => inr($inv['balance_due']), 'invoice_due_date' => fdate($inv['due_date'])];
        }
        return $v;
    }

    // ----------------------------------------------------------- other hooks
    /** Stops "stop when the contact replies" runs as soon as a reply arrives. */
    public static function onReply(?int $leadId, ?int $customerId): void
    {
        if (!self::ready() || (!$leadId && !$customerId)) {
            return;
        }
        DB::run("UPDATE wa_runs r JOIN wa_automations a ON a.id = r.automation_id SET r.status = 'stopped', r.next_run_at = NULL, r.stop_reason = 'Contact replied on WhatsApp'
                 WHERE r.status = 'active' AND a.stop_on_reply = 1 AND (r.lead_id = ? OR r.customer_id = ?)", [$leadId ?: 0, $customerId ?: 0]);
    }

    /** Bell notification for WhatsApp managers (once per reason per day), so a failing setup is noticed. */
    private static function alertFailure(array $a, string $reason): void
    {
        Notifier::send(Notifier::usersWith('whatsapp.manage'), 'whatsapp_failed', 'WhatsApp automation could not send', mb_substr($a['name'] . ': ' . $reason, 0, 500),
            Notifier::link('whatsapp/automations'), 'wa-fail:' . substr(md5($a['id'] . $reason), 0, 16) . ':' . date('Ymd'));
    }

    /**
     * What could stop WhatsApp automations right now, for the health check on the Automations page.
     * @return list<array{0:string,1:string,2:string}> [level ok|warn|bad, title, detail]
     */
    public static function health(): array
    {
        $out = [];
        $cfg = WhatsApp::config();
        $out[] = $cfg['enabled'] ? ['ok', 'WhatsApp connected', (string)($cfg['display_phone'] ?? '')] : ['bad', 'WhatsApp is not connected', 'Open Setup and connect your number.'];
        $approved = (int)DB::val("SELECT COUNT(*) FROM wa_templates WHERE status = 'APPROVED'");
        $pending = (int)DB::val("SELECT COUNT(*) FROM wa_templates WHERE status IN ('PENDING','IN_APPEAL','DRAFT')");
        $rejected = (int)DB::val("SELECT COUNT(*) FROM wa_templates WHERE status IN ('REJECTED','PAUSED','DISABLED')");
        $out[] = $approved ? ['ok', $approved . ' templates approved by Meta', $pending ? $pending . ' still waiting: click Sync from Meta on the Templates tab.' : ''] :
            ['bad', 'No approved templates', $pending ? $pending . ' templates are waiting for Meta. Templates tab → Sync from Meta.' : 'Templates tab → Submit ready-made templates.'];
        if ($rejected) {
            $out[] = ['warn', $rejected . ' templates rejected or paused by Meta', 'Steps using them cannot send. See the Templates tab for the reason.'];
        }
        $leadOn = (int)DB::val("SELECT COUNT(*) FROM wa_automations WHERE is_active = 1 AND trigger_event = 'lead_created'");
        $allOn = (int)DB::val('SELECT COUNT(*) FROM wa_automations WHERE is_active = 1');
        $out[] = $leadOn ? ['ok', 'New-lead automation is on', $allOn . ' automations on in total.'] :
            (setting('wa_autoenable', '') !== '' ? ['warn', 'Welcome for new leads is waiting for Meta', 'It switches on by itself once Meta approves the template (checked every 30 minutes).']
            : ['bad', 'New leads get no WhatsApp message', 'Click “Welcome every new lead” above' . ($allOn ? '' : ' (no automation is on at all)') . '.']);
        $last = (string)setting('cron_last_run', '');
        $age = $last !== '' ? time() - (int)strtotime($last) : null;
        $out[] = $age === null ? ['bad', 'Cron job has never run', 'Day 1/3/7 follow-ups, reminders and the morning summary need the cron job every 5 minutes (hPanel → Advanced → Cron Jobs).'] :
            ($age > 1200 ? ['warn', 'Cron job last ran ' . fdatetime($last), 'It should run every 5 minutes, otherwise later steps and reminders are late.'] : ['ok', 'Cron job running', 'Last run ' . fdatetime($last) . '.']);
        $qs = (string)setting('wa_quiet_start', '21:00');
        if ($qs !== '' && self::outsideQuietHours(time()) > time()) {
            $out[] = ['warn', 'Quiet hours now', 'Messages to customers are held until ' . date('h:i A', self::outsideQuietHours(time())) . '. Team alerts still go out.'];
        }
        $fail = DB::row("SELECT error_message, created_at FROM whatsapp_messages WHERE direction = 'out' AND status = 'failed' AND source IN ('automation','alert','digest') AND created_at > DATE_SUB(NOW(), INTERVAL 1 DAY) ORDER BY id DESC LIMIT 1");
        if ($fail) {
            $n = (int)DB::val("SELECT COUNT(*) FROM whatsapp_messages WHERE direction = 'out' AND status = 'failed' AND source IN ('automation','alert','digest') AND created_at > DATE_SUB(NOW(), INTERVAL 1 DAY)");
            $out[] = ['bad', $n . ' automatic messages failed in the last 24 hours', 'Latest (' . fdatetime($fail['created_at']) . '): ' . $fail['error_message']];
        }
        $noPhone = (int)DB::val("SELECT COUNT(*) FROM users WHERE is_active = 1 AND wa_alerts = 1 AND (phone IS NULL OR phone = '')");
        if ($noPhone) {
            $out[] = ['warn', $noPhone . ' team members have no mobile number', 'They get no WhatsApp alerts. Setup → Team WhatsApp alerts.'];
        }
        return $out;
    }

    public static function stopRun(int $runId, string $reason): void
    {
        self::finish($runId, 'stopped', $reason);
    }

    /** Sends an approved team template (by name) to users, e.g. when a customer asks the bot for a call. */
    public static function alertTeam(array $userIds, string $templateName, array $vars): int
    {
        $tpl = DB::row("SELECT * FROM wa_templates WHERE name = ? AND status = 'APPROVED' ORDER BY id LIMIT 1", [$templateName]);
        if (!$tpl || !$userIds || !WhatsApp::cloudReady()) {
            return 0;
        }
        $p = [];
        $sent = 0;
        foreach (DB::all('SELECT id, name, phone, wa_alerts FROM users WHERE is_active = 1 AND wa_alerts = 1 AND id IN (' . DB::in(array_values(array_unique($userIds)), $p) . ')', $p) as $u) {
            if (trim((string)$u['phone']) === '') {
                continue;
            }
            $vars['recipient_name'] = (string)(strtok((string)$u['name'], ' ') ?: $u['name']);
            $r = WhatsApp::sendTemplate((string)$u['phone'], $tpl, self::params($tpl, [], $vars), ['user_id' => (int)$u['id'], 'source' => 'alert', 'sent_by' => null]);
            $sent += $r['ok'] ? 1 : 0;
        }
        return $sent;
    }

    /** Cron: while templates wait for Meta, check their status every 30 minutes (switches on waiting automations). */
    public static function templateCheck(): int
    {
        if (!self::ready() || !WhatsApp::cloudReady() || !DB::val("SELECT 1 FROM wa_templates WHERE status IN ('PENDING','IN_APPEAL') LIMIT 1")) {
            return 0;
        }
        $last = (string)setting('wa_last_tpl_sync', '');
        if ($last !== '' && time() - (int)strtotime($last) < 1800) {
            return 0;
        }
        $cfg = WhatsApp::config();
        return empty($cfg['waba_id']) ? 0 : (int)WaPresets::sync($cfg);
    }

    /** Morning WhatsApp summary for every salesperson with follow-ups (once a day, at the set time). */
    public static function dailyDigest(): int
    {
        if (!self::ready() || setting('wa_digest_enabled', '0') !== '1' || !WhatsApp::cloudReady()) {
            return 0;
        }
        $time = (string)setting('wa_digest_time', '09:00');
        if (!preg_match('/^\d{2}:\d{2}$/', $time) || date('H:i') < $time || setting('wa_digest_last', '') === date('Y-m-d')) {
            return 0;
        }
        setting_set('wa_digest_last', date('Y-m-d'));
        $tpl = DB::row("SELECT * FROM wa_templates WHERE name = ? AND status = 'APPROVED' ORDER BY id LIMIT 1", [(string)setting('wa_digest_template', 'team_daily_digest')]);
        if (!$tpl) {
            return 0;
        }
        $sent = 0;
        $users = DB::all("SELECT u.id, u.name, u.phone,
                SUM(f.scheduled_at >= CURDATE() AND f.scheduled_at < CURDATE() + INTERVAL 1 DAY) today_n, SUM(f.scheduled_at < NOW()) overdue_n
            FROM users u JOIN followups f ON f.assigned_to = u.id AND f.status = 'pending' AND f.scheduled_at < CURDATE() + INTERVAL 1 DAY
            WHERE u.is_active = 1 AND u.wa_alerts = 1 AND u.phone IS NOT NULL AND u.phone <> '' GROUP BY u.id, u.name, u.phone");
        foreach ($users as $u) {
            $first = DB::row("SELECT f.scheduled_at, f.followup_type, COALESCE(l.full_name, c.name) who FROM followups f LEFT JOIN leads l ON l.id = f.lead_id LEFT JOIN customers c ON c.id = f.customer_id
                WHERE f.assigned_to = ? AND f.status = 'pending' AND f.scheduled_at >= CURDATE() AND f.scheduled_at < CURDATE() + INTERVAL 1 DAY ORDER BY f.scheduled_at LIMIT 1", [$u['id']]);
            $vars = ['recipient_name' => (string)(strtok((string)$u['name'], ' ') ?: $u['name']), 'today_count' => (string)(int)$u['today_n'], 'overdue_count' => (string)(int)$u['overdue_n'],
                'first_item' => $first ? date('h:i A', strtotime($first['scheduled_at'])) . ' ' . strtolower(lists('followup_type')[$first['followup_type']] ?? '') . ' with ' . $first['who'] : 'no follow-ups booked for today',
                'followups_link' => absolute_url('followups', ['tab' => 'today'])];
            $r = WhatsApp::sendTemplate((string)$u['phone'], $tpl, self::params($tpl, [], $vars), ['user_id' => (int)$u['id'], 'source' => 'digest', 'sent_by' => null]);
            $sent += $r['ok'] ? 1 : 0;
        }
        return $sent;
    }
}
