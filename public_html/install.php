<?php
/**
 * GymSales CRM – one-time installation wizard.
 *
 * 1. Checks the server, 2. connects to the MySQL database you created in hPanel,
 * 3. imports database.sql when the tables do not exist yet, 4. writes
 * crm_app/config/config.php, 5. creates the first Super Admin, then
 * 6. locks itself and tries to delete this file.
 *
 * The wizard refuses to run again once crm_app/storage/installed.lock exists.
 */
declare(strict_types=1);

error_reporting(E_ALL);
ini_set('display_errors', '0');
session_name('gymcrm_install');
session_start();

$appDir = null;
foreach ([__DIR__ . '/../crm_app', __DIR__ . '/../../crm_app', __DIR__ . '/crm_app'] as $cand) {
    if (is_file($cand . '/bootstrap.php')) {
        $appDir = realpath($cand);
        break;
    }
}
$h = static fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');

function page(string $title, string $body): never
{
    echo '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">'
        . '<title>' . htmlspecialchars($title) . ' · Avon Fitness CRM setup</title>'
        . '<link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet">'
        . '<style>body{background:#F8F5EF;color:#68645B;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}.wrap{max-width:760px;margin:40px auto;padding:0 16px}'
        . '.card{border:1px solid #E9E1D5;border-radius:16px;box-shadow:0 10px 30px -18px rgba(41,39,32,.2)}h1,h2,h3,h5{color:#292720}.btn-dark{background:#292720;border-color:#292720}'
        . '.form-control{border-color:#E9E1D5;border-radius:10px}.form-label{font-weight:600;color:#292720;font-size:13px}.ok{color:#4F6E53}.bad{color:#A4524A}.eyebrow{text-transform:uppercase;letter-spacing:.12em;font-size:11px;font-weight:700;color:#7D6240}</style>'
        . '</head><body><div class="wrap"><p class="eyebrow mb-1">Avon Fitness CRM</p><h1 class="h3 mb-4">' . htmlspecialchars($title) . '</h1>' . $body . '</div></body></html>';
    exit;
}

if (!$appDir) {
    page('Application folder not found', '<div class="alert alert-danger">Upload the <code>crm_app</code> folder next to <code>public_html</code> (recommended) or inside it, then reload this page.</div>');
}
// Installed before: the wizard stays locked while the settings file exists. If config.php was lost
// (files deleted or re-uploaded), it opens again, but only to reconnect with an existing Super Admin login.
$wasInstalled = is_file($appDir . '/storage/installed.lock');
if ($wasInstalled && is_file($appDir . '/config/config.php')) {
    page('Already installed', '<div class="alert alert-warning">The CRM is already installed. For security this wizard is disabled. <strong>Delete <code>install.php</code> from your server</strong>.</div><a class="btn btn-dark" href="./">Open the CRM</a>');
}

// ------------------------------------------------------------- requirements
$checks = [
    ['PHP 8.1 or newer (8.3 recommended)', version_compare(PHP_VERSION, '8.1.0', '>='), PHP_VERSION],
    ['PDO MySQL extension', extension_loaded('pdo_mysql'), ''],
    ['mbstring extension', extension_loaded('mbstring'), ''],
    ['OpenSSL extension', extension_loaded('openssl'), ''],
    ['fileinfo extension (upload checks)', extension_loaded('fileinfo'), ''],
    ['GD extension (image processing)', extension_loaded('gd'), 'optional but recommended'],
    ['Zip extension (Excel import/export)', class_exists('ZipArchive'), 'optional – CSV still works'],
    ['cURL extension (WhatsApp / Meta APIs)', extension_loaded('curl'), 'optional'],
];
$required = [0, 1, 2, 3, 4];
foreach (['config', 'storage', 'storage/logs', 'storage/sessions', 'storage/uploads', 'storage/backups'] as $d) {
    $path = $appDir . '/' . $d;
    if (!is_dir($path)) {
        @mkdir($path, 0750, true);
    }
    $checks[] = ['Writable: crm_app/' . $d, is_dir($path) && is_writable($path), ''];
    $required[] = count($checks) - 1;
}
$uploads = __DIR__ . '/uploads';
foreach (['', '/products', '/company'] as $d) {
    if (!is_dir($uploads . $d)) {
        @mkdir($uploads . $d, 0755, true);
    }
}
$checks[] = ['Writable: public_html/uploads', is_writable($uploads), ''];
$required[] = count($checks) - 1;
$sqlFile = null;
foreach ([$appDir . '/../database/database.sql', __DIR__ . '/../database/database.sql', $appDir . '/database.sql'] as $f) {
    if (is_file($f)) {
        $sqlFile = realpath($f);
        break;
    }
}
$canInstall = true;
foreach ($required as $i) {
    $canInstall = $canInstall && $checks[$i][1];
}

