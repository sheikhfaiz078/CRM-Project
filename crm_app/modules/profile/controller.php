<?php
declare(strict_types=1);

final class ProfileController extends Controller
{
    protected array $postOnly = ['save', 'password'];

    public function index(): void
    {
        $u = DB::row('SELECT u.*, r.name role_name FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?', [Auth::id()]);
        $logins = DB::all('SELECT * FROM login_history WHERE user_id = ? ORDER BY id DESC LIMIT 10', [Auth::id()]);
        $perms = Auth::isSuperAdmin() ? ['All permissions'] : DB::col('SELECT p.label FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ? ORDER BY p.sort_order', [$u['role_id']]);
        $this->render('profile/index', ['u' => $u, 'logins' => $logins, 'perms' => $perms], ['title' => 'My profile', 'active' => '']);
    }

    public function save(): void
    {
        $v = new Validator();
        $name = input_str('name', 120);
        $phone = input_str('phone', 20);
        $v->required('name', $name, 'Name')->mobile('phone', $phone, 'Phone')->failIfErrors();
        DB::update('users', ['name' => $name, 'phone' => $phone], 'id = ?', [Auth::id()]);
        json_ok('Profile updated.', ['reload' => true]);
    }

    public function password(): void
    {
        $current = (string)($_POST['current_password'] ?? '');
        $new = (string)($_POST['new_password'] ?? '');
        $hash = (string)DB::val('SELECT password_hash FROM users WHERE id = ?', [Auth::id()]);
        if (!password_verify($current, $hash)) {
            json_fail('Your current password is incorrect.', ['current_password' => 'Incorrect password.']);
        }
        if ($problem = Auth::passwordProblems($new)) {
            json_fail($problem, ['new_password' => $problem]);
        }
        if ($new !== (string)($_POST['new_password_confirmation'] ?? '')) {
            json_fail('The new passwords do not match.', ['new_password_confirmation' => 'Does not match.']);
        }
        if (password_verify($new, $hash)) {
            json_fail('Choose a password different from the current one.', ['new_password' => 'Same as current.']);
        }
        DB::update('users', ['password_hash' => password_hash($new, PASSWORD_DEFAULT), 'password_changed_at' => now()], 'id = ?', [Auth::id()]);
        session_regenerate_id(true);
        audit('password_change', 'user', Auth::id());
        json_ok('Password changed.', ['reload' => true]);
    }
}
