<?php
declare(strict_types=1);

/**
 * Meta Lead Ads (Facebook and Instagram): dashboard of imported / waiting / failed leads, and the
 * connection settings with the Meta actions (test, fetch pages, sync forms, subscribe, test lead,
 * disconnect) and per-form field mapping. Secrets are stored encrypted and never sent back to the
 * browser in full.
 */
final class MetaController extends Controller
{
    protected array $perm = ['integrations.manage', 'leads.view_all'];
    protected array $postOnly = ['save', 'test', 'pages', 'forms', 'subscribe', 'test_lead', 'disconnect', 'retry', 'mapping_save'];

    private function manage(): void
    {
        Auth::require('integrations.manage');
    }

    // --------------------------------------------------------------- dashboard
    public function index(): void
    {
        $w = ['1=1'];
        $p = [];
        $status = input_in('status', ['pending', 'processing', 'imported', 'duplicate', 'failed']);
        if ($status) {
            $w[] = 'e.status = ?';
            $p[] = $status;
        }
        if ($via = input_in('via', ['webhook', 'reconcile', 'manual', 'test'])) {
            $w[] = 'e.via = ?';
            $p[] = $via;
        }
        if ($pl = input_in('platform', ['facebook', 'instagram'])) {
            $w[] = 'i.platform = ?';
            $p[] = $pl;
        }
        if ($f = input_str('form_id', 40)) {
            $w[] = 'e.form_id = ?';
            $p[] = $f;
        }
        if ($d = input_date('from')) {
            $w[] = 'e.received_at >= ?';
            $p[] = $d . ' 00:00:00';
        }
        if ($d = input_date('to')) {
            $w[] = 'e.received_at <= ?';
            $p[] = $d . ' 23:59:59';
        }
        $where = implode(' AND ', $w);
        $from = 'FROM meta_webhook_events e LEFT JOIN meta_lead_imports i ON i.leadgen_id = e.leadgen_id LEFT JOIN leads l ON l.id = e.lead_id
                 LEFT JOIN users u ON u.id = l.assigned_to LEFT JOIN meta_lead_forms f ON f.form_id = e.form_id';
        $page = paginate("SELECT COUNT(*) $from WHERE $where",
            "SELECT e.*, i.platform, i.campaign_name, l.lead_code, l.full_name, u.name owner, f.name form_name $from WHERE $where ORDER BY e.id DESC", $p, 50);
        $this->render('meta/index', [
            'page' => $page, 'stats' => MetaLeads::stats(), 'cfg' => MetaLeads::config(), 'status' => $status,
            'forms' => DB::pairs('SELECT form_id, name FROM meta_lead_forms ORDER BY name'),
            'logs' => DB::all("SELECT * FROM integration_logs WHERE provider = 'meta_lead_ads' ORDER BY id DESC LIMIT 25"),
        ], ['title' => 'Meta Lead Ads', 'active' => 'meta']);
    }

    /** Raw details of one event (error, Meta ids, payload) for troubleshooting. */
    public function event(): void
    {
        $ev = DB::row('SELECT * FROM meta_webhook_events WHERE id = ?', [$this->id()]) ?? abort(404);
        $imp = DB::row('SELECT * FROM meta_lead_imports WHERE leadgen_id = ?', [$ev['leadgen_id']]);
        $this->modal('meta/_event', ['ev' => $ev, 'imp' => $imp]);
    }

    public function retry(): void
    {
        $this->manage();
        $id = input_int('id');
        $n = MetaLeads::retryFailed($id ?: null, true);
        audit('meta_retry', 'meta_webhook_events', $id ?: null, null, ['requeued' => $n]);
        if ($n) {
            Auth::actAsSystem();
            $r = MetaLeads::processQueue(50);
            json_ok("Tried again: {$r['imported']} imported, {$r['duplicate']} already in the CRM, {$r['retry']} still waiting for Meta, {$r['failed']} failed.", ['reload' => true]);
        }
        json_ok('Nothing to retry.', ['reload' => true]);
    }

