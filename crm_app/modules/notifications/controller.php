<?php
declare(strict_types=1);

final class NotificationsController extends Controller
{
    protected array $postOnly = ['read', 'read_all', 'preferences_save'];

    private const ICONS = [
        'lead_assigned' => 'fa-solid fa-user-plus', 'lead_reassigned' => 'fa-solid fa-user-tag', 'followup_due' => 'fa-regular fa-calendar',
        'followup_overdue' => 'fa-solid fa-clock-rotate-left', 'quotation_new' => 'fa-solid fa-file-invoice', 'quotation_approval' => 'fa-solid fa-stamp',
        'quotation_approved' => 'fa-solid fa-circle-check', 'order_confirmed' => 'fa-solid fa-box', 'payment_received' => 'fa-solid fa-indian-rupee-sign',
        'payment_overdue' => 'fa-solid fa-triangle-exclamation', 'low_inventory' => 'fa-solid fa-warehouse', 'service_request' => 'fa-solid fa-screwdriver-wrench',
        'task_assigned' => 'fa-solid fa-list-check',
    ];

    public function index(): void
    {
        $w = 'user_id = ?';
        $p = [Auth::id()];
        if (input('filter') === 'unread') {
            $w .= ' AND is_read = 0';
        }
        $page = paginate("SELECT COUNT(*) FROM notifications WHERE $w", "SELECT * FROM notifications WHERE $w ORDER BY id DESC", $p, 30);
        $this->render('notifications/index', ['page' => $page, 'icons' => self::ICONS], ['title' => 'Notifications', 'active' => 'notifications']);
    }

    public function latest(): void
    {
        $rows = DB::all('SELECT * FROM notifications WHERE user_id = ? ORDER BY is_read, id DESC LIMIT 12', [Auth::id()]);
        $items = array_map(fn($n) => [
            'id' => (int)$n['id'], 'title' => $n['title'], 'message' => $n['message'], 'is_read' => (bool)$n['is_read'],
            'url' => $n['link'] ? base_path() . $n['link'] : url('notifications'), 'icon' => self::ICONS[$n['type']] ?? 'fa-regular fa-bell', 'ago' => time_ago($n['created_at']),
        ], $rows);
        json_response(['ok' => true, 'items' => $items, 'unread' => (int)DB::val('SELECT COUNT(*) FROM notifications WHERE user_id = ? AND is_read = 0', [Auth::id()])]);
    }

    public function count(): void
    {
        json_response(['ok' => true, 'unread' => (int)DB::val('SELECT COUNT(*) FROM notifications WHERE user_id = ? AND is_read = 0', [Auth::id()])]);
    }

    public function read(): void
    {
        DB::run('UPDATE notifications SET is_read = 1, read_at = NOW() WHERE id = ? AND user_id = ?', [input_int('id'), Auth::id()]);
        json_ok();
    }

    public function read_all(): void
    {
        DB::run('UPDATE notifications SET is_read = 1, read_at = NOW() WHERE user_id = ? AND is_read = 0', [Auth::id()]);
        json_ok('All notifications marked as read.', ['reload' => (bool)input('reload')]);
    }

    public function preferences(): void
    {
        $prefs = [];
        foreach (DB::all('SELECT * FROM notification_preferences WHERE user_id = ?', [Auth::id()]) as $r) {
            $prefs[$r['type']] = $r;
        }
        $this->render('notifications/preferences', ['prefs' => $prefs], ['title' => 'Notification preferences', 'active' => 'notifications']);
    }

    public function preferences_save(): void
    {
        $inApp = (array)($_POST['in_app'] ?? []);
        $email = (array)($_POST['email'] ?? []);
        foreach (array_keys(lists('notification_types')) as $type) {
            DB::run('INSERT INTO notification_preferences (user_id, type, in_app, email) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE in_app = VALUES(in_app), email = VALUES(email)',
                [Auth::id(), $type, isset($inApp[$type]) ? 1 : 0, isset($email[$type]) ? 1 : 0]);
        }
        json_ok('Preferences saved.');
    }
}
