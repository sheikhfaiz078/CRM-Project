<?php
declare(strict_types=1);

final class TasksController extends Controller
{
    protected array $perm = ['tasks.view'];
    protected array $postOnly = ['save', 'status', 'delete'];

    public function index(): void
    {
        $tab = input_in('tab', ['mine', 'open', 'overdue', 'done', 'all'], 'mine');
        [$s, $p] = Scope::tasks('t');
        $w = '1=1' . $s;
        switch ($tab) {
            case 'mine': $w .= " AND t.assigned_to = ? AND t.status IN ('open','in_progress')"; $p[] = Auth::id(); break;
            case 'open': $w .= " AND t.status IN ('open','in_progress')"; break;
            case 'overdue': $w .= " AND t.status IN ('open','in_progress') AND t.due_at < NOW()"; break;
            case 'done': $w .= " AND t.status IN ('done','cancelled')"; break;
        }
        if (($u = input_int('assigned_to')) && Auth::can('tasks.view_all')) {
            $w .= ' AND t.assigned_to = ?';
            $p[] = $u;
        }
        if ($pr = input_in('priority', array_keys(lists('task_priority')))) {
            $w .= ' AND t.priority = ?';
            $p[] = $pr;
        }
        $from = 'FROM tasks t LEFT JOIN users u ON u.id = t.assigned_to LEFT JOIN users cb ON cb.id = t.created_by';
        $page = paginate("SELECT COUNT(*) $from WHERE $w", "SELECT t.*, u.name assignee, cb.name creator $from WHERE $w ORDER BY t.status IN ('done','cancelled'), t.due_at IS NULL, t.due_at, FIELD(t.priority,'urgent','high','medium','low')", $p, 50);
        foreach ($page['rows'] as &$r) {
            $r['related'] = self::related($r['related_type'], $r['related_id'] ? (int)$r['related_id'] : null);
        }
        $this->render('tasks/index', ['tab' => $tab, 'page' => $page, 'users' => users_list()], ['title' => 'Tasks', 'active' => 'tasks']);
    }

    /** [label, url] for the record a task is attached to. */
    public static function related(string $type, ?int $id): ?array
    {
        if ($type === 'none' || !$id) {
            return null;
        }
        return match ($type) {
            'lead' => ($r = DB::row('SELECT lead_code c, full_name n FROM leads WHERE id = ?', [$id])) ? [$r['c'] . ' · ' . $r['n'], url('leads/view', ['id' => $id])] : null,
            'customer' => ($r = DB::row('SELECT customer_code c, name n FROM customers WHERE id = ?', [$id])) ? [$r['c'] . ' · ' . $r['n'], url('customers/view', ['id' => $id])] : null,
            'quotation' => ($r = DB::row('SELECT quote_number c, bill_name n FROM quotations WHERE id = ?', [$id])) ? [$r['c'] . ' · ' . $r['n'], url('quotations/view', ['id' => $id])] : null,
            'order' => ($r = DB::row('SELECT order_number c, bill_name n FROM orders WHERE id = ?', [$id])) ? [$r['c'] . ' · ' . $r['n'], url('orders/view', ['id' => $id])] : null,
            'service' => ($r = DB::row('SELECT request_number c FROM service_requests WHERE id = ?', [$id])) ? [$r['c'], url('services/request', ['id' => $id])] : null,
            default => null,
        };
    }

    public function form(): void
    {
        Auth::require('tasks.manage');
        $task = ['related_type' => input_in('related_type', ['none', 'lead', 'customer', 'quotation', 'order', 'service'], 'none'), 'related_id' => input_int('related_id'), 'priority' => 'medium', 'assigned_to' => Auth::id()];
        if ($id = input_int('id')) {
            [$s, $p] = Scope::tasks('t');
            $task = DB::row('SELECT t.* FROM tasks t WHERE t.id = ?' . $s, array_merge([$id], $p)) ?? abort(404);
        }
        $this->modal('tasks/_form', ['task' => $task, 'related' => self::related($task['related_type'], $task['related_id'] ? (int)$task['related_id'] : null), 'users' => users_list()]);
    }

    public function save(): void
    {
        Auth::require('tasks.manage');
        $v = new Validator();
        $title = input_str('title', 200);
        $v->required('title', $title, 'Title')->failIfErrors();
        $assignee = input_int('assigned_to') ?: Auth::id();
        $data = [
            'title' => $title,
            'description' => input_str('description', 4000),
            'priority' => input_in('priority', array_keys(lists('task_priority')), 'medium'),
            'due_at' => input_datetime('due_at'),
            'assigned_to' => $assignee,
            'related_type' => input_in('related_type', ['none', 'lead', 'customer', 'quotation', 'order', 'service'], 'none'),
            'related_id' => input_int('related_id'),
        ];
        if ($id = input_int('id')) {
            [$s, $p] = Scope::tasks('t');
            $old = DB::row('SELECT t.* FROM tasks t WHERE t.id = ?' . $s, array_merge([$id], $p)) ?? abort(404);
            DB::update('tasks', $data, 'id = ?', [$id]);
            if ((int)$old['assigned_to'] !== $assignee && $assignee !== Auth::id()) {
                Notifier::send($assignee, 'task_assigned', 'Task assigned to you: ' . $title, $data['due_at'] ? 'Due ' . fdatetime($data['due_at']) : '', Notifier::link('tasks'));
            }
            json_ok('Task updated.', ['reload' => true]);
        }
        $data['created_by'] = Auth::id();
        $id = DB::insert('tasks', $data);
        if ($data['related_type'] === 'lead' && $data['related_id']) {
            log_activity((int)$data['related_id'], null, 'task', 'Task created: ' . $title . '.');
        }
        if ($assignee !== Auth::id()) {
            Notifier::send($assignee, 'task_assigned', 'Task assigned to you: ' . $title, $data['due_at'] ? 'Due ' . fdatetime($data['due_at']) : '', Notifier::link('tasks'));
        }
        json_ok('Task created.', ['reload' => true]);
    }

    public function status(): void
    {
        Auth::require('tasks.manage');
        [$s, $p] = Scope::tasks('t');
        $t = DB::row('SELECT t.* FROM tasks t WHERE t.id = ?' . $s, array_merge([$this->id()], $p)) ?? json_fail('Task not found.');
        $status = input_in('status', array_keys(lists('task_status')));
        if (!$status) {
            json_fail('Invalid status.');
        }
        DB::update('tasks', ['status' => $status, 'completed_at' => $status === 'done' ? now() : null], 'id = ?', [$t['id']]);
        json_ok($status === 'done' ? 'Task completed.' : 'Task updated.', ['reload' => true]);
    }

    public function delete(): void
    {
        Auth::require('tasks.manage');
        [$s, $p] = Scope::tasks('t');
        $t = DB::row('SELECT t.* FROM tasks t WHERE t.id = ?' . $s, array_merge([$this->id()], $p)) ?? json_fail('Task not found.');
        DB::run('DELETE FROM tasks WHERE id = ?', [$t['id']]);
        json_ok('Task deleted.', ['reload' => true]);
    }
}
