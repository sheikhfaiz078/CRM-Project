<?php
declare(strict_types=1);

final class Auth
{
    private static ?array $user = null;
    private static array $perms = [];

    private const MAX_USER_FAILS = 5;       // failed attempts before temporary lock
    private const LOCK_MINUTES = 15;
    private const MAX_IP_FAILS = 20;        // failed attempts per IP in window

    public static function startSession(): void
    {
        if (session_status() === PHP_SESSION_ACTIVE) {
            return;
        }
        $secure = is_https();
        ini_set('session.use_strict_mode', '1');
        ini_set('session.use_only_cookies', '1');
        ini_set('session.cookie_httponly', '1');
        ini_set('session.gc_maxlifetime', '28800');
        $sessDir = STORAGE_PATH . '/sessions';
        if (is_dir($sessDir) && is_writable($sessDir)) {
            session_save_path($sessDir);
        }
        session_name((string)config('session_name', 'gymcrm_sid'));
        session_set_cookie_params([
            'lifetime' => 0,
            'path' => base_path() . '/',
            'secure' => $secure,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
        session_start();
        self::load();
    }

    private static function load(): void
    {
        $uid = $_SESSION['uid'] ?? null;
        if (!$uid) {
            return;
        }
        $timeout = max(10, (int)setting('session_timeout_min', '120')) * 60;
        $fp = hash('sha256', user_agent());
        if (($_SESSION['fp'] ?? '') !== $fp || (time() - (int)($_SESSION['last_seen'] ?? 0)) > $timeout) {
            self::destroy();
            return;
        }
        $u = DB::row('SELECT u.*, r.slug AS role_slug, r.name AS role_name FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?', [$uid]);
        if (!$u || !(int)$u['is_active']) {
            self::destroy();
            return;
        }
        unset($u['password_hash']);
        self::$user = $u;
        self::$perms = array_flip(DB::col('SELECT p.slug FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ?', [$u['role_id']]));
        $_SESSION['last_seen'] = time();
    }

    /** @return array{0:bool,1:string} */
    public static function attempt(string $email, string $password): array
    {
        $email = strtolower(trim($email));
        $ip = client_ip();
        $since = date('Y-m-d H:i:s', time() - self::LOCK_MINUTES * 60);

        $ipFails = (int)DB::val('SELECT COUNT(*) FROM login_history WHERE ip_address = ? AND success = 0 AND created_at > ?', [$ip, $since]);
        if ($ipFails >= self::MAX_IP_FAILS) {
            self::history(null, $email, false, 'ip_rate_limited');
            return [false, 'Too many failed attempts from your network. Please wait ' . self::LOCK_MINUTES . ' minutes and try again.'];
        }

        $u = DB::row('SELECT * FROM users WHERE email = ?', [$email]);
        if (!$u) {
            password_verify($password, password_hash('timing-equaliser', PASSWORD_DEFAULT));
            self::history(null, $email, false, 'unknown_user');
            return [false, 'Incorrect email or password.'];
        }
        if ($u['locked_until'] && strtotime($u['locked_until']) > time()) {
            self::history((int)$u['id'], $email, false, 'locked');
            $mins = (int)ceil((strtotime($u['locked_until']) - time()) / 60);
            return [false, 'This account is temporarily locked after repeated failed sign-ins. Try again in ' . $mins . ' minute' . ($mins > 1 ? 's' : '') . ' or reset your password.'];
        }
        if (!password_verify($password, $u['password_hash'])) {
            $fails = (int)$u['failed_attempts'] + 1;
            if ($fails >= self::MAX_USER_FAILS) {
                DB::run('UPDATE users SET failed_attempts = 0, locked_until = ? WHERE id = ?', [date('Y-m-d H:i:s', time() + self::LOCK_MINUTES * 60), $u['id']]);
                self::history((int)$u['id'], $email, false, 'bad_password_locked');
                return [false, 'Too many failed attempts. The account is locked for ' . self::LOCK_MINUTES . ' minutes.'];
            }
            DB::run('UPDATE users SET failed_attempts = ? WHERE id = ?', [$fails, $u['id']]);
            self::history((int)$u['id'], $email, false, 'bad_password');
            return [false, 'Incorrect email or password.'];
        }
        if (!(int)$u['is_active']) {
            self::history((int)$u['id'], $email, false, 'inactive');
            return [false, 'Your account has been deactivated. Please contact your administrator.'];
        }
        if (password_needs_rehash($u['password_hash'], PASSWORD_DEFAULT)) {
            DB::run('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash($password, PASSWORD_DEFAULT), $u['id']]);
        }
        self::login($u);
        self::history((int)$u['id'], $email, true, 'ok');
        return [true, ''];
    }

    public static function login(array $u): void
    {
        session_regenerate_id(true);
        $_SESSION = [];
        $_SESSION['uid'] = (int)$u['id'];
        $_SESSION['fp'] = hash('sha256', user_agent());
        $_SESSION['last_seen'] = time();
        $_SESSION['login_at'] = time();
        DB::run('UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = NOW(), last_login_ip = ? WHERE id = ?', [client_ip(), $u['id']]);
        self::load();
    }

    private static function history(?int $uid, string $email, bool $ok, string $reason): void
    {
        DB::insert('login_history', [
            'user_id' => $uid,
            'email' => mb_substr($email, 0, 150),
            'ip_address' => client_ip(),
            'user_agent' => user_agent(),
            'success' => $ok ? 1 : 0,
            'reason' => $reason,
        ]);
    }

    public static function logout(): void
    {
        if (self::$user) {
            audit('logout', 'user', (int)self::$user['id']);
        }
        self::destroy();
    }

    private static function destroy(): void
    {
        self::$user = null;
        self::$perms = [];
        $_SESSION = [];
        if (ini_get('session.use_cookies')) {
            $p = session_get_cookie_params();
            setcookie(session_name(), '', ['expires' => time() - 42000, 'path' => $p['path'], 'secure' => $p['secure'], 'httponly' => true, 'samesite' => 'Lax']);
        }
        if (session_status() === PHP_SESSION_ACTIVE) {
            session_destroy();
            session_start();
            session_regenerate_id(true);
        }
    }

    /** Command line only (cron jobs, tests): run as this user, or as the system when null. */
    public static function cliAs(?int $userId): void
    {
        if (PHP_SAPI !== 'cli') {
            throw new LogicException('Auth::cliAs is only available on the command line.');
        }
        self::$user = null;
        self::$perms = [];
        if ($userId) {
            $u = DB::row('SELECT u.*, r.slug AS role_slug, r.name AS role_name FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?', [$userId]);
            if ($u) {
                unset($u['password_hash']);
                self::$user = $u;
                self::$perms = array_flip(DB::col('SELECT p.slug FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ?', [$u['role_id']]));
            }
        }
        Scope::reset();
    }

    public static function check(): bool
    {
        return self::$user !== null;
    }

    public static function user(): ?array
    {
        return self::$user;
    }

    public static function id(): ?int
    {
        return self::$user ? (int)self::$user['id'] : null;
    }

    public static function role(): string
    {
        return self::$user['role_slug'] ?? '';
    }

    public static function isSuperAdmin(): bool
    {
        return self::role() === 'super_admin';
    }

    public static function can(string $perm): bool
    {
        if (!self::$user) {
            return false;
        }
        return self::isSuperAdmin() || isset(self::$perms[$perm]);
    }

    public static function canAny(string ...$perms): bool
    {
        foreach ($perms as $p) {
            if (self::can($p)) {
                return true;
            }
        }
        return false;
    }

    public static function require(string ...$perms): void
    {
        if (!self::canAny(...$perms)) {
            abort(403);
        }
    }

    /** Used by CLI scripts (cron) that act without a session. */
    public static function actAsSystem(): void
    {
        self::$user = null;
    }

    // -----------------------------------------------------------------
    // Password reset
    // -----------------------------------------------------------------
    public static function createResetToken(int $userId): string
    {
        $token = bin2hex(random_bytes(32));
        DB::run('UPDATE password_resets SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL', [$userId]);
        DB::insert('password_resets', [
            'user_id' => $userId,
            'token_hash' => hash('sha256', $token),
            'expires_at' => date('Y-m-d H:i:s', time() + 3600),
            'ip_address' => client_ip(),
        ]);
        return $token;
    }

    public static function findResetToken(string $token): ?array
    {
        if (!preg_match('/^[a-f0-9]{64}$/', $token)) {
            return null;
        }
        return DB::row('SELECT * FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW()', [hash('sha256', $token)]);
    }

    public static function passwordProblems(string $pw): ?string
    {
        if (strlen($pw) < 8) {
            return 'Password must be at least 8 characters.';
        }
        if (!preg_match('/[A-Za-z]/', $pw) || !preg_match('/\d/', $pw)) {
            return 'Password must contain both letters and numbers.';
        }
        return null;
    }
}
