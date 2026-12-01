<?php
declare(strict_types=1);

final class SettingsController extends Controller
{
    protected array $perm = ['settings.manage', 'roles.manage', 'audit.view', 'backup.manage', 'integrations.manage', 'whatsapp.templates'];
    protected array $postOnly = ['save', 'logo', 'role_save', 'role_create', 'source_save', 'reason_save', 'status_save', 'template_save', 'template_delete', 'integration_save', 'test_mail', 'backup_create', 'pool_save', 'unlock'];

    /** Section => [label, icon, permission] */
    public const SECTIONS = [
        'company' => ['Company profile', 'fa-solid fa-building', 'settings.manage'],
        'sales' => ['Quotations, GST & numbering', 'fa-solid fa-file-invoice', 'settings.manage'],
        'leads' => ['Leads & assignment', 'fa-solid fa-user-plus', 'settings.manage'],
        'inventory' => ['Inventory policy', 'fa-solid fa-warehouse', 'settings.manage'],
        'email' => ['E-mail delivery', 'fa-regular fa-envelope', 'settings.manage'],
        'roles' => ['Roles & permissions', 'fa-solid fa-user-shield', 'roles.manage'],
        'templates' => ['WhatsApp templates', 'fa-brands fa-whatsapp', 'whatsapp.templates'],
        'integrations' => ['Integrations & API', 'fa-solid fa-plug', 'integrations.manage'],
        'audit' => ['Audit log', 'fa-solid fa-clipboard-list', 'audit.view'],
        'logins' => ['Login history', 'fa-solid fa-right-to-bracket', 'audit.view'],
        'backup' => ['Backup & restore', 'fa-solid fa-database', 'backup.manage'],
        'system' => ['System status', 'fa-solid fa-server', 'settings.manage'],
    ];

    /** Editable keys per section with a type for validation. */
    private const KEYS = [
        'company' => ['company_name' => 'str', 'company_tagline' => 'str', 'company_address' => 'text', 'company_city' => 'str', 'company_state_code' => 'state', 'company_pincode' => 'str',
            'company_phone' => 'str', 'company_email' => 'email', 'company_website' => 'str', 'company_gstin' => 'gstin', 'company_pan' => 'pan', 'bank_details' => 'text', 'authorised_signatory' => 'str'],
        'sales' => ['quote_prefix' => 'prefix', 'order_prefix' => 'prefix', 'invoice_prefix' => 'prefix', 'receipt_prefix' => 'prefix', 'lead_prefix' => 'prefix', 'customer_prefix' => 'prefix',
            'service_prefix' => 'prefix', 'quote_validity_days' => 'int', 'invoice_due_days' => 'int', 'charges_gst_rate' => 'gst', 'round_off_totals' => 'bool',
            'quote_terms' => 'text', 'quote_payment_terms' => 'text', 'quote_delivery_terms' => 'text', 'invoice_terms' => 'text'],
        'leads' => ['duplicate_mode' => 'dup', 'assignment_mode' => 'assign', 'session_timeout_min' => 'int',
            'first_call_sla_hours' => 'int', 'sla_on_reassign' => 'slapolicy', 'sla_alert_admins' => 'bool'],
        'inventory' => ['reserve_on_order' => 'bool', 'default_warehouse_id' => 'int'],
        'email' => ['mail_driver' => 'driver', 'mail_from_email' => 'email', 'mail_from_name' => 'str', 'smtp_host' => 'str', 'smtp_port' => 'int', 'smtp_secure' => 'secure', 'smtp_user' => 'str', 'smtp_pass' => 'secret'],
    ];

    public function index(): void
    {
        foreach (self::SECTIONS as $key => [$l, $i, $perm]) {
            if (Auth::can($perm)) {
                redirect(url('settings/' . $key));
            }
        }
        abort(403);
    }

    private function show(string $section, array $data = []): void
    {
        Auth::require(self::SECTIONS[$section][2]);
        $this->render('settings/' . $section, $data + ['section' => $section], ['title' => self::SECTIONS[$section][0], 'active' => 'settings']);
    }

