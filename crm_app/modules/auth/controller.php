<?php
declare(strict_types=1);

final class AuthController extends Controller
{
    public function login(): void
    {
        if (Auth::check()) {
            redirect(url('dashboard'));
        }
        if (is_post()) {
            $email = (string)input('email', '');
            $password = (string)($_POST['password'] ?? '');
            if ($email === '' || $password === '') {
                json_fail('Enter your email and password.', array_filter(['email' => $email === '' ? 'Email is required.' : '', 'password' => $password === '' ? 'Password is required.' : '']));
            }
            [$ok, $msg] = Auth::attempt($email, $password);
            if (!$ok) {
                json_fail($msg);
            }
            $next = (string)input('next', '');
            $dest = ($next !== '' && str_starts_with($next, '/') && !str_starts_with($next, '//')) ? $next : url('dashboard');
            if (!Auth::can('dashboard.view') && $dest === url('dashboard')) {
                $dest = url('notifications');
            }
            json_ok('Welcome back, ' . Auth::user()['name'] . '.', ['redirect' => $dest]);
        }
        $this->render('auth/login', ['next' => (string)input('next', '')], ['layout' => 'auth', 'title' => 'Sign in']);
    }

    public function logout(): void
    {
        if (!is_post()) {
            abort(405, 'Use the Sign out button to sign out.');
        }
        Auth::logout();
        flash('success', 'You have been signed out securely.');
        header('Location: ' . url('login'));
        exit;
    }

    public function forgot(): void
    {
        if (is_post()) {
            $email = strtolower((string)input('email', ''));
            $generic = 'If an active account exists for that address, a reset link has been sent. The link is valid for 60 minutes.';
            if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
                json_fail('Enter a valid email address.', ['email' => 'Enter a valid email address.']);
            }
            $recent = (int)DB::val('SELECT COUNT(*) FROM password_resets WHERE ip_address = ? AND created_at > DATE_SUB(NOW(), INTERVAL 15 MINUTE)', [client_ip()]);
            if ($recent >= 5) {
                json_fail('Too many reset requests. Please wait 15 minutes.');
            }
            $u = DB::row('SELECT id, name, email FROM users WHERE email = ? AND is_active = 1', [$email]);
            if ($u) {
                $token = Auth::createResetToken((int)$u['id']);
                $link = absolute_url('reset-password', ['token' => $token]);
                try {
                    Mailer::send($u['email'], 'Reset your CRM password', '<p>Hello ' . e($u['name']) . ',</p><p>We received a request to reset your password. Click the button below within 60 minutes:</p><p><a href="' . e($link) . '" style="display:inline-block;background:#292720;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Reset password</a></p><p>If you did not request this, you can ignore this e-mail.</p>');
                } catch (Throwable $e) {
                    app_log('error', 'Password reset e-mail failed for user ' . $u['id'] . ': ' . $e->getMessage());
                }
                audit('password_reset_request', 'user', (int)$u['id']);
            }
            json_ok($generic, ['reset' => true]);
        }
        $this->render('auth/forgot', [], ['layout' => 'auth', 'title' => 'Forgot password']);
    }

    public function reset(): void
    {
        $token = (string)input('token', '');
        $row = Auth::findResetToken($token);
        if (is_post()) {
            if (!$row) {
                json_fail('This reset link is invalid or has expired. Please request a new one.');
            }
            $pw = (string)($_POST['password'] ?? '');
            $pw2 = (string)($_POST['password_confirmation'] ?? '');
            if ($problem = Auth::passwordProblems($pw)) {
                json_fail($problem, ['password' => $problem]);
            }
            if ($pw !== $pw2) {
                json_fail('Passwords do not match.', ['password_confirmation' => 'Passwords do not match.']);
            }
            DB::tx(function () use ($row, $pw) {
                DB::run('UPDATE users SET password_hash = ?, password_changed_at = NOW(), failed_attempts = 0, locked_until = NULL WHERE id = ?', [password_hash($pw, PASSWORD_DEFAULT), $row['user_id']]);
                DB::run('UPDATE password_resets SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL', [$row['user_id']]);
            });
            audit('password_reset', 'user', (int)$row['user_id']);
            flash('success', 'Your password has been reset. Please sign in.');
            json_ok('', ['redirect' => url('login')]);
        }
        $this->render('auth/reset', ['token' => $token, 'valid' => (bool)$row], ['layout' => 'auth', 'title' => 'Reset password']);
    }
}
