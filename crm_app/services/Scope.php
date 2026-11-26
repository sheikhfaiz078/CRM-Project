<?php
declare(strict_types=1);

/**
 * Record-level visibility. Users without the *.view_all permission only see
 * records assigned to / created by them.
 */
final class Scope
{
    /** @return array{0:string,1:array} SQL fragment (starting with " AND") and params */
    public static function leads(string $a = 'l'): array
    {
        if (Auth::can('leads.view_all')) {
            return ['', []];
        }
        $me = Auth::id();
        return [" AND ($a.assigned_to = ? OR $a.created_by = ?)", [$me, $me]];
    }

    public static function customers(string $a = 'c'): array
    {
        if (Auth::can('customers.view_all')) {
            return ['', []];
        }
        $me = Auth::id();
        return [" AND ($a.account_manager_id = ? OR $a.created_by = ? OR EXISTS (SELECT 1 FROM leads sl WHERE sl.customer_id = $a.id AND sl.assigned_to = ?))", [$me, $me, $me]];
    }

    public static function quotations(string $a = 'q'): array
    {
        if (Auth::can('quotations.view_all')) {
            return ['', []];
        }
        $me = Auth::id();
        return [" AND ($a.assigned_to = ? OR $a.created_by = ?)", [$me, $me]];
    }

    public static function orders(string $a = 'o'): array
    {
        if (Auth::can('orders.view_all')) {
            return ['', []];
        }
        $me = Auth::id();
        return [" AND ($a.assigned_to = ? OR $a.created_by = ?)", [$me, $me]];
    }

    public static function followups(string $a = 'f'): array
    {
        if (Auth::can('followups.view_all')) {
            return ['', []];
        }
        return [" AND $a.assigned_to = ?", [Auth::id()]];
    }

    public static function tasks(string $a = 't'): array
    {
        if (Auth::can('tasks.view_all')) {
            return ['', []];
        }
        $me = Auth::id();
        return [" AND ($a.assigned_to = ? OR $a.created_by = ?)", [$me, $me]];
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