    public function company(): void { $this->show('company'); }
    public function sales(): void { $this->show('sales'); }
    public function email(): void { $this->show('email'); }
    public function system(): void
    {
        $this->show('system', [
            'cronLast' => setting('cron_last_run', ''),
            'checks' => [
                'PHP version' => PHP_VERSION, 'MySQL / MariaDB' => (string)DB::val('SELECT VERSION()'), 'Upload limit (php.ini)' => ini_get('upload_max_filesize'),
                'Post limit (php.ini)' => ini_get('post_max_size'), 'Memory limit' => ini_get('memory_limit'), 'GD (images)' => extension_loaded('gd') ? 'Enabled' : 'Missing',
                'Zip (Excel)' => class_exists('ZipArchive') ? 'Enabled' : 'Missing', 'cURL (APIs)' => extension_loaded('curl') ? 'Enabled' : 'Missing',
                'HTTPS' => is_https() ? 'Yes' : 'No – enable SSL in hPanel', 'Debug mode' => config('debug') ? 'ON – turn off in config.php' : 'Off',
                'Storage writable' => is_writable(STORAGE_PATH . '/logs') ? 'Yes' : 'No', 'install.php present' => is_file((PUBLIC_ROOT ?: (string)config('public_path')) . '/install.php') ? 'YES – delete it now' : 'No',
                'PDO MySQL' => extension_loaded('pdo_mysql') ? 'Enabled' : 'Missing', 'OpenSSL (encrypted secrets)' => extension_loaded('openssl') ? 'Enabled' : 'Missing',
                'JSON' => extension_loaded('json') ? 'Enabled' : 'Missing', 'mbstring' => extension_loaded('mbstring') ? 'Enabled' : 'Missing',
                'Max execution time' => ini_get('max_execution_time') . ' s', 'PHP handler' => PHP_SAPI,
                'Instant Meta import after webhook' => function_exists('fastcgi_finish_request') || function_exists('litespeed_finish_request') ? 'Available' : 'Not available – the every-minute cron imports instead',
            ],
            'jobs' => Jobs::status(),
            'cronCommand' => '/usr/bin/php ' . APP_ROOT . '/cron/run-job.php due',
            'counts' => DB::row('SELECT (SELECT COUNT(*) FROM leads) leads, (SELECT COUNT(*) FROM customers) customers, (SELECT COUNT(*) FROM orders) orders, (SELECT COUNT(*) FROM users) users, (SELECT COUNT(*) FROM audit_logs) audits'),
        ]);
    }

    public function inventory(): void
    {
        $this->show('inventory', ['warehouses' => DB::pairs('SELECT id, name FROM warehouses WHERE is_active = 1 ORDER BY name')]);
    }

