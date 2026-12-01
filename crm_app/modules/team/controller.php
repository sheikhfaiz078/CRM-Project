<?php
declare(strict_types=1);

final class TeamController extends Controller
{
    protected array $perm = ['team.view', 'users.manage'];
    protected array $postOnly = ['save', 'toggle', 'password'];

    private function range(): array
    {
        require_once APP_ROOT . '/modules/dashboard/controller.php';
        return DashboardController::range();
    }

    public function index(): void
    {
        [$from, $to, $key] = $this->range();
        $w = '1=1';
        $p = [];
        if (input('show') !== 'all') {
            $w .= ' AND u.is_active = 1';
        }
        if ($r = input_int('role_id')) {
            $w .= ' AND u.role_id = ?';
            $p[] = $r;
        }
        if (!Auth::can('team.performance') && !Auth::can('users.manage')) {
            $w .= ' AND u.id = ?';
            $p[] = Auth::id();
        } elseif (!Auth::can('users.manage') && !Auth::can('leads.view_all')) {
            $w .= ' AND u.id IN (' . DB::in(Scope::team(), $p) . ')';   // managers and team leaders: their own team
        }
        $users = DB::all("SELECT u.*, r.name role_name, r.slug role_slug, m.name manager FROM users u JOIN roles r ON r.id = u.role_id LEFT JOIN users m ON m.id = u.reports_to WHERE $w ORDER BY u.is_active DESC, r.id, u.name", $p);
        $stats = TeamStats::forUsers(array_map(fn($u) => (int)$u['id'], $users), $from, $to);
        $this->render('team/index', ['users' => $users, 'stats' => $stats, 'from' => $from, 'to' => $to, 'key' => $key, 'roles' => DB::pairs('SELECT id, name FROM roles ORDER BY id')], ['title' => 'Sales Team', 'active' => 'team']);
    }

    public function performance(): void
    {
        Auth::require('team.performance');
        [$from, $to, $key] = $this->range();
        $p = [];
        $team = Auth::can('leads.view_all') ? '' : ' AND u.id IN (' . DB::in(Scope::team(), $p) . ')';
        $users = DB::all("SELECT u.id, u.name FROM users u JOIN roles r ON r.id = u.role_id WHERE u.is_active = 1 AND r.slug IN ('sales_executive','team_leader','sales_manager')$team ORDER BY u.name", $p);
        $stats = TeamStats::forUsers(array_map(fn($u) => (int)$u['id'], $users), $from, $to);
        $this->render('team/performance', ['users' => $users, 'stats' => $stats, 'from' => $from, 'to' => $to, 'key' => $key], ['title' => 'Team performance', 'active' => 'team', 'charts' => true]);
    }

    public function view(): void
    {
        $u = DB::row('SELECT u.*, r.name role_name, m.name manager FROM users u JOIN roles r ON r.id = u.role_id LEFT JOIN users m ON m.id = u.reports_to WHERE u.id = ?', [$this->id()]) ?? abort(404);
        if ((int)$u['id'] !== Auth::id()) {
            Auth::require('team.performance', 'users.manage');
            if (!Auth::can('users.manage') && !Scope::inMyTeam((int)$u['id'])) {
                abort(404, 'This person is not in your team.');
            }
        }
        [$from, $to, $key] = $this->range();
        $this->render('team/view', [
            'u' => $u, 'from' => $from, 'to' => $to, 'key' => $key,
            'stats' => TeamStats::forUsers([(int)$u['id']], $from, $to)[(int)$u['id']],
            'activity' => DB::all('SELECT a.*, l.full_name lead_name FROM lead_activities a LEFT JOIN leads l ON l.id = a.lead_id WHERE a.user_id = ? ORDER BY a.id DESC LIMIT 30', [$u['id']]),
            'logins' => Auth::can('audit.view') || Auth::can('users.manage') ? DB::all('SELECT * FROM login_history WHERE user_id = ? ORDER BY id DESC LIMIT 20', [$u['id']]) : [],
            'team' => DB::all('SELECT id, name, designation FROM users WHERE reports_to = ? AND is_active = 1 ORDER BY name', [$u['id']]),
        ], ['title' => $u['name'], 'active' => 'team']);
    }

    // ---------------------------------------------------------- user admin
    public function form(): void
    {
        Auth::require('users.manage');
        $u = ($id = input_int('id')) ? (DB::row('SELECT * FROM users WHERE id = ?', [$id]) ?? abort(404)) : ['is_active' => 1, 'joining_date' => today(), 'role_id' => 4];
        $roles = DB::pairs('SELECT id, name FROM roles ORDER BY id');
        if (!Auth::isSuperAdmin()) {
            unset($roles[1]);
        }
        $this->modal('team/_form', ['u' => $u, 'roles' => $roles, 'managers' => DB::pairs("SELECT u.id, u.name FROM users u JOIN roles r ON r.id = u.role_id WHERE u.is_active = 1 AND r.slug IN ('super_admin','admin','sales_manager','team_leader','operations_manager','accounts_manager') ORDER BY u.name")]);
    }

