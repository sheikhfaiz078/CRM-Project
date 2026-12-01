<?php
/**
 * GymSales CRM bootstrap.
 * This folder (crm_app) must live OUTSIDE public_html wherever possible.
 */
declare(strict_types=1);

define('APP_ROOT', __DIR__);
define('STORAGE_PATH', APP_ROOT . '/storage');
define('APP_VERSION', '1.2.0');
if (!defined('PUBLIC_ROOT')) {
    define('PUBLIC_ROOT', '');
}

$cfgFile = APP_ROOT . '/config/config.php';
if (!is_file($cfgFile)) {
    if (PHP_SAPI === 'cli') {
        fwrite(STDERR, "CRM is not installed: crm_app/config/config.php is missing.\n");
        exit(1);
    }
    // Send people to the installer only when it is really there; otherwise explain (never a redirect loop).
    $path = (string)parse_url((string)($_SERVER['REQUEST_URI'] ?? ''), PHP_URL_PATH);
    if (PUBLIC_ROOT !== '' && is_file(PUBLIC_ROOT . '/install.php') && basename($path) !== 'install.php') {
        header('Location: ' . rtrim(str_replace('\\', '/', dirname((string)($_SERVER['SCRIPT_NAME'] ?? '/'))), '/') . '/install.php');
        exit;
    }
    http_response_code(503);
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-store');
    echo '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>CRM settings file missing</title>'
        . '<body style="font-family:system-ui,sans-serif;background:#F8F5EF;color:#292720;padding:40px 16px;margin:0">'
        . '<div style="max-width:620px;margin:auto;background:#fff;border:1px solid #E9E1D5;border-radius:14px;padding:28px">'
        . '<h2 style="margin-top:0">The CRM cannot find its settings file</h2>'
        . '<p><code>crm_app/config/config.php</code> is missing on the server, so the CRM cannot connect to its database. <strong>Your data in the database is safe.</strong></p>'
        . '<p><strong>To fix it:</strong></p><ol style="line-height:1.6">'
        . '<li>Upload <code>install.php</code> into the <code>public_html</code> folder (it is in the complete package ZIP).</li>'
        . '<li>Open <code>/install.php</code> on this site.</li>'
        . '<li>Enter your database details and, in step 4, the e-mail and password you already log in with. The installer reconnects without changing any data.</li></ol>'
        . '<p style="color:#68645B">Or restore <code>crm_app/config/config.php</code> from a backup copy.</p></div></body>';
    exit;
}
$GLOBALS['__config'] = require $cfgFile;

date_default_timezone_set($GLOBALS['__config']['timezone'] ?? 'Asia/Kolkata');
mb_internal_encoding('UTF-8');

error_reporting(E_ALL);
ini_set('display_errors', !empty($GLOBALS['__config']['debug']) ? '1' : '0');
ini_set('log_errors', '1');
ini_set('error_log', STORAGE_PATH . '/logs/php-error.log');

require APP_ROOT . '/core/DB.php';
require APP_ROOT . '/core/helpers.php';
require APP_ROOT . '/core/lists.php';
require APP_ROOT . '/core/Auth.php';
require APP_ROOT . '/core/Controller.php';
require APP_ROOT . '/core/App.php';

spl_autoload_register(static function (string $class): void {
    $file = APP_ROOT . '/services/' . $class . '.php';
    if (is_file($file)) {
        require $file;
    }
});

set_error_handler(static function (int $no, string $str, string $file, int $line): bool {
    if (!(error_reporting() & $no)) {
        return false;
    }
    throw new ErrorException($str, 0, $no, $file, $line);
});

set_exception_handler(static function (Throwable $e): void {
    $ref = substr(bin2hex(random_bytes(4)), 0, 8);
    app_log('error', '[' . $ref . '] ' . get_class($e) . ': ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine() . "\n" . $e->getTraceAsString());
    if (PHP_SAPI === 'cli') {
        fwrite(STDERR, 'Error ' . $ref . ': ' . $e->getMessage() . "\n");
        exit(1);
    }
    $debug = !empty($GLOBALS['__config']['debug']);
    $msg = $debug ? $e->getMessage() : 'Something went wrong. Please try again or contact your administrator (ref ' . $ref . ').';
    if (!headers_sent()) {
        http_response_code(500);
    }
    if (is_ajax()) {
        if (!headers_sent()) {
            header('Content-Type: application/json; charset=utf-8');
        }
        echo json_encode(['ok' => false, 'message' => $msg]);
        exit;
    }
    echo '<!doctype html><meta charset="utf-8"><title>Error</title><body style="font-family:system-ui;background:#F8F5EF;color:#292720;padding:48px">'
        . '<div style="max-width:560px;margin:auto;background:#fff;border:1px solid #E9E1D5;border-radius:14px;padding:32px">'
        . '<h2 style="margin-top:0">Something went wrong</h2><p style="color:#68645B">' . htmlspecialchars($msg, ENT_QUOTES, 'UTF-8') . '</p>'
        . '<a href="javascript:history.back()" style="color:#8a6d45">Go back</a></div></body>';
    exit;
});
