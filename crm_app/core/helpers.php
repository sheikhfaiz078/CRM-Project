<?php
declare(strict_types=1);

// ---------------------------------------------------------------------
// Config, settings, logging
// ---------------------------------------------------------------------
function config(string $key, mixed $default = null): mixed
{
    $v = $GLOBALS['__config'];
    foreach (explode('.', $key) as $part) {
        if (!is_array($v) || !array_key_exists($part, $v)) {
            return $default;
        }
        $v = $v[$part];
    }
    return $v;
}

function setting(string $key, mixed $default = ''): mixed
{
    static $cache = null;
    if ($key === '__reset') {
        $cache = null;
        return null;
    }
    if ($cache === null) {
        $cache = DB::pairs('SELECT setting_key, setting_value FROM company_settings');
    }
    return array_key_exists($key, $cache) && $cache[$key] !== null ? $cache[$key] : $default;
}

function setting_set(string $key, ?string $value): void
{
    DB::run('INSERT INTO company_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)', [$key, $value]);
    setting('__reset');
}

function app_log(string $level, string $message): void
{
    $dir = STORAGE_PATH . '/logs';
    if (!is_dir($dir)) {
        @mkdir($dir, 0750, true);
    }
    $line = '[' . date('Y-m-d H:i:s') . '] ' . strtoupper($level) . ': ' . $message . PHP_EOL;
    @file_put_contents($dir . '/app-' . date('Y-m') . '.log', $line, FILE_APPEND | LOCK_EX);
}

