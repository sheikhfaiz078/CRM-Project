<?php
declare(strict_types=1);

/**
 * Record-level visibility (Avon Fitness hierarchy: Admin -> Manager -> Team Leader -> Executive).
 * Users with the *.view_all permission see everything. Everyone else sees records assigned to or
 * created by themselves or by anyone who reports to them, at any depth (users.reports_to): an
 * executive sees their own, a team leader their executives', a manager their whole team's.
 * Every list, page and API goes through these filters, so changing an id in a URL cannot reveal
 * another team's record.
 */
final class Scope
{
    /** @var array<int, int[]> */
    private static array $teamCache = [];

    /** The user and everyone below them in the reporting tree. */
    public static function team(?int $userId = null): array
    {
        $userId ??= (int)Auth::id();
        if (isset(self::$teamCache[$userId])) {
            return self::$teamCache[$userId];
        }
        $children = [];
        foreach (DB::all('SELECT id, reports_to FROM users WHERE reports_to IS NOT NULL') as $r) {
            $children[(int)$r['reports_to']][] = (int)$r['id'];
        }
        $team = [$userId];
        $queue = [$userId];
        while ($queue) {
            foreach ($children[array_shift($queue)] ?? [] as $child) {
                if (!in_array($child, $team, true)) {
                    $team[] = $child;
                    $queue[] = $child;
                }
            }
        }
        return self::$teamCache[$userId] = $team;
    }

    /** Clears the cached reporting tree (after a user's manager changes). */
    public static function reset(): void
    {
        self::$teamCache = [];
    }

    /** " IN (?,?)" placeholders for the current user's team, with the params appended. */
    private static function inTeam(array &$params): string
    {
        return DB::in(self::team(), $params);
    }

    /** @return array{0:string,1:array} SQL fragment (starting with " AND") and params */
    public static function leads(string $a = 'l'): array
    {
        if (Auth::can('leads.view_all')) {
            return ['', []];
        }
        $p = [];
        $in = self::inTeam($p);
        $p[] = Auth::id();
        return [" AND ($a.assigned_to IN ($in) OR $a.created_by = ?)", $p];
    }

    public static function customers(string $a = 'c'): array
    {
        if (Auth::can('customers.view_all')) {
            return ['', []];
        }
        $p = [];
        $in = self::inTeam($p);
        $p[] = Auth::id();
        $in2 = DB::in(self::team(), $p);
        return [" AND ($a.account_manager_id IN ($in) OR $a.created_by = ? OR EXISTS (SELECT 1 FROM leads sl WHERE sl.customer_id = $a.id AND sl.assigned_to IN ($in2)))", $p];
    }

    public static function quotations(string $a = 'q'): array
    {
        if (Auth::can('quotations.view_all')) {
            return ['', []];
        }
        $p = [];
        $in = self::inTeam($p);
        $p[] = Auth::id();
        return [" AND ($a.assigned_to IN ($in) OR $a.created_by = ?)", $p];
    }

    public static function orders(string $a = 'o'): array
    {
        if (Auth::can('orders.view_all')) {
            return ['', []];
        }
        $p = [];
        $in = self::inTeam($p);
        $p[] = Auth::id();
        return [" AND ($a.assigned_to IN ($in) OR $a.created_by = ?)", $p];
    }

    public static function followups(string $a = 'f'): array
    {
        if (Auth::can('followups.view_all')) {
            return ['', []];
        }
        $p = [];
        $in = self::inTeam($p);
        return [" AND $a.assigned_to IN ($in)", $p];
    }

    public static function tasks(string $a = 't'): array
    {
        if (Auth::can('tasks.view_all')) {
            return ['', []];
        }
        $p = [];
        $in = self::inTeam($p);
        $p[] = Auth::id();
        return [" AND ($a.assigned_to IN ($in) OR $a.created_by = ?)", $p];
    }

    /** True when the user may act on records of $userId (themselves or someone in their team). */
    public static function inMyTeam(?int $userId): bool
    {
        return $userId !== null && (Auth::can('leads.view_all') || in_array($userId, self::team(), true));
    }

    public static function lead(int $id): array
    {
        [$s, $p] = self::leads('l');
        $lead = DB::row('SELECT l.* FROM leads l WHERE l.id = ? AND l.deleted_at IS NULL' . $s, array_merge([$id], $p));
        if (!$lead) {
            abort(404, 'Lead not found or you do not have access to it.');
        }
        return $lead;
    }

    public static function customer(int $id): array
    {
        [$s, $p] = self::customers('c');
        $c = DB::row('SELECT c.* FROM customers c WHERE c.id = ? AND c.deleted_at IS NULL' . $s, array_merge([$id], $p));
        if (!$c) {
            abort(404, 'Customer not found or you do not have access to it.');
        }
        return $c;
    }

    public static function quotation(int $id): array
    {
        [$s, $p] = self::quotations('q');
        $q = DB::row('SELECT q.* FROM quotations q WHERE q.id = ? AND q.deleted_at IS NULL' . $s, array_merge([$id], $p));
        if (!$q) {
            abort(404, 'Quotation not found or you do not have access to it.');
        }
        return $q;
    }

    public static function order(int $id): array
    {
        [$s, $p] = self::orders('o');
        $o = DB::row('SELECT o.* FROM orders o WHERE o.id = ?' . $s, array_merge([$id], $p));
        if (!$o) {
            abort(404, 'Order not found or you do not have access to it.');
        }
        return $o;
    }
}
