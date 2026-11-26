<?php
declare(strict_types=1);

/** Employee performance computed from real activity data (one grouped query per metric). */
final class TeamStats
{
    public const METRICS = [
        'assigned' => 'Leads assigned', 'contacted' => 'Leads contacted', 'calls' => 'Calls attempted', 'interested' => 'Interested leads',
        'quotations' => 'Quotations generated', 'orders' => 'Orders confirmed', 'revenue' => 'Revenue generated', 'conversion' => 'Conversion %',
        'pending_fu' => 'Pending follow-ups', 'overdue_fu' => 'Overdue follow-ups', 'lost' => 'Lost leads',
    ];

    /** @return array<int, array<string, float|int>> keyed by user id */
    public static function forUsers(array $userIds, string $from, string $to): array
    {
        $out = [];
        if (!$userIds) {
            return $out;
        }
        foreach ($userIds as $u) {
            $out[(int)$u] = array_fill_keys(array_keys(self::METRICS), 0);
        }
        $r = [$from . ' 00:00:00', $to . ' 23:59:59'];
        $merge = static function (string $metric, array $pairs) use (&$out): void {
            foreach ($pairs as $uid => $v) {
                if (isset($out[(int)$uid])) {
                    $out[(int)$uid][$metric] = is_numeric($v) ? $v + 0 : 0;
                }
            }
        };
        $p = [];
        $in = DB::in($userIds, $p);
        $merge('assigned', DB::pairs("SELECT assigned_to, COUNT(*) FROM leads WHERE deleted_at IS NULL AND assigned_to IN ($in) AND created_at BETWEEN ? AND ? GROUP BY assigned_to", array_merge($p, $r)));
        $merge('contacted', DB::pairs("SELECT user_id, COUNT(DISTINCT lead_id) FROM lead_activities WHERE user_id IN ($in) AND lead_id IS NOT NULL AND activity_type IN ('call','whatsapp','email','status_change','note') AND created_at BETWEEN ? AND ? GROUP BY user_id", array_merge($p, $r)));
        $merge('calls', DB::pairs("SELECT user_id, COUNT(*) FROM lead_activities WHERE user_id IN ($in) AND activity_type = 'call' AND created_at BETWEEN ? AND ? GROUP BY user_id", array_merge($p, $r)));
        $merge('interested', DB::pairs("SELECT a.user_id, COUNT(DISTINCT a.lead_id) FROM lead_activities a JOIN lead_statuses s ON s.id = a.new_status_id AND s.slug = 'interested' WHERE a.user_id IN ($in) AND a.activity_type = 'status_change' AND a.created_at BETWEEN ? AND ? GROUP BY a.user_id", array_merge($p, $r)));
        $merge('quotations', DB::pairs("SELECT created_by, COUNT(*) FROM quotations WHERE deleted_at IS NULL AND created_by IN ($in) AND quote_date BETWEEN ? AND ? GROUP BY created_by", array_merge($p, [$from, $to])));
        $merge('orders', DB::pairs("SELECT assigned_to, COUNT(*) FROM orders WHERE status <> 'cancelled' AND assigned_to IN ($in) AND order_date BETWEEN ? AND ? GROUP BY assigned_to", array_merge($p, [$from, $to])));
        $merge('revenue', DB::pairs("SELECT assigned_to, SUM(grand_total) FROM orders WHERE status <> 'cancelled' AND assigned_to IN ($in) AND order_date BETWEEN ? AND ? GROUP BY assigned_to", array_merge($p, [$from, $to])));
        $merge('pending_fu', DB::pairs("SELECT assigned_to, COUNT(*) FROM followups WHERE status = 'pending' AND scheduled_at >= NOW() AND assigned_to IN ($in) GROUP BY assigned_to", $p));
        $merge('overdue_fu', DB::pairs("SELECT assigned_to, COUNT(*) FROM followups WHERE status = 'pending' AND scheduled_at < NOW() AND assigned_to IN ($in) GROUP BY assigned_to", $p));
        $merge('lost', DB::pairs("SELECT l.assigned_to, COUNT(*) FROM leads l JOIN lead_statuses s ON s.id = l.status_id AND s.is_lost = 1 WHERE l.deleted_at IS NULL AND l.assigned_to IN ($in) AND l.created_at BETWEEN ? AND ? GROUP BY l.assigned_to", array_merge($p, $r)));
        $converted = DB::pairs("SELECT assigned_to, COUNT(*) FROM leads WHERE deleted_at IS NULL AND customer_id IS NOT NULL AND assigned_to IN ($in) AND created_at BETWEEN ? AND ? GROUP BY assigned_to", array_merge($p, $r));
        foreach ($out as $uid => &$m) {
            $m['conversion'] = $m['assigned'] > 0 ? round(((int)($converted[$uid] ?? 0)) / $m['assigned'] * 100, 1) : 0;
        }
        return $out;
    }
}