// ---------------------------------------------------------------------
// Escaping & strings
// ---------------------------------------------------------------------
function e(mixed $v): string
{
    return htmlspecialchars((string)($v ?? ''), ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function str_limit(?string $s, int $len = 60): string
{
    $s = (string)$s;
    return mb_strlen($s) > $len ? mb_substr($s, 0, $len - 1) . '…' : $s;
}

function initials(?string $name): string
{
    $parts = preg_split('/\s+/', trim((string)$name)) ?: [];
    $i = '';
    foreach (array_slice($parts, 0, 2) as $p) {
        $i .= mb_strtoupper(mb_substr($p, 0, 1));
    }
    return $i ?: '?';
}

function slugify(string $s): string
{
    $s = strtolower(trim(preg_replace('/[^A-Za-z0-9]+/', '-', $s) ?? '', '-'));
    return $s !== '' ? $s : 'item';
}

function normalize_mobile(?string $m): string
{
    $d = preg_replace('/\D+/', '', (string)$m) ?? '';
    return strlen($d) > 10 ? substr($d, -10) : $d;
}

function wa_number(?string $m): string
{
    $d = preg_replace('/\D+/', '', (string)$m) ?? '';
    if (strlen($d) === 10) {
        $d = '91' . $d;
    } elseif (strlen($d) === 11 && $d[0] === '0') {
        $d = '91' . substr($d, 1);
    }
    return $d;
}

function nl2br_e(?string $s): string
{
    return nl2br(e($s));
}

// ---------------------------------------------------------------------
// URLs, requests & responses
// ---------------------------------------------------------------------
function base_path(): string
{
    static $base = null;
    if ($base === null) {
        if (PHP_SAPI === 'cli') {
            $base = rtrim((string)parse_url((string)config('app_url', ''), PHP_URL_PATH), '/');
        } else {
            $base = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/');
        }
    }
    return $base;
}

function url(string $route = '', array $query = []): string
{
    $route = trim($route, '/');
    if (config('pretty_urls', true)) {
        $u = base_path() . '/' . $route;
        return $query ? $u . '?' . http_build_query($query) : $u;
    }
    $q = $route !== '' ? array_merge(['r' => $route], $query) : $query;
    return base_path() . '/index.php' . ($q ? '?' . http_build_query($q) : '');
}

/** Prefix used by JavaScript to build route URLs (works with or without mod_rewrite). */
function route_prefix(): string
{
    return config('pretty_urls', true) ? base_path() . '/' : base_path() . '/index.php?r=';
}

function absolute_url(string $route = '', array $query = []): string
{
    $root = rtrim((string)config('app_url', ''), '/');
    if ($root === '' && PHP_SAPI !== 'cli') {
        $root = (is_https() ? 'https' : 'http') . '://' . ($_SERVER['HTTP_HOST'] ?? 'localhost');
        return $root . url($route, $query);
    }
    $path = url($route, $query);
    $basePath = base_path();
    if ($basePath !== '' && str_starts_with($path, $basePath)) {
        $path = substr($path, strlen($basePath));
    }
    return $root . $path;
}

function asset(string $path): string
{
    // Version by file date as well as release, so browsers and the Hostinger CDN fetch an edited file at once.
    $path = ltrim($path, '/');
    $root = PUBLIC_ROOT !== '' ? PUBLIC_ROOT : (string)config('public_path', '');
    $file = rtrim($root, '/\\') . '/assets/' . $path;
    $stamp = $root !== '' && is_file($file) ? '.' . filemtime($file) : '';
    return base_path() . '/assets/' . $path . '?v=' . APP_VERSION . $stamp;
}

function public_upload_url(?string $path): string
{
    return $path ? base_path() . '/' . ltrim($path, '/') : '';
}

function is_https(): bool
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https')
        || (($_SERVER['SERVER_PORT'] ?? '') === '443');
}

function is_post(): bool
{
    return ($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST';
}

function is_ajax(): bool
{
    return strtolower($_SERVER['HTTP_X_REQUESTED_WITH'] ?? '') === 'xmlhttprequest'
        || str_contains($_SERVER['HTTP_ACCEPT'] ?? '', 'application/json');
}

function client_ip(): string
{
    return substr((string)($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0'), 0, 45);
}

function user_agent(): string
{
    return substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255);
}

function redirect(string $to): never
{
    if (is_ajax()) {
        json_response(['ok' => true, 'redirect' => $to]);
    }
    header('Location: ' . $to);
    exit;
}

function json_response(array $data, int $code = 200): never
{
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function json_ok(string $message = '', array $extra = []): never
{
    json_response(array_merge(['ok' => true, 'message' => $message], $extra));
}

function json_fail(string $message, array $errors = [], int $code = 422): never
{
    json_response(['ok' => false, 'message' => $message, 'errors' => $errors], $code);
}

function abort(int $code, string $message = ''): never
{
    $titles = [403 => 'Access denied', 404 => 'Not found', 405 => 'Method not allowed', 419 => 'Session expired', 401 => 'Please sign in'];
    $message = $message ?: ($code === 403 ? 'You do not have permission to open this page.' : ($titles[$code] ?? 'Error'));
    // 419 is not a standard HTTP status: Apache and some proxies turn it into a 500 error page.
    $http = $code === 419 ? 403 : $code;
    if (is_ajax()) {
        json_response(['ok' => false, 'message' => $message, 'expired' => $code === 419], $http);
    }
    http_response_code($http);
    $title = $titles[$code] ?? 'Error';
    if (Auth::check()) {
        render_view(APP_ROOT . '/views/errors/error.php', compact('code', 'title', 'message'), 'app', ['title' => $title]);
    } else {
        echo '<!doctype html><meta charset="utf-8"><title>' . e($title) . '</title><body style="font-family:system-ui;background:#F8F5EF;padding:48px;color:#292720"><h2>' . e($title) . '</h2><p>' . e($message) . '</p><a href="' . e(url('login')) . '">Sign in</a></body>';
    }
    exit;
}

function flash(string $type, string $message): void
{
    $_SESSION['_flash'][] = ['type' => $type, 'message' => $message];
}

function take_flash(): array
{
    $f = $_SESSION['_flash'] ?? [];
    unset($_SESSION['_flash']);
    return $f;
}

// ---------------------------------------------------------------------
// CSRF
// ---------------------------------------------------------------------
function csrf_token(): string
{
    if (empty($_SESSION['_csrf'])) {
        $_SESSION['_csrf'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['_csrf'];
}

function csrf_field(): string
{
    return '<input type="hidden" name="_csrf" value="' . e(csrf_token()) . '">';
}

function verify_csrf(): bool
{
    $sent = $_POST['_csrf'] ?? ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
    return is_string($sent) && !empty($_SESSION['_csrf']) && hash_equals($_SESSION['_csrf'], $sent);
}

// ---------------------------------------------------------------------
// Input helpers (always trimmed; validation done by callers)
// ---------------------------------------------------------------------
function input(string $key, mixed $default = null): mixed
{
    $v = $_POST[$key] ?? $_GET[$key] ?? $default;
    if (is_string($v)) {
        $v = trim($v);
    }
    return $v;
}

function input_str(string $key, int $max = 255): ?string
{
    $v = input($key);
    if (!is_string($v) || $v === '') {
        return null;
    }
    $v = str_replace("\0", '', $v);
    return mb_substr($v, 0, $max);
}

function input_int(string $key): ?int
{
    $v = input($key);
    if ($v === null || $v === '' || !is_scalar($v) || !preg_match('/^-?\d+$/', (string)$v)) {
        return null;
    }
    return (int)$v;
}

function input_dec(string $key): ?float
{
    $v = input($key);
    if ($v === null || $v === '' || !is_scalar($v)) {
        return null;
    }
    $v = str_replace([',', ' ', '₹'], '', (string)$v);
    return is_numeric($v) ? round((float)$v, 2) : null;
}

function input_date(string $key): ?string
{
    $v = input($key);
    if (!is_string($v) || $v === '') {
        return null;
    }
    $d = DateTime::createFromFormat('Y-m-d', $v);
    return $d && $d->format('Y-m-d') === $v ? $v : null;
}

function input_datetime(string $key): ?string
{
    $v = input($key);
    if (!is_string($v) || $v === '') {
        return null;
    }
    $v = str_replace('T', ' ', $v);
    foreach (['Y-m-d H:i', 'Y-m-d H:i:s'] as $fmt) {
        $d = DateTime::createFromFormat($fmt, $v);
        if ($d) {
            return $d->format('Y-m-d H:i:s');
        }
    }
    return null;
}

function input_in(string $key, array $allowed, ?string $default = null): ?string
{
    $v = input($key);
    return is_string($v) && in_array($v, $allowed, true) ? $v : $default;
}

function input_ids(string $key): array
{
    $v = $_POST[$key] ?? $_GET[$key] ?? [];
    if (is_string($v)) {
        $v = explode(',', $v);
    }
    $out = [];
    foreach ((array)$v as $id) {
        if (is_scalar($id) && ctype_digit((string)$id)) {
            $out[] = (int)$id;
        }
    }
    return array_values(array_unique($out));
}

final class Validator
{
    public array $errors = [];

    public function required(string $field, mixed $value, string $label): self
    {
        if ($value === null || $value === '' || $value === []) {
            $this->errors[$field] = $label . ' is required.';
        }
        return $this;
    }

    public function email(string $field, ?string $value, string $label = 'Email'): self
    {
        if ($value !== null && $value !== '' && !filter_var($value, FILTER_VALIDATE_EMAIL)) {
            $this->errors[$field] = 'Enter a valid ' . strtolower($label) . '.';
        }
        return $this;
    }

    public function mobile(string $field, ?string $value, string $label = 'Mobile number'): self
    {
        if ($value !== null && $value !== '') {
            $d = preg_replace('/\D+/', '', $value);
            if (strlen((string)$d) < 10 || strlen((string)$d) > 13) {
                $this->errors[$field] = 'Enter a valid ' . strtolower($label) . ' (10 digits).';
            }
        }
        return $this;
    }

    public function gstin(string $field, ?string $value): self
    {
        if ($value !== null && $value !== '' && !preg_match('/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/', strtoupper($value))) {
            $this->errors[$field] = 'GSTIN format looks wrong (15 characters, e.g. 27ABCDE1234F1Z5).';
        }
        return $this;
    }

    public function pan(string $field, ?string $value): self
    {
        if ($value !== null && $value !== '' && !preg_match('/^[A-Z]{5}\d{4}[A-Z]$/', strtoupper($value))) {
            $this->errors[$field] = 'PAN format looks wrong (e.g. ABCDE1234F).';
        }
        return $this;
    }

    public function min(string $field, ?float $value, float $min, string $label): self
    {
        if ($value !== null && $value < $min) {
            $this->errors[$field] = $label . ' must be at least ' . $min . '.';
        }
        return $this;
    }

    public function add(string $field, string $message): self
    {
        $this->errors[$field] = $message;
        return $this;
    }

    public function ok(): bool
    {
        return !$this->errors;
    }

    public function failIfErrors(): void
    {
        if ($this->errors) {
            json_fail('Please correct the highlighted fields.', $this->errors);
        }
    }
}

// ---------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------
function inr(mixed $n, bool $symbol = true, int $dec = 2): string
{
    $n = (float)($n ?? 0);
    $neg = $n < 0;
    $s = number_format(abs($n), $dec, '.', '');
    $parts = explode('.', $s);
    $int = $parts[0];
    if (strlen($int) > 3) {
        $last3 = substr($int, -3);
        $rest = substr($int, 0, -3);
        $rest = preg_replace('/\B(?=(\d{2})+(?!\d))/', ',', $rest);
        $int = $rest . ',' . $last3;
    }
    $out = $int . ($dec > 0 ? '.' . ($parts[1] ?? '') : '');
    return ($neg ? '-' : '') . ($symbol ? setting('currency_symbol', '₹') . ' ' : '') . $out;
}

function inr_short(mixed $n): string
{
    $n = (float)$n;
    $a = abs($n);
    if ($a >= 10000000) {
        return setting('currency_symbol', '₹') . ' ' . rtrim(rtrim(number_format($n / 10000000, 2), '0'), '.') . ' Cr';
    }
    if ($a >= 100000) {
        return setting('currency_symbol', '₹') . ' ' . rtrim(rtrim(number_format($n / 100000, 2), '0'), '.') . ' L';
    }
    return inr($n, true, 0);
}

function num(mixed $n, int $dec = 0): string
{
    return number_format((float)$n, $dec);
}

function qty_fmt(mixed $q): string
{
    $q = (float)$q;
    return floor($q) == $q ? (string)(int)$q : rtrim(rtrim(number_format($q, 2, '.', ''), '0'), '.');
}

function fdate(?string $d, string $fmt = 'd M Y'): string
{
    if (!$d || str_starts_with($d, '0000')) {
        return '—';
    }
    $t = strtotime($d);
    return $t ? date($fmt, $t) : '—';
}

function fdatetime(?string $d): string
{
    return fdate($d, 'd M Y, h:i A');
}

function time_ago(?string $d): string
{
    if (!$d) {
        return '—';
    }
    $diff = time() - strtotime($d);
    if ($diff < 0) {
        return 'in ' . human_span(-$diff);
    }
    if ($diff < 60) {
        return 'just now';
    }
    return human_span($diff) . ' ago';
}

function human_span(int $s): string
{
    if ($s < 3600) {
        return max(1, intdiv($s, 60)) . ' min';
    }
    if ($s < 86400) {
        return intdiv($s, 3600) . ' hr';
    }
    if ($s < 86400 * 30) {
        $d = intdiv($s, 86400);
        return $d . ' day' . ($d > 1 ? 's' : '');
    }
    $m = intdiv($s, 86400 * 30);
    return $m . ' month' . ($m > 1 ? 's' : '');
}

function today(): string
{
    return date('Y-m-d');
}

function now(): string
{
    return date('Y-m-d H:i:s');
}

/** Indian financial year label for a date, e.g. 2026-27. */
function fy_label(?string $date = null): string
{
    $t = $date ? strtotime($date) : time();
    $y = (int)date('Y', $t);
    $start = (int)date('n', $t) >= 4 ? $y : $y - 1;
    return $start . '-' . substr((string)($start + 1), -2);
}

// ---------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------
function render_view(string $file, array $data = [], ?string $layout = 'app', array $layoutData = []): void
{
    if (!is_file($file)) {
        throw new RuntimeException('View not found: ' . basename($file));
    }
    extract($data, EXTR_SKIP);
    ob_start();
    include $file;
    $content = ob_get_clean();
    if ($layout === null) {
        echo $content;
        return;
    }
    $layoutData = array_merge($data, $layoutData);
    extract($layoutData, EXTR_SKIP);
    include APP_ROOT . '/views/layouts/' . $layout . '.php';
}

function partial(string $name, array $data = []): void
{
    extract($data, EXTR_SKIP);
    include APP_ROOT . '/views/partials/' . $name . '.php';
}

/** Server-side pagination. Returns [rows, total, page, pages, perPage]. */
function paginate(string $countSql, string $rowsSql, array $params, int $perPage = 25): array
{
    $perPage = max(5, min(200, (int)(input('per_page') ?: $perPage)));
    $page = max(1, (int)(input('page') ?: 1));
    $total = (int)DB::val($countSql, $params);
    $pages = max(1, (int)ceil($total / $perPage));
    $page = min($page, $pages);
    $offset = ($page - 1) * $perPage;
    $rows = DB::all($rowsSql . ' LIMIT ' . (int)$perPage . ' OFFSET ' . (int)$offset, $params);
    return ['rows' => $rows, 'total' => $total, 'page' => $page, 'pages' => $pages, 'per_page' => $perPage];
}

function query_with(array $changes): string
{
    $q = $_GET;
    unset($q['r']);
    foreach ($changes as $k => $v) {
        if ($v === null) {
            unset($q[$k]);
        } else {
            $q[$k] = $v;
        }
    }
    return '?' . http_build_query($q);
}

function selected(mixed $a, mixed $b): string
{
    if (is_array($b)) {
        return in_array((string)$a, array_map('strval', $b), true) ? ' selected' : '';
    }
    return (string)$a === (string)$b ? ' selected' : '';
}

function checked(mixed $v): string
{
    return $v ? ' checked' : '';
}

function options(array $items, mixed $current = null, ?string $placeholder = null): string
{
    $html = $placeholder !== null ? '<option value="">' . e($placeholder) . '</option>' : '';
    foreach ($items as $k => $v) {
        $html .= '<option value="' . e($k) . '"' . selected($k, $current) . '>' . e($v) . '</option>';
    }
    return $html;
}

function badge(string $group, ?string $value): string
{
    if ($value === null || $value === '') {
        return '<span class="badge-soft tone-neutral">—</span>';
    }
    [$label, $tone] = status_meta($group, $value);
    return '<span class="badge-soft tone-' . e($tone) . '">' . e($label) . '</span>';
}

function color_badge(string $label, string $hex): string
{
    $hex = preg_match('/^#[0-9a-f]{6}$/i', $hex) ? $hex : '#8295A5';
    return '<span class="badge-dot"><i style="background:' . $hex . '"></i>' . e($label) . '</span>';
}

function avatar(?string $name, string $size = ''): string
{
    $hue = abs(crc32((string)$name)) % 5;
    return '<span class="avatar avatar-' . $hue . ($size ? ' avatar-' . e($size) : '') . '" title="' . e($name) . '">' . e(initials($name)) . '</span>';
}

function empty_state(string $title, string $text = '', string $icon = 'fa-regular fa-folder-open', string $actionHtml = ''): string
{
    return '<div class="empty-state"><div class="empty-icon"><i class="' . e($icon) . '"></i></div><h6>' . e($title) . '</h6>'
        . ($text ? '<p>' . e($text) . '</p>' : '') . $actionHtml . '</div>';
}

// ---------------------------------------------------------------------
// Activity / audit / notifications shortcuts
// ---------------------------------------------------------------------
function log_activity(?int $leadId, ?int $customerId, string $type, string $description, array $meta = [], ?int $oldStatus = null, ?int $newStatus = null, ?int $userId = null): void
{
    DB::insert('lead_activities', [
        'lead_id' => $leadId,
        'customer_id' => $customerId,
        'user_id' => $userId ?? Auth::id(),
        'activity_type' => $type,
        'description' => mb_substr($description, 0, 2000),
        'old_status_id' => $oldStatus,
        'new_status_id' => $newStatus,
        'meta' => $meta ? json_encode($meta, JSON_UNESCAPED_UNICODE) : null,
    ]);
}

function audit(string $action, string $entity, ?int $entityId, ?array $old = null, ?array $new = null): void
{
    DB::insert('audit_logs', [
        'user_id' => Auth::id(),
        'action' => $action,
        'entity_type' => $entity,
        'entity_id' => $entityId,
        'old_values' => $old !== null ? json_encode($old, JSON_UNESCAPED_UNICODE) : null,
        'new_values' => $new !== null ? json_encode($new, JSON_UNESCAPED_UNICODE) : null,
        'ip_address' => PHP_SAPI === 'cli' ? 'cli' : client_ip(),
        'user_agent' => PHP_SAPI === 'cli' ? 'cron' : user_agent(),
    ]);
}

/** Returns only the keys whose values differ (for audit trails). */
function diff_values(array $old, array $new): array
{
    $o = $n = [];
    foreach ($new as $k => $v) {
        $ov = $old[$k] ?? null;
        if ((string)$ov !== (string)$v) {
            $o[$k] = $ov;
            $n[$k] = $v;
        }
    }
    return [$o, $n];
}

function users_list(bool $activeOnly = true, ?array $roleSlugs = null): array
{
    $sql = 'SELECT u.id, u.name FROM users u JOIN roles r ON r.id = u.role_id WHERE 1=1';
    $p = [];
    if ($activeOnly) {
        $sql .= ' AND u.is_active = 1';
    }
    if ($roleSlugs) {
        $sql .= ' AND r.slug IN (' . DB::in($roleSlugs, $p) . ')';
    }
    return DB::pairs($sql . ' ORDER BY u.name', $p);
}

/** People leads and documents can be assigned to: everyone for admins, otherwise the user's own team. */
function sales_users(): array
{
    $all = users_list(true, ['super_admin', 'admin', 'sales_manager', 'team_leader', 'sales_executive']);
    if (!Auth::check() || Auth::can('leads.view_all')) {
        return $all;
    }
    $team = Scope::team();
    return array_filter($all, fn($id) => in_array((int)$id, $team, true), ARRAY_FILTER_USE_KEY);
}

/** Encrypt / decrypt small secrets (API credentials) with the app key. */
function encrypt_secret(string $plain): string
{
    $key = hash('sha256', (string)config('app_key'), true);
    $iv = random_bytes(12);
    $tag = '';
    $c = openssl_encrypt($plain, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag);
    return base64_encode($iv . $tag . $c);
}

function decrypt_secret(?string $enc): string
{
    if (!$enc) {
        return '';
    }
    $raw = base64_decode($enc, true);
    if ($raw === false || strlen($raw) < 29) {
        return '';
    }
    $key = hash('sha256', (string)config('app_key'), true);
    $p = openssl_decrypt(substr($raw, 28), 'aes-256-gcm', $key, OPENSSL_RAW_DATA, substr($raw, 0, 12), substr($raw, 12, 16));
    return $p === false ? '' : $p;
}

function activity_icon(string $type): string
{
    return [
        'created' => 'fa-plus', 'note' => 'fa-note-sticky', 'status_change' => 'fa-arrow-right-arrow-left', 'assignment' => 'fa-user-tag',
        'call' => 'fa-phone', 'whatsapp' => 'fa-comment-dots', 'email' => 'fa-envelope', 'followup' => 'fa-calendar-check',
        'quotation' => 'fa-file-invoice', 'order' => 'fa-box', 'invoice' => 'fa-receipt', 'payment' => 'fa-indian-rupee-sign',
        'conversion' => 'fa-handshake', 'attachment' => 'fa-paperclip', 'duplicate' => 'fa-clone', 'updated' => 'fa-pen',
        'service' => 'fa-screwdriver-wrench', 'task' => 'fa-list-check', 'sla' => 'fa-stopwatch',
    ][$type] ?? 'fa-circle';
}

function followup_icon(string $type): string
{
    return [
        'call' => 'fa-solid fa-phone', 'whatsapp' => 'fa-brands fa-whatsapp', 'email' => 'fa-solid fa-envelope',
        'demo' => 'fa-solid fa-dumbbell', 'meeting' => 'fa-solid fa-people-group', 'site_visit' => 'fa-solid fa-location-dot',
    ][$type] ?? 'fa-solid fa-calendar';
}

function company_logo_url(): string
{
    $logo = (string)setting('company_logo', '');
    $root = PUBLIC_ROOT !== '' ? PUBLIC_ROOT : (string)config('public_path', '');
    // Falls back to the default logo when the uploaded file is missing (e.g. files re-uploaded without uploads/).
    if ($logo !== '' && ($root === '' || is_file(rtrim($root, '/\\') . '/' . $logo))) {
        return public_upload_url($logo);
    }
    return base_path() . '/assets/images/avon-fitness-logo.png';
}

function state_name(?string $code): string
{
    return indian_states()[$code ?? ''] ?? '';
}