    public function save(): void
    {
        Auth::require('users.manage');
        $id = input_int('id');
        $old = $id ? (DB::row('SELECT * FROM users WHERE id = ?', [$id]) ?? json_fail('User not found.')) : null;
        $superRole = (int)DB::val("SELECT id FROM roles WHERE slug = 'super_admin'");
        $v = new Validator();
        $d = [
            'name' => input_str('name', 120), 'email' => ($e = input_str('email', 150)) ? strtolower($e) : null, 'phone' => input_str('phone', 20),
            'role_id' => input_int('role_id'), 'designation' => input_str('designation', 80), 'department' => input_str('department', 80), 'territory' => input_str('territory', 200),
            'joining_date' => input_date('joining_date'), 'reports_to' => input_int('reports_to'), 'in_round_robin' => input('in_round_robin') ? 1 : 0,
            'is_active' => input('is_active') ? 1 : 0,
        ];
        $v->required('name', $d['name'], 'Name')->required('email', $d['email'], 'Email')->email('email', $d['email'])->required('role_id', $d['role_id'], 'Role')->mobile('phone', $d['phone'], 'Phone');
        if ($d['role_id'] && !DB::val('SELECT 1 FROM roles WHERE id = ?', [$d['role_id']])) {
            $v->add('role_id', 'Invalid role.');
        }
        if (!Auth::isSuperAdmin() && ((int)$d['role_id'] === $superRole || ($old && (int)$old['role_id'] === $superRole))) {
            json_fail('Only a Super Admin can create or edit Super Admin accounts.');
        }
        if ($d['email'] && DB::val('SELECT id FROM users WHERE email = ?' . ($id ? ' AND id <> ?' : ''), $id ? [$d['email'], $id] : [$d['email']])) {
            $v->add('email', 'Another user already uses this email.');
        }
        if ($id && $d['reports_to'] === $id) {
            $v->add('reports_to', 'A user cannot report to themselves.');
        } elseif ($id && $d['reports_to'] && in_array((int)$d['reports_to'], Scope::team($id), true)) {
            $v->add('reports_to', 'This person already reports to this user (directly or through someone else).');
        }
        $pw = (string)($_POST['password'] ?? '');
        if (!$id || $pw !== '') {
            if ($problem = Auth::passwordProblems($pw)) {
                $v->add('password', $problem);
            }
        }
        if ($id === Auth::id() && !$d['is_active']) {
            $v->add('is_active', 'You cannot deactivate your own account.');
        }
        $v->failIfErrors();
        if ($old && (int)$old['role_id'] === $superRole && ((int)$d['role_id'] !== $superRole || !$d['is_active'])) {
            if ((int)DB::val('SELECT COUNT(*) FROM users WHERE role_id = ? AND is_active = 1 AND id <> ?', [$superRole, $id]) === 0) {
                json_fail('At least one active Super Admin must remain.');
            }
        }
        if ($id) {
            if ($pw !== '') {
                $d['password_hash'] = password_hash($pw, PASSWORD_DEFAULT);
                $d['password_changed_at'] = now();
            }
            [$o, $n] = diff_values($old, array_diff_key($d, ['password_hash' => 1]));
            DB::update('users', $d, 'id = ?', [$id]);
            audit('update', 'user', $id, $o, $n + ($pw !== '' ? ['password' => 'changed'] : []));
        } else {
            $d['employee_code'] = Numbering::next('employee');
            $d['password_hash'] = password_hash($pw, PASSWORD_DEFAULT);
            $d['password_changed_at'] = now();
            $d['created_by'] = Auth::id();
            $id = DB::insert('users', $d);
            audit('create', 'user', $id, null, ['name' => $d['name'], 'email' => $d['email'], 'role_id' => $d['role_id']]);
        }
        json_ok('User saved.', ['reload' => true]);
    }

    public function toggle(): void
    {
        Auth::require('users.manage');
        $u = DB::row('SELECT * FROM users WHERE id = ?', [$this->id()]) ?? json_fail('User not found.');
        if ((int)$u['id'] === Auth::id()) {
            json_fail('You cannot deactivate your own account.');
        }
        if ($u['role_id'] == DB::val("SELECT id FROM roles WHERE slug = 'super_admin'") && !Auth::isSuperAdmin()) {
            json_fail('Only a Super Admin can change a Super Admin account.');
        }
        $new = (int)$u['is_active'] ? 0 : 1;
        DB::update('users', ['is_active' => $new, 'in_round_robin' => $new ? $u['in_round_robin'] : 0], 'id = ?', [$u['id']]);
        audit($new ? 'activate' : 'deactivate', 'user', (int)$u['id']);
        $msg = $new ? 'User activated.' : 'User deactivated. They can no longer sign in.';
        if (!$new) {
            $open = (int)DB::val("SELECT COUNT(*) FROM leads l JOIN lead_statuses s ON s.id = l.status_id WHERE l.assigned_to = ? AND s.is_won = 0 AND s.is_lost = 0 AND l.deleted_at IS NULL", [$u['id']]);
            if ($open) {
                $msg .= ' ' . $open . ' open lead(s) are still assigned to them – reassign them from Leads (filter by assignee).';
            }
        }
        json_ok($msg, ['reload' => true]);
    }
}
