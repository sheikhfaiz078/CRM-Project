<?php
declare(strict_types=1);

/** Front controller / router: /module/action -> modules/module/controller.php :: ModuleController::action() */
final class App
{
    /** Routes reachable without signing in. */
    private const PUBLIC_ROUTES = [
        'auth' => ['login', 'forgot', 'reset'],
        'share' => ['quote'],
        'hooks' => ['meta', 'whatsapp', 'lead'],
        'qr' => ['go'],
    ];

    /** Routes that skip CSRF (third-party webhooks, verified separately). */
    private const CSRF_EXEMPT = ['hooks'];

    private const ALIASES = [
        '' => 'dashboard/index',
        'login' => 'auth/login',
        'logout' => 'auth/logout',
        'forgot-password' => 'auth/forgot',
        'reset-password' => 'auth/reset',
    ];

    public static function run(): void
    {
        if (config('force_https', true) && !is_https() && PHP_SAPI !== 'cli' && !in_array($_SERVER['HTTP_HOST'] ?? '', ['localhost', '127.0.0.1'], true) && !str_starts_with($_SERVER['HTTP_HOST'] ?? '', 'localhost:') && !str_starts_with($_SERVER['HTTP_HOST'] ?? '', '127.0.0.1:')) {
            header('Location: https://' . ($_SERVER['HTTP_HOST'] ?? '') . ($_SERVER['REQUEST_URI'] ?? '/'), true, 301);
            exit;
        }
        self::securityHeaders();
        Migrator::run();
        Auth::startSession();

        $route = self::route();
        $route = self::ALIASES[$route] ?? $route;
        // Short QR links: /q/CODE opens the public enquiry form of that QR code.
        if (preg_match('#^q/([A-Za-z0-9]{6,16})$#', $route, $m)) {
            $_GET['c'] = $m[1];
            $route = 'qr/go';
        }
        $parts = explode('/', $route);
        $module = strtolower($parts[0] ?? 'dashboard');
        $action = strtolower(str_replace('-', '_', $parts[1] ?? 'index'));
        if (!preg_match('/^[a-z][a-z0-9_]{0,40}$/', $module) || !preg_match('/^[a-z][a-z0-9_]{0,40}$/', $action)) {
            abort(404);
        }

        $isPublic = in_array($action, self::PUBLIC_ROUTES[$module] ?? [], true);
        if (is_post() && !in_array($module, self::CSRF_EXEMPT, true) && !verify_csrf()) {
            abort(419, 'Your session has expired or the form is out of date. Please reload the page and try again.');
        }
        if (!$isPublic && !Auth::check()) {
            if (is_ajax()) {
                json_response(['ok' => false, 'message' => 'Your session has ended. Please sign in again.', 'redirect' => url('login')], 401);
            }
            $next = $_SERVER['REQUEST_URI'] ?? '';
            redirect(url('login', $next && is_string($next) && str_starts_with($next, '/') ? ['next' => $next] : []));
        }

        $file = APP_ROOT . '/modules/' . $module . '/controller.php';
        if (!is_file($file)) {
            abort(404);
        }
        require_once $file;
        $class = str_replace(' ', '', ucwords(str_replace('_', ' ', $module))) . 'Controller';
        if (!class_exists($class) || !method_exists($class, $action)) {
            abort(404);
        }
        $ref = new ReflectionMethod($class, $action);
        if (!$ref->isPublic() || $ref->isStatic() || $ref->getDeclaringClass()->getName() !== $class || str_starts_with($action, '_')) {
            abort(404);
        }
        /** @var Controller $ctrl */
        $ctrl = new $class();
        $ctrl->before($action);
        $ctrl->$action();
    }

    private static function route(): string
    {
        if (isset($_GET['r']) && is_string($_GET['r'])) {
            return trim($_GET['r'], '/');
        }
        $path = (string)parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
        $base = base_path();
        if ($base !== '' && str_starts_with($path, $base)) {
            $path = substr($path, strlen($base));
        }
        $path = trim($path, '/');
        if ($path === 'index.php') {
            $path = '';
        }
        return $path;
    }

    private static function securityHeaders(): void
    {
        header('X-Frame-Options: SAMEORIGIN');
        header('X-Content-Type-Options: nosniff');
        header('Referrer-Policy: strict-origin-when-cross-origin');
        header('Permissions-Policy: camera=(), microphone=(), geolocation=()');
        if (is_https()) {
            header('Strict-Transport-Security: max-age=31536000');
        }
    }
}