    public function leads(): void
    {
        $this->show('leads', [
            'sources' => DB::all('SELECT s.*, (SELECT COUNT(*) FROM leads l WHERE l.source_id = s.id) used FROM lead_sources s ORDER BY s.sort_order, s.name'),
            'reasons' => DB::all('SELECT r.*, (SELECT COUNT(*) FROM leads l WHERE l.lost_reason_id = r.id) used FROM lost_reasons r ORDER BY r.sort_order, r.name'),
            'statuses' => DB::all('SELECT s.*, (SELECT COUNT(*) FROM leads l WHERE l.status_id = s.id AND l.deleted_at IS NULL) used FROM lead_statuses s ORDER BY s.sort_order'),
            'pool' => DB::all('SELECT u.id, u.name, u.in_round_robin, u.lead_paused, u.daily_lead_limit, r.name role, m.name manager,
                (SELECT COUNT(*) FROM lead_assignments la WHERE la.to_user_id = u.id AND la.created_at >= CURDATE()) today
                FROM users u JOIN roles r ON r.id = u.role_id LEFT JOIN users m ON m.id = u.reports_to
                WHERE u.is_active = 1 AND r.slug IN ("sales_executive","team_leader","sales_manager","admin","super_admin")
                ORDER BY FIELD(r.slug, "sales_executive", "team_leader", "sales_manager", "admin", "super_admin"), u.name'),
            'heads' => DB::pairs('SELECT u.id, CONCAT(u.name, " (", r.name, ")") FROM users u JOIN roles r ON r.id = u.role_id
                WHERE u.is_active = 1 AND r.slug IN ("team_leader","sales_manager") ORDER BY u.name'),
            'counters' => Distribution::overview(),
        ]);
    }

    public function save(): void
    {
        $section = input_in('section', array_keys(self::KEYS));
        if (!$section) {
            json_fail('Unknown settings section.');
        }
        Auth::require('settings.manage');
        $v = new Validator();
        $values = [];
        foreach (self::KEYS[$section] as $key => $type) {
            $raw = $_POST[$key] ?? null;
            $val = is_string($raw) ? trim($raw) : ($type === 'bool' ? '0' : '');
            switch ($type) {
                case 'email': if ($val !== '' && !filter_var($val, FILTER_VALIDATE_EMAIL)) { $v->add($key, 'Enter a valid e-mail address.'); } break;
                case 'gstin': $val = strtoupper($val); $v->gstin($key, $val); break;
                case 'pan': $val = strtoupper($val); $v->pan($key, $val); break;
                case 'state': if (!isset(indian_states()[$val])) { $v->add($key, 'Choose a state.'); } break;
                case 'int': if ($val !== '' && !ctype_digit($val)) { $v->add($key, 'Enter a whole number.'); } break;
                case 'bool': $val = $raw ? '1' : '0'; break;
                case 'gst': if (!in_array((float)$val, array_map('floatval', Gst::RATES), true)) { $v->add($key, 'Choose a valid GST rate.'); } break;
                case 'prefix': if (!preg_match('#^[A-Za-z0-9/\-_]{1,10}$#', $val)) { $v->add($key, 'Use 1-10 letters, numbers, / - or _.'); } break;
                case 'dup': if (!in_array($val, ['warn', 'block', 'flag'], true)) { $v->add($key, 'Invalid option.'); } break;
                case 'assign': if (!in_array($val, ['manual', 'round_robin'], true)) { $v->add($key, 'Invalid option.'); } break;
                case 'slapolicy': if (!in_array($val, ['restart', 'keep'], true)) { $v->add($key, 'Invalid option.'); } break;
                case 'driver': if (!in_array($val, ['mail', 'smtp'], true)) { $v->add($key, 'Invalid option.'); } break;
                case 'secure': if (!in_array($val, ['ssl', 'tls', 'none'], true)) { $v->add($key, 'Invalid option.'); } break;
                case 'secret':
                    if ($val === '') { continue 2; }
                    $val = encrypt_secret($val);
                    break;
                default: $val = mb_substr($val, 0, $type === 'text' ? 8000 : 255);
            }
            $values[$key] = $val;
        }
        if ($section === 'leads' && isset($values['first_call_sla_hours']) && ((int)$values['first_call_sla_hours'] < 1 || (int)$values['first_call_sla_hours'] > 168)) {
            $v->add('first_call_sla_hours', 'Use 1 to 168 hours.');
        }
        if ($section === 'leads' && isset($values['session_timeout_min']) && ((int)$values['session_timeout_min'] < 10 || (int)$values['session_timeout_min'] > 1440)) {
            $v->add('session_timeout_min', 'Use 10 to 1440 minutes.');
        }
        $v->failIfErrors();
        $old = [];
        foreach ($values as $k => $val) {
            $old[$k] = setting($k, '');
            setting_set($k, $val);
        }
        unset($old['smtp_pass'], $values['smtp_pass']);
        audit('settings', 'settings', null, $old, $values);
        if ($section === 'inventory' && !empty($values['default_warehouse_id'])) {
            DB::run('UPDATE warehouses SET is_default = (id = ?)', [(int)$values['default_warehouse_id']]);
        }
        json_ok('Settings saved.');
    }

    public function logo(): void
    {
        Auth::require('settings.manage');
        try {
            $path = Uploader::image($_FILES['logo'] ?? [], 'uploads/company', 600);
        } catch (DomainException $e) {
            json_fail($e->getMessage(), ['logo' => $e->getMessage()]);
        }
        Uploader::deletePublic((string)setting('company_logo', ''));
        setting_set('company_logo', $path);
        json_ok('Logo updated.', ['reload' => true]);
    }

    public function test_mail(): void
    {
        Auth::require('settings.manage');
        try {
            Mailer::send((string)Auth::user()['email'], 'Test e-mail from your CRM', '<p>E-mail delivery is working. Sent at ' . e(date('d M Y, h:i A')) . '.</p>');
        } catch (Throwable $e) {
            json_fail('Sending failed: ' . $e->getMessage());
        }
        json_ok('Test e-mail sent to ' . Auth::user()['email'] . '. Check the inbox (and spam folder).');
    }

    // -------------------------------------------------------- lead masters
    public function source_save(): void
    {
        Auth::require('settings.manage');
        $name = input_str('name', 60);
        if (!$name) {
            json_fail('Enter a name.');
        }
        $data = ['name' => $name, 'is_active' => input('is_active', '1') ? 1 : 0, 'sort_order' => (int)input_int('sort_order')];
        try {
            ($id = input_int('id')) ? DB::update('lead_sources', $data, 'id = ?', [$id]) : DB::insert('lead_sources', $data);
        } catch (PDOException) {
            json_fail('A source with this name already exists.');
        }
        json_ok('Lead source saved.', ['reload' => true]);
    }

    public function reason_save(): void
    {
        Auth::require('settings.manage');
        $name = input_str('name', 80);
        if (!$name) {
            json_fail('Enter a reason.');
        }
        $data = ['name' => $name, 'is_active' => input('is_active', '1') ? 1 : 0, 'sort_order' => (int)input_int('sort_order')];
        try {
            ($id = input_int('id')) ? DB::update('lost_reasons', $data, 'id = ?', [$id]) : DB::insert('lost_reasons', $data);
        } catch (PDOException) {
            json_fail('This reason already exists.');
        }
        json_ok('Lost reason saved.', ['reload' => true]);
    }

    public function status_save(): void
    {
        Auth::require('settings.manage');
        $id = $this->id();
        $name = input_str('name', 60);
        $color = (string)input('color', '');
        if (!$name || !preg_match('/^#[0-9a-fA-F]{6}$/', $color)) {
            json_fail('Enter a name and a colour like #B99B72.');
        }
        DB::update('lead_statuses', ['name' => $name, 'color' => $color], 'id = ?', [$id]);
        json_ok('Stage updated. Stage rules (lost reason, conversion) are unchanged.', ['reload' => true]);
    }

    /** Lead distribution: who receives leads, pauses, daily limits and which team each source goes to. */
    public function pool_save(): void
    {
        Auth::require('settings.manage');
        $ids = input_ids('pool');
        $paused = input_ids('paused');
        $limits = is_array($_POST['limit'] ?? null) ? $_POST['limit'] : [];
        $routes = is_array($_POST['route'] ?? null) ? $_POST['route'] : [];
        $heads = array_map('intval', DB::col("SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE u.is_active = 1 AND r.slug IN ('team_leader','sales_manager')"));
        $errors = [];
        foreach ($limits as $uid => $lim) {
            $lim = trim((string)$lim);
            if ($lim !== '' && (!ctype_digit($lim) || (int)$lim < 1 || (int)$lim > 1000)) {
                $errors['limit[' . (int)$uid . ']'] = 'Use 1 to 1000, or leave empty for no limit.';
            }
        }
        if ($errors) {
            json_fail('Please correct the daily limits.', $errors);
        }
        DB::tx(function () use ($ids, $paused, $limits, $routes, $heads) {
            DB::run('UPDATE users SET in_round_robin = 0');
            if ($ids) {
                $p = [];
                DB::run('UPDATE users SET in_round_robin = 1 WHERE is_active = 1 AND id IN (' . DB::in($ids, $p) . ')', $p);
            }
            foreach ($limits as $uid => $lim) {
                $lim = trim((string)$lim);
                DB::run('UPDATE users SET daily_lead_limit = ?, lead_paused = ? WHERE id = ?', [$lim === '' ? null : (int)$lim, in_array((int)$uid, $paused, true) ? 1 : 0, (int)$uid]);
            }
            foreach (DB::col('SELECT id FROM lead_sources') as $sid) {
                $head = (int)($routes[$sid] ?? 0);
                $head = in_array($head, $heads, true) ? $head : 0;
                setting_set('dist_pool_' . $sid, (string)$head);
                if ($head) {
                    Distribution::ensurePool('team:' . $head);
                }
            }
            Distribution::ensurePool('all');
        });
        audit('settings', 'lead_distribution', null, null, ['pool' => $ids, 'paused' => $paused, 'routes' => array_filter(array_map('intval', $routes))]);
        json_ok('Lead distribution saved (' . count($ids) . ' in the pool).', ['reload' => true]);
    }

    // --------------------------------------------------------------- roles
    public function roles(): void
    {
        Auth::require('roles.manage');
        $this->show('roles', [
            'roles' => DB::all('SELECT r.*, (SELECT COUNT(*) FROM users u WHERE u.role_id = r.id) users FROM roles r ORDER BY r.id'),
            'perms' => DB::all('SELECT * FROM permissions ORDER BY sort_order, id'),
            'matrix' => array_map(fn($r) => true, array_flip(array_map(fn($r) => $r['role_id'] . ':' . $r['permission_id'], DB::all('SELECT role_id, permission_id FROM role_permissions')))),
        ]);
    }

    public function role_save(): void
    {
        Auth::require('roles.manage');
        $roleId = $this->id('role_id');
        $role = DB::row('SELECT * FROM roles WHERE id = ?', [$roleId]) ?? json_fail('Role not found.');
        if ($role['slug'] === 'super_admin') {
            json_fail('The Super Admin role always has every permission.');
        }
        $ids = input_ids('perms');
        $before = DB::col('SELECT p.slug FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ?', [$roleId]);
        DB::tx(function () use ($roleId, $ids) {
            DB::run('DELETE FROM role_permissions WHERE role_id = ?', [$roleId]);
            foreach ($ids as $pid) {
                DB::run('INSERT IGNORE INTO role_permissions (role_id, permission_id) SELECT ?, id FROM permissions WHERE id = ?', [$roleId, $pid]);
            }
        });
        $after = DB::col('SELECT p.slug FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ?', [$roleId]);
        audit('permissions', 'role', $roleId, ['removed' => array_values(array_diff($before, $after))], ['added' => array_values(array_diff($after, $before))]);
        json_ok('Permissions for ' . $role['name'] . ' saved. They apply on each user’s next page load.');
    }

    public function role_create(): void
    {
        Auth::require('roles.manage');
        $name = input_str('name', 60);
        if (!$name) {
            json_fail('Enter a role name.');
        }
        $slug = slugify($name);
        if (DB::val('SELECT 1 FROM roles WHERE slug = ?', [$slug])) {
            json_fail('A role with this name already exists.');
        }
        $id = DB::insert('roles', ['name' => $name, 'slug' => str_replace('-', '_', $slug), 'description' => input_str('description', 255)]);
        if ($copy = input_int('copy_from')) {
            DB::run('INSERT INTO role_permissions (role_id, permission_id) SELECT ?, permission_id FROM role_permissions WHERE role_id = ?', [$id, $copy]);
        }
        json_ok('Role created.', ['reload' => true]);
    }

    // ---------------------------------------------------------- templates
    public function templates(): void
    {
        $this->show('templates', ['rows' => DB::all('SELECT * FROM whatsapp_templates ORDER BY category, name')]);
    }

    public function template_save(): void
    {
        Auth::require('whatsapp.templates');
        $name = input_str('name', 100);
        $body = trim((string)($_POST['body'] ?? ''));
        if (!$name || $body === '') {
            json_fail('Enter a name and the message text.');
        }
        $data = ['name' => $name, 'category' => input_in('category', array_keys(lists('wa_category')), 'general'), 'body' => mb_substr($body, 0, 4000),
            'provider_template_name' => input_str('provider_template_name', 100), 'language_code' => input_str('language_code', 10) ?? 'en', 'is_active' => input('is_active') ? 1 : 0];
        try {
            ($id = input_int('id')) ? DB::update('whatsapp_templates', $data, 'id = ?', [$id]) : DB::insert('whatsapp_templates', $data);
        } catch (PDOException) {
            json_fail('A template with this name already exists.');
        }
        json_ok('Template saved.', ['reload' => true]);
    }

    public function template_delete(): void
    {
        Auth::require('whatsapp.templates');
        DB::run('DELETE FROM whatsapp_templates WHERE id = ?', [$this->id()]);
        json_ok('Template deleted.', ['reload' => true]);
    }

    // -------------------------------------------------------- integrations
    public function integrations(): void
    {
        $rows = [];
        foreach (DB::all('SELECT * FROM integrations') as $r) {
            $cfg = $r['config'] ? (json_decode(decrypt_secret($r['config']), true) ?: []) : [];
            $r['cfg'] = array_map(fn($v) => is_string($v) && strlen($v) > 8 ? substr($v, 0, 4) . str_repeat('•', 8) . substr($v, -4) : $v, $cfg);
            $r['has'] = array_map(fn($v) => $v !== '' && $v !== null, $cfg);
            $r['api_key'] = $r['provider'] === 'website_form' ? ($cfg['api_key'] ?? '') : '';
            $rows[$r['provider']] = $r;
        }
        $this->show('integrations', ['rows' => $rows, 'logs' => DB::all('SELECT * FROM integration_logs ORDER BY id DESC LIMIT 30')]);
    }

    public function integration_save(): void
    {
        Auth::require('integrations.manage');
        $provider = input_in('provider', ['meta_lead_ads', 'google_ads', 'whatsapp_cloud', 'website_form']);
        if (!$provider) {
            json_fail('Unknown integration.');
        }
        $fields = [
            'meta_lead_ads' => ['verify_token', 'app_secret', 'page_access_token', 'default_source'],
            'google_ads' => ['developer_token', 'customer_id', 'client_id', 'client_secret', 'refresh_token'],
            'whatsapp_cloud' => ['access_token', 'phone_number_id', 'business_account_id', 'verify_token', 'app_secret'],
            'website_form' => ['api_key', 'default_source', 'allowed_origin'],
        ][$provider];
        $row = DB::row('SELECT * FROM integrations WHERE provider = ?', [$provider]);
        $cfg = $row && $row['config'] ? (json_decode(decrypt_secret($row['config']), true) ?: []) : [];
        foreach ($fields as $f) {
            $val = trim((string)($_POST[$f] ?? ''));
            if ($val !== '') {
                $cfg[$f] = mb_substr($val, 0, 1000);
            }
            if (!empty($_POST['clear_' . $f])) {
                unset($cfg[$f]);
            }
        }
        if ($provider === 'website_form' && (input('regenerate') || empty($cfg['api_key']))) {
            $cfg['api_key'] = bin2hex(random_bytes(24));
        }
        $required = ['meta_lead_ads' => ['verify_token', 'page_access_token'], 'google_ads' => ['developer_token', 'customer_id', 'refresh_token'], 'whatsapp_cloud' => ['access_token', 'phone_number_id'], 'website_form' => ['api_key']][$provider];
        $complete = !array_diff($required, array_keys(array_filter($cfg)));
        $enabled = input('is_enabled') && $complete ? 1 : 0;
        $status = !$complete ? 'not_configured' : ($enabled ? ($provider === 'google_ads' ? 'credentials_saved' : 'connected') : 'disabled');
        DB::run('INSERT INTO integrations (provider, is_enabled, config, status) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE is_enabled = VALUES(is_enabled), config = VALUES(config), status = VALUES(status), last_error = NULL',
            [$provider, $enabled, encrypt_secret(json_encode($cfg)), $status]);
        audit('integration', 'integration', null, null, ['provider' => $provider, 'enabled' => $enabled, 'status' => $status]);
        json_ok(!$complete ? 'Saved, but required fields are missing so the integration stays off.' : 'Integration saved.', ['reload' => true]);
    }

    // ------------------------------------------------------------- audits
    public function audit(): void
    {
        Auth::require('audit.view');
        $w = '1=1';
        $p = [];
        if ($e = input_str('entity', 40)) { $w .= ' AND a.entity_type = ?'; $p[] = $e; }
        if ($u = input_int('user_id')) { $w .= ' AND a.user_id = ?'; $p[] = $u; }
        if ($ac = input_str('action_name', 40)) { $w .= ' AND a.action = ?'; $p[] = $ac; }
        if ($d = input_date('from')) { $w .= ' AND a.created_at >= ?'; $p[] = $d . ' 00:00:00'; }
        if ($d = input_date('to')) { $w .= ' AND a.created_at <= ?'; $p[] = $d . ' 23:59:59'; }
        $page = paginate("SELECT COUNT(*) FROM audit_logs a WHERE $w", "SELECT a.*, u.name user_name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id WHERE $w ORDER BY a.id DESC", $p, 50);
        $this->show('audit', ['page' => $page, 'entities' => DB::col('SELECT DISTINCT entity_type FROM audit_logs ORDER BY entity_type'), 'actions' => DB::col('SELECT DISTINCT action FROM audit_logs ORDER BY action'), 'users' => users_list(false)]);
    }

    public function logins(): void
    {
        Auth::require('audit.view');
        $w = '1=1';
        $p = [];
        if (input('result') === 'failed') { $w .= ' AND h.success = 0'; }
        if ($q = input_str('q', 150)) { $w .= ' AND (h.email LIKE ? OR h.ip_address LIKE ?)'; $p[] = '%' . $q . '%'; $p[] = '%' . $q . '%'; }
        $page = paginate("SELECT COUNT(*) FROM login_history h WHERE $w", "SELECT h.*, u.name FROM login_history h LEFT JOIN users u ON u.id = h.user_id WHERE $w ORDER BY h.id DESC", $p, 50);
        $locked = DB::all('SELECT id, name, email, locked_until FROM users WHERE locked_until > NOW()');
        $this->show('logins', ['page' => $page, 'locked' => $locked]);
    }

    public function unlock(): void
    {
        Auth::require('users.manage');
        $this->requirePost();
        DB::run('UPDATE users SET locked_until = NULL, failed_attempts = 0 WHERE id = ?', [$this->id()]);
        audit('unlock', 'user', $this->id());
        json_ok('Account unlocked.', ['reload' => true]);
    }

    // -------------------------------------------------------------- backup
    public function backup(): void
    {
        Auth::require('backup.manage');
        $files = [];
        foreach (glob(STORAGE_PATH . '/backups/*.sql.gz') ?: [] as $f) {
            $files[] = ['name' => basename($f), 'size' => filesize($f), 'time' => filemtime($f)];
        }
        usort($files, fn($a, $b) => $b['time'] <=> $a['time']);
        $this->show('backup', ['files' => $files]);
    }

    public function backup_create(): void
    {
        Auth::require('backup.manage');
        @set_time_limit(300);
        $name = 'gymcrm-' . date('Ymd-His') . '-' . substr(bin2hex(random_bytes(3)), 0, 6) . '.sql.gz';
        $path = STORAGE_PATH . '/backups/' . $name;
        $gz = gzopen($path, 'wb6');
        if (!$gz) {
            json_fail('Backup folder is not writable.');
        }
        gzwrite($gz, "-- Avon Fitness CRM backup " . date('c') . "\nSET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS = 0;\n\n");
        $pdo = DB::pdo();
        foreach (DB::col('SHOW TABLES') as $table) {
            $create = DB::row('SHOW CREATE TABLE `' . $table . '`');
            gzwrite($gz, "DROP TABLE IF EXISTS `$table`;\n" . array_values($create)[1] . ";\n\n");
            $st = $pdo->query('SELECT * FROM `' . $table . '`');
            $batch = [];
            while ($row = $st->fetch(PDO::FETCH_NUM)) {
                $batch[] = '(' . implode(',', array_map(fn($v) => $v === null ? 'NULL' : $pdo->quote((string)$v), $row)) . ')';
                if (count($batch) >= 200) {
                    gzwrite($gz, "INSERT INTO `$table` VALUES " . implode(",\n", $batch) . ";\n");
                    $batch = [];
                }
            }
            if ($batch) {
                gzwrite($gz, "INSERT INTO `$table` VALUES " . implode(",\n", $batch) . ";\n");
            }
            gzwrite($gz, "\n");
        }
        gzwrite($gz, "SET FOREIGN_KEY_CHECKS = 1;\n");
        gzclose($gz);
        foreach (array_slice(glob(STORAGE_PATH . '/backups/*.sql.gz') ?: [], 0, -10) as $old) {
            if (filemtime($old) < time() - 86400 * 30) {
                @unlink($old);
            }
        }
        audit('backup', 'database', null, null, ['file' => $name]);
        json_ok('Backup created: ' . $name, ['reload' => true]);
    }

    public function backup_download(): void
    {
        Auth::require('backup.manage');
        $name = basename((string)input('file', ''));
        $path = STORAGE_PATH . '/backups/' . $name;
        if (!preg_match('/^gymcrm-[\w-]+\.sql\.gz$/', $name) || !is_file($path)) {
            abort(404);
        }
        audit('download', 'backup', null, null, ['file' => $name]);
        header('Content-Type: application/gzip');
        header('Content-Disposition: attachment; filename="' . $name . '"');
        header('Content-Length: ' . filesize($path));
        readfile($path);
        exit;
    }
}
