<?php
declare(strict_types=1);

/** In-app notifications (with optional e-mail copy) honouring user preferences. */
final class Notifier
{
    /** @param int|int[] $userIds */
    public static function send(int|array $userIds, string $type, string $title, string $message = '', string $link = '', ?string $dedupeKey = null): void
    {
        $ids = array_values(array_unique(array_filter(array_map('intval', (array)$userIds))));
        if (!$ids) {
            return;
        }
        $p = [];
        $prefs = [];
        foreach (DB::all('SELECT user_id, in_app, email FROM notification_preferences WHERE type = ? AND user_id IN (' . DB::in($ids, $p) . ')', array_merge([$type], $p)) as $r) {
            $prefs[(int)$r['user_id']] = $r;
        }
        foreach ($ids as $uid) {
            $pref = $prefs[$uid] ?? ['in_app' => 1, 'email' => 0];
            if ((int)$pref['in_app']) {
                DB::run(
                    'INSERT IGNORE INTO notifications (user_id, type, title, message, link, dedupe_key) VALUES (?, ?, ?, ?, ?, ?)',
                    [$uid, $type, mb_substr($title, 0, 150), mb_substr($message, 0, 500), mb_substr($link, 0, 255), $dedupeKey]
                );
            }
            if ((int)$pref['email']) {
                $email = DB::val('SELECT email FROM users WHERE id = ? AND is_active = 1', [$uid]);
                if ($email) {
                    $href = $link ? rtrim((string)config('app_url', ''), '/') . $link : '';
                    try {
                        Mailer::send((string)$email, $title, '<p>' . e($message) . '</p>' . ($href ? '<p><a href="' . e($href) . '">Open in CRM</a></p>' : ''));
                    } catch (Throwable $e) {
                        app_log('warning', 'Notification e-mail failed: ' . $e->getMessage());
                    }
                }
            }
        }
    }

    /** Active users whose role grants $perm (super admins always included). */
    public static function usersWith(string $perm): array
    {
        return array_map('intval', DB::col(
            "SELECT DISTINCT u.id FROM users u JOIN roles r ON r.id = u.role_id
             LEFT JOIN role_permissions rp ON rp.role_id = u.role_id
             LEFT JOIN permissions p ON p.id = rp.permission_id
             WHERE u.is_active = 1 AND (r.slug = 'super_admin' OR p.slug = ?)",
            [$perm]
        ));
    }

    /** Relative link stored in notifications (works from any base path). */
    public static function link(string $route, array $q = []): string
    {
        $path = url($route, $q);
        $base = base_path();
        return $base !== '' && str_starts_with($path, $base) ? substr($path, strlen($base)) : $path;
    }
}
