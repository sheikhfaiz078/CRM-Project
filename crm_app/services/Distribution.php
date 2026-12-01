<?php
declare(strict_types=1);

/**
 * The one lead distribution engine (Avon Fitness edition). Every source (website, QR, Meta,
 * WhatsApp, import, API, manual "round-robin") asks it for the next executive.
 *
 * Pools: by default every user in the round-robin pool (users.in_round_robin). A lead source can be
 * routed to one team instead (Settings -> Lead distribution): the pool is then the round-robin
 * members who report to that team leader or manager, at any depth.
 * Fairness: members are taken in a fixed order, continuing after the last one who received a lead
 * (Rahul, Amit, Neha, Rahul...). Skipped: inactive users, paused users, users who reached their
 * optional daily limit. The pool's counter row is locked (SELECT ... FOR UPDATE) inside the lead's
 * transaction, so two leads arriving at the same moment never go to the same person by mistake.
 */
final class Distribution
{
    /** Setting key that routes a lead source to a team: dist_pool_<source id> = team head user id. */
    public static function poolHead(?int $sourceId): ?int
    {
        if (!$sourceId) {
            return null;
        }
        $head = (int)setting('dist_pool_' . $sourceId, '0');
        return $head > 0 ? $head : null;
    }

    /** Round-robin members of a pool in fixed order (eligible or not). */
    public static function members(?int $head): array
    {
        $ids = array_map('intval', DB::col('SELECT id FROM users WHERE in_round_robin = 1 AND is_active = 1 ORDER BY id'));
        if ($head) {
            $team = Scope::team($head);
            $ids = array_values(array_filter($ids, fn($id) => in_array($id, $team, true)));
        }
        return $ids;
    }

    /** Leads already assigned to the user today (all methods), for the daily limit. */
    public static function assignedToday(int $userId): int
    {
        return (int)DB::val('SELECT COUNT(*) FROM lead_assignments WHERE to_user_id = ? AND created_at >= CURDATE()', [$userId]);
    }

    /**
     * Next executive for a new lead, or null when nobody is eligible (the lead stays unassigned and
     * appears on the admin dashboard). Must run inside the lead's transaction.
     */
    public static function next(?int $sourceId = null): ?int
    {
        $head = self::poolHead($sourceId);
        $key = $head ? 'team:' . $head : 'all';
        if (!DB::inTransaction()) {
            self::ensurePool($key);
        }
        return DB::txRetry(function () use ($key, $head) {
            $row = DB::row('SELECT last_user_id FROM round_robin_counters WHERE pool_key = ? FOR UPDATE', [$key]);
            if (!$row) {
                // First lead ever for this pool: create its counter, then lock it.
                self::ensurePool($key);
                $row = DB::row('SELECT last_user_id FROM round_robin_counters WHERE pool_key = ? FOR UPDATE', [$key]);
            }
            $last = $row && $row['last_user_id'] !== null ? (int)$row['last_user_id'] : 0;
            $members = self::members($head);
            if (!$members) {
                return null;
            }
            $p = [];
            $info = [];
            foreach (DB::all('SELECT id, lead_paused, daily_lead_limit FROM users WHERE id IN (' . DB::in($members, $p) . ')', $p) as $u) {
                $info[(int)$u['id']] = $u;
            }
            // Start after the last person who received a lead, wrapping round once.
            $start = 0;
            foreach ($members as $i => $id) {
                if ($id > $last) {
                    $start = $i;
                    break;
                }
                $start = 0;
            }
            $n = count($members);
            for ($k = 0; $k < $n; $k++) {
                $id = $members[($start + $k) % $n];
                $u = $info[$id] ?? null;
                if (!$u || (int)$u['lead_paused'] === 1) {
                    continue;
                }
                if ($u['daily_lead_limit'] !== null && self::assignedToday($id) >= (int)$u['daily_lead_limit']) {
                    continue;
                }
                DB::run('UPDATE round_robin_counters SET last_user_id = ?, assigned = assigned + 1, updated_at = NOW() WHERE pool_key = ?', [$id, $key]);
                return $id;
            }
            return null;
        });
    }

    /** Creates the pool's counter row if missing (done when settings are saved, so leads never race on it). */
    public static function ensurePool(string $key): void
    {
        DB::run('INSERT IGNORE INTO round_robin_counters (pool_key, last_user_id, assigned, updated_at) VALUES (?, NULL, 0, NOW())', [$key]);
    }

    /** Current state of each pool for the settings page. */
    public static function overview(): array
    {
        $out = [];
        foreach (DB::all('SELECT r.*, u.name last_name FROM round_robin_counters r LEFT JOIN users u ON u.id = r.last_user_id ORDER BY r.pool_key') as $r) {
            $out[$r['pool_key']] = $r;
        }
        return $out;
    }
}