    // ------------------------------------------------------------------ setup
    public function setup(): void
    {
        $this->manage();
        $cfg = MetaLeads::config();
        $mask = fn(?string $v) => $v ? (strlen($v) > 10 ? substr($v, 0, 4) . '••••••••' . substr($v, -4) : '••••••••') : '';
        $this->render('meta/setup', [
            'cfg' => $cfg,
            'masked' => ['app_secret' => $mask($cfg['app_secret'] ?? null), 'page_access_token' => $mask($cfg['page_access_token'] ?? null), 'verify_token' => $mask($cfg['verify_token'] ?? null)],
            'callback' => absolute_url('hooks/meta'),
            'pages' => DB::all('SELECT page_id, name, subscribed, synced_at, access_token IS NOT NULL has_token FROM meta_pages ORDER BY name'),
            'forms' => DB::all('SELECT f.*, p.name page_name, (SELECT COUNT(*) FROM meta_field_mappings m WHERE m.form_id = f.form_id) mapped,
                (SELECT COUNT(*) FROM meta_lead_imports i WHERE i.form_id = f.form_id) imported FROM meta_lead_forms f LEFT JOIN meta_pages p ON p.page_id = f.page_id ORDER BY f.status = "ACTIVE" DESC, f.name'),
            'sources' => DB::pairs('SELECT name, name FROM lead_sources WHERE is_active = 1 ORDER BY sort_order, name'),
            'defaults' => DB::pairs("SELECT meta_field, crm_field FROM meta_field_mappings WHERE form_id = '' ORDER BY id"),
        ], ['title' => 'Meta Lead Ads setup', 'active' => 'meta']);
    }

    public function save(): void
    {
        $this->manage();
        $cfg = MetaLeads::config();
        $errors = [];
        foreach (['app_id' => 40, 'page_id' => 40, 'app_secret' => 200, 'page_access_token' => 1000, 'verify_token' => 200] as $k => $max) {
            $v = trim((string)($_POST[$k] ?? ''));
            if ($v === '') {
                continue;   // empty = keep the saved value (secrets are never sent back to the browser)
            }
            if (in_array($k, ['app_id', 'page_id'], true) && !ctype_digit($v)) {
                $errors[$k] = 'Numbers only.';
                continue;
            }
            $cfg[$k] = mb_substr($v, 0, $max);
        }
        $ver = trim((string)input('graph_version', ''));
        if ($ver !== '' && !preg_match('/^v\d{1,2}\.\d$/', $ver)) {
            $errors['graph_version'] = 'Use the form v23.0.';
        }
        if ($errors) {
            json_fail('Please correct the highlighted fields.', $errors);
        }
        $cfg['graph_version'] = $ver ?: MetaLeads::DEFAULT_VERSION;
        $cfg['default_source'] = input_str('default_source', 80) ?: 'Facebook Ads';
        $cfg['instagram_source'] = input_str('instagram_source', 80) ?: 'Instagram Ads';
        $cfg['reconcile'] = input('reconcile') ? '1' : '0';
        $credsChanged = trim((string)($_POST['app_secret'] ?? '')) !== '' || trim((string)($_POST['page_access_token'] ?? '')) !== '';
        $status = $credsChanged ? null : ($cfg['status'] ?? null);
        MetaLeads::saveConfig($cfg, (bool)input('is_enabled'), in_array($status, ['connected', 'error', 'credentials_saved'], true) ? $status : null);
        audit('integration', 'integration', null, null, ['provider' => 'meta_lead_ads', 'enabled' => (bool)input('is_enabled'), 'fields' => array_keys(array_filter($_POST, fn($v) => is_string($v) && trim($v) !== ''))]);
        json_ok('Saved.' . ($credsChanged ? ' Now click “Test connection”.' : ''), ['reload' => true]);
    }

    public function test(): void
    {
        $this->manage();
        [$ok, $checks] = MetaLeads::testConnection();
        audit('meta_test', 'integration', null, null, ['ok' => $ok]);
        json_response(['ok' => $ok, 'message' => ($ok ? 'Connected to Meta. ' : 'Not connected. ') . implode(' · ', array_map(fn($c) => $c[1], $checks)), 'reload' => true], $ok ? 200 : 422);
    }

    public function pages(): void
    {
        $this->manage();
        $pages = $this->attempt(fn() => MetaLeads::fetchPages());
        json_ok(count($pages) . ' Page(s) found: ' . implode(', ', $pages) . '.', ['reload' => true]);
    }

    public function forms(): void
    {
        $this->manage();
        $n = $this->attempt(fn() => MetaLeads::syncForms());
        json_ok($n . ' lead form(s) synced.', ['reload' => true]);
    }

    public function subscribe(): void
    {
        $this->manage();
        $res = MetaLeads::subscribe();
        if (!$res) {
            json_fail('Fetch your Pages first.');
        }
        $ok = !array_filter($res, fn($r) => $r[0] !== 'ok');
        json_response(['ok' => $ok, 'message' => implode(' · ', array_column($res, 1)), 'reload' => true], $ok ? 200 : 422);
    }

    public function test_lead(): void
    {
        $this->manage();
        Auth::actAsSystem();
        $r = $this->attempt(fn() => MetaLeads::testRetrieval((string)input('form_id', '')));
        $ev = $r['event'];
        $imp = $r['import'];
        if ($imp && $imp['lead_id']) {
            json_ok('Test lead ' . $r['leadgen_id'] . ' is in the CRM as ' . $imp['lead_code'] . ' (' . $imp['full_name'] . ').', ['redirect' => url('leads/view', ['id' => $imp['lead_id']])]);
        }
        json_fail('Lead ' . $r['leadgen_id'] . ' was fetched but not imported' . ($ev && $ev['last_error'] ? ': ' . $ev['last_error'] : '.'));
    }

    public function disconnect(): void
    {
        $this->manage();
        MetaLeads::disconnect();
        audit('meta_disconnect', 'integration');
        json_ok('Meta disconnected: tokens removed, new leads are no longer accepted. Imported leads, history and field mappings are kept.', ['reload' => true]);
    }

    // ---------------------------------------------------------------- mapping
    public function mapping(): void
    {
        $this->manage();
        $formId = (string)input('form_id', '');
        $form = $formId !== '' ? DB::row('SELECT * FROM meta_lead_forms WHERE form_id = ?', [$formId]) : null;
        $questions = $form ? (json_decode((string)$form['questions'], true) ?: []) : [];
        $rows = DB::pairs('SELECT meta_field, crm_field FROM meta_field_mappings WHERE form_id = ?', [$formId]);
        foreach ($questions as $q) {
            $rows[strtolower((string)$q['key'])] ??= '';
        }
        $this->modal('meta/_mapping', ['form' => $form, 'formId' => $formId, 'rows' => $rows, 'questions' => array_column($questions, 'label', 'key'),
            'defaults' => DB::pairs("SELECT meta_field, crm_field FROM meta_field_mappings WHERE form_id = ''")]);
    }

    public function mapping_save(): void
    {
        $this->manage();
        $formId = (string)input('form_id', '');
        if ($formId !== '' && !ctype_digit($formId)) {
            json_fail('Unknown form.');
        }
        $fields = is_array($_POST['meta_field'] ?? null) ? $_POST['meta_field'] : [];
        $targets = is_array($_POST['crm_field'] ?? null) ? $_POST['crm_field'] : [];
        DB::tx(function () use ($formId, $fields, $targets) {
            DB::run('DELETE FROM meta_field_mappings WHERE form_id = ?', [$formId]);
            foreach ($fields as $i => $f) {
                $f = strtolower(trim((string)$f));
                $t = (string)($targets[$i] ?? '');
                if ($f === '' || $t === '' || !isset(MetaLeads::CRM_FIELDS[$t])) {
                    continue;
                }
                DB::run('INSERT IGNORE INTO meta_field_mappings (form_id, meta_field, crm_field) VALUES (?, ?, ?)', [$formId, mb_substr($f, 0, 150), $t]);
            }
        });
        audit('meta_mapping', 'meta_field_mappings', null, null, ['form_id' => $formId]);
        json_ok('Field mapping saved. It applies to leads imported from now on.', ['reload' => true]);
    }
}