if (empty($_SESSION['install_csrf'])) {
    $_SESSION['install_csrf'] = bin2hex(random_bytes(16));
}

$errors = [];
$old = $_POST;
if ($_SERVER['REQUEST_METHOD'] === 'POST' && $canInstall) {
    if (!hash_equals($_SESSION['install_csrf'], (string)($_POST['csrf'] ?? ''))) {
        $errors[] = 'Form expired. Reload the page and try again.';
    }
    $db = ['host' => trim($_POST['db_host'] ?? 'localhost'), 'port' => (int)($_POST['db_port'] ?? 3306), 'name' => trim($_POST['db_name'] ?? ''), 'user' => trim($_POST['db_user'] ?? ''), 'pass' => (string)($_POST['db_pass'] ?? '')];
    $appUrl = rtrim(trim($_POST['app_url'] ?? ''), '/');
    $company = trim($_POST['company_name'] ?? '');
    $state = preg_match('/^\d{2}$/', $_POST['company_state'] ?? '') ? $_POST['company_state'] : '27';
    $adminName = trim($_POST['admin_name'] ?? '');
    $adminEmail = strtolower(trim($_POST['admin_email'] ?? ''));
    $adminPass = (string)($_POST['admin_password'] ?? '');
    if ($db['name'] === '' || $db['user'] === '') {
        $errors[] = 'Enter the database name and user.';
    }
    if (!filter_var($appUrl, FILTER_VALIDATE_URL)) {
        $errors[] = 'Enter the full CRM address, e.g. https://crm.yourdomain.com';
    }
    if (!filter_var($adminEmail, FILTER_VALIDATE_EMAIL)) {
        $errors[] = 'Enter a valid Super Admin e-mail.';
    }
    if (!$errors) {
        try {
            $pdo = new PDO("mysql:host={$db['host']};port={$db['port']};dbname={$db['name']};charset=utf8mb4", $db['user'], $db['pass'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
        } catch (Throwable $e) {
            $errors[] = 'Could not connect to the database: ' . $e->getMessage();
        }
    }
    // Reconnect mode: the database already holds a CRM (files were deleted or moved). Nothing is
    // deleted or created; the person must prove they own it with an existing Super Admin login.
    $reconnect = false;
    $hasTables = false;
    if (!$errors) {
        try {
            $hasTables = (bool)$pdo->query("SHOW TABLES LIKE 'users'")->fetch();
            $hasAdmin = $hasTables && (int)$pdo->query("SELECT COUNT(*) FROM users u JOIN roles r ON r.id = u.role_id WHERE r.slug = 'super_admin'")->fetchColumn() > 0;
        } catch (Throwable $e) {
            $errors[] = 'Could not read the database: ' . $e->getMessage();
            $hasAdmin = false;
        }
    }
    if (!$errors) {
        if ($hasAdmin) {
            $st = $pdo->prepare("SELECT u.password_hash FROM users u JOIN roles r ON r.id = u.role_id WHERE r.slug = 'super_admin' AND u.is_active = 1 AND LOWER(u.email) = ? LIMIT 1");
            $st->execute([$adminEmail]);
            $hash = (string)$st->fetchColumn();
            if ($hash === '' || !password_verify($adminPass, $hash)) {
                sleep(2);
                $errors[] = 'This database already holds your CRM data. To reconnect to it without losing anything, enter the e-mail and password of an existing Super Admin in step 4.';
            } else {
                $reconnect = true;
            }
        } elseif ($wasInstalled) {
            $errors[] = 'This CRM was installed on this server before, so the installer only reconnects to an existing CRM database. The database you entered has no CRM users: check the database name. To start a brand-new empty CRM instead, delete crm_app/storage/installed.lock in File Manager first.';
        } else {
            if ($company === '') {
                $errors[] = 'Enter your company name.';
            }
            if ($adminName === '') {
                $errors[] = 'Enter the Super Admin name.';
            }
            if (strlen($adminPass) < 10 || !preg_match('/[A-Za-z]/', $adminPass) || !preg_match('/\d/', $adminPass)) {
                $errors[] = 'The Super Admin password must be at least 10 characters and contain letters and numbers.';
            }
        }
    }
    if (!$errors) {
        try {
            if (!$hasTables) {
                if (!$sqlFile) {
                    throw new RuntimeException('database.sql was not found. Import it through phpMyAdmin first, or upload the "database" folder next to crm_app.');
                }
                $sql = (string)file_get_contents($sqlFile);
                $sql = preg_replace('/^\s*--.*$/m', '', $sql);
                foreach (preg_split('/;\s*(\r?\n|$)/', $sql) as $stmt) {
                    if (trim($stmt) !== '') {
                        $pdo->exec($stmt);
                    }
                }
            }
            $appKey = bin2hex(random_bytes(32));
            $cronKey = bin2hex(random_bytes(16));
            $config = "<?php\n// Generated by install.php on " . date('Y-m-d H:i') . ". Keep this file private.\nreturn " . var_export([
                'db' => $db,
                'app_key' => $appKey,
                'app_url' => $appUrl,
                'public_path' => __DIR__,
                'pretty_urls' => true,
                'force_https' => str_starts_with($appUrl, 'https://'),
                'debug' => false,
                'timezone' => 'Asia/Kolkata',
                'session_name' => 'gymcrm_sid',
                'upload_max_mb' => 8,
                'cron_key' => $cronKey,
            ], true) . ";\n";
            if (file_put_contents($appDir . '/config/config.php', $config, LOCK_EX) === false) {
                throw new RuntimeException('Could not write crm_app/config/config.php – check folder permissions.');
            }
            @chmod($appDir . '/config/config.php', 0640);
            if (!$reconnect) {
            $pdo->beginTransaction();
            $st = $pdo->prepare('INSERT INTO company_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)');
            $st->execute(['company_name', $company]);
            $st->execute(['company_state_code', $state]);
            $st->execute(['mail_from_email', $adminEmail]);
            $st->execute(['mail_from_name', $company]);
            $pdo->prepare("INSERT INTO number_sequences (seq_key, next_value) VALUES ('employee', 1) ON DUPLICATE KEY UPDATE next_value = next_value")->execute();
            $pdo->prepare('INSERT INTO users (role_id, employee_code, name, email, password_hash, designation, department, joining_date, is_active, password_changed_at) VALUES (1, ?, ?, ?, ?, ?, ?, CURDATE(), 1, NOW())')
                ->execute(['EMP-001', $adminName, $adminEmail, password_hash($adminPass, PASSWORD_DEFAULT), 'Super Admin', 'Management']);
            $pdo->exec("UPDATE number_sequences SET next_value = 2 WHERE seq_key = 'employee'");
            $pdo->commit();
            }
            foreach (['storage', 'storage/logs', 'storage/sessions', 'storage/uploads', 'storage/backups', 'config'] as $d) {
                @file_put_contents($appDir . '/' . $d . '/.htaccess', "Require all denied\n");
                @file_put_contents($appDir . '/' . $d . '/index.html', '');
            }
            file_put_contents($appDir . '/storage/installed.lock', date('c') . "\n");
            $deleted = @unlink(__FILE__);
            session_destroy();
            page('Installation complete', '<div class="card"><div class="card-body p-4">'
                . ($reconnect
                    ? '<p class="ok fw-semibold">✓ Reconnected to your existing CRM data. Nothing was deleted or changed.</p><p class="small">Sign in with your existing account. Re-enter saved integration keys (WhatsApp, Meta Lead Ads, SMTP password) under Settings, because they were protected with the old configuration file.</p>'
                    : '<p class="ok fw-semibold">✓ Database ready, configuration written, Super Admin created.</p>')
                . ($deleted ? '<p class="ok">✓ install.php has deleted itself.</p>' : '<div class="alert alert-warning"><strong>Important:</strong> delete <code>public_html/install.php</code> now using the File Manager. The wizard is locked, but the file should not stay on the server.</div>')
                . '<h5 class="mt-4">Cron job for reminders (hPanel → Advanced → Cron Jobs)</h5>'
                . '<p class="small">Run every 5 minutes:</p><pre class="bg-light p-3 rounded small">/usr/bin/php ' . $h($appDir) . '/cron/reminders.php</pre>'
                . '<p class="small">If your plan only allows URL cron jobs, use:<br><code>' . $h($appUrl) . '/cron.php?key=' . $h($cronKey) . '</code></p>'
                . '<a class="btn btn-dark mt-3" href="' . $h($appUrl) . '/login">Sign in as ' . $h($adminEmail) . '</a></div></div>');
        } catch (Throwable $e) {
            if (isset($pdo) && $pdo->inTransaction()) {
                $pdo->rollBack();
            }
            $errors[] = $e->getMessage();
        }
    }
}

$scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
$guessUrl = $scheme . '://' . ($_SERVER['HTTP_HOST'] ?? 'localhost') . rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/');
$states = ['01' => 'Jammu and Kashmir', '02' => 'Himachal Pradesh', '03' => 'Punjab', '04' => 'Chandigarh', '05' => 'Uttarakhand', '06' => 'Haryana', '07' => 'Delhi', '08' => 'Rajasthan', '09' => 'Uttar Pradesh', '10' => 'Bihar', '11' => 'Sikkim', '12' => 'Arunachal Pradesh', '13' => 'Nagaland', '14' => 'Manipur', '15' => 'Mizoram', '16' => 'Tripura', '17' => 'Meghalaya', '18' => 'Assam', '19' => 'West Bengal', '20' => 'Jharkhand', '21' => 'Odisha', '22' => 'Chhattisgarh', '23' => 'Madhya Pradesh', '24' => 'Gujarat', '26' => 'Dadra and Nagar Haveli and Daman and Diu', '27' => 'Maharashtra', '29' => 'Karnataka', '30' => 'Goa', '31' => 'Lakshadweep', '32' => 'Kerala', '33' => 'Tamil Nadu', '34' => 'Puducherry', '35' => 'Andaman and Nicobar Islands', '36' => 'Telangana', '37' => 'Andhra Pradesh', '38' => 'Ladakh'];
$v = static fn($k, $d = '') => $h($old[$k] ?? $d);

ob_start(); ?>
<div class="card mb-4"><div class="card-body p-4">
  <h5 class="mb-3">1. Server check</h5>
  <ul class="list-unstyled small mb-0">
    <?php foreach ($checks as $i => [$label, $ok, $note]): ?>
      <li class="py-1"><span class="<?= $ok ? 'ok' : (in_array($i, $required, true) ? 'bad' : 'text-warning') ?>"><?= $ok ? '✓' : '✗' ?></span> <?= $h($label) ?> <span class="text-muted"><?= $h($note) ?></span></li>
    <?php endforeach; ?>
    <li class="py-1"><span class="<?= $sqlFile ? 'ok' : 'text-warning' ?>"><?= $sqlFile ? '✓' : '!' ?></span> database.sql <?= $sqlFile ? 'found' : 'not found – import it via phpMyAdmin before continuing' ?></li>
  </ul>
</div></div>
<?php if (!$canInstall): ?>
  <div class="alert alert-danger">Fix the items marked ✗ (hPanel → Advanced → PHP Configuration for extensions; File Manager → Permissions for folders), then reload.</div>
<?php else: ?>
<?php foreach ($errors as $err): ?><div class="alert alert-danger"><?= $h($err) ?></div><?php endforeach; ?>
<?php if ($wasInstalled): ?><div class="alert alert-info"><strong>Reconnect mode.</strong> This CRM was installed here before and its settings file is missing. Enter your database details and, in step 4, your existing Super Admin e-mail and password. No data is changed.</div><?php endif; ?>
<form method="post" class="card" autocomplete="off"><div class="card-body p-4">
  <input type="hidden" name="csrf" value="<?= $h($_SESSION['install_csrf']) ?>">
  <h5 class="mb-3">2. Database (from hPanel → Databases → MySQL Databases)</h5>
  <div class="row g-3 mb-4">
    <div class="col-md-8"><label class="form-label">Host</label><input class="form-control" name="db_host" value="<?= $v('db_host', 'localhost') ?>" required></div>
    <div class="col-md-4"><label class="form-label">Port</label><input class="form-control" name="db_port" value="<?= $v('db_port', '3306') ?>" required></div>
    <div class="col-md-4"><label class="form-label">Database name</label><input class="form-control" name="db_name" value="<?= $v('db_name') ?>" required></div>
    <div class="col-md-4"><label class="form-label">Database user</label><input class="form-control" name="db_user" value="<?= $v('db_user') ?>" required></div>
    <div class="col-md-4"><label class="form-label">Password</label><input class="form-control" type="password" name="db_pass" required></div>
  </div>
  <h5 class="mb-3">3. Company</h5>
  <div class="row g-3 mb-4">
    <div class="col-12"><label class="form-label">CRM address (URL)</label><input class="form-control" name="app_url" value="<?= $v('app_url', $guessUrl) ?>" required></div>
    <div class="col-md-7"><label class="form-label">Company name <small class="text-muted">(new installation)</small></label><input class="form-control" name="company_name" value="<?= $v('company_name') ?>"></div>
    <div class="col-md-5"><label class="form-label">Company state (for GST)</label><select class="form-select" name="company_state"><?php foreach ($states as $code => $name): ?><option value="<?= $code ?>"<?= ($old['company_state'] ?? '27') == $code ? ' selected' : '' ?>><?= $h($name) ?></option><?php endforeach; ?></select></div>
  </div>
  <h5 class="mb-2">4. Super Admin</h5>
  <div class="alert alert-light border small">New installation: create the first Super Admin below.<br><strong>Reinstalling on a database that already has your CRM data?</strong> Enter the e-mail and password of your existing Super Admin. Your data is kept exactly as it is.</div>
  <div class="row g-3">
    <div class="col-md-6"><label class="form-label">Full name <small class="text-muted">(new installation)</small></label><input class="form-control" name="admin_name" value="<?= $v('admin_name') ?>"></div>
    <div class="col-md-6"><label class="form-label">E-mail (login)</label><input class="form-control" type="email" name="admin_email" value="<?= $v('admin_email') ?>" required></div>
    <div class="col-md-6"><label class="form-label">Password</label><input class="form-control" type="password" name="admin_password" required autocomplete="new-password"><div class="form-text">New installation: at least 10 characters with letters and numbers.</div></div>
  </div>
  <button class="btn btn-dark btn-lg mt-4" type="submit">Install / reconnect CRM</button>
</div></form>
<?php endif;
page('Install', (string)ob_get_clean());
