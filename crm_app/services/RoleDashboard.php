<?php
declare(strict_types=1);

/**
 * Simple role dashboards (Avon Fitness edition). Each role sees only what it acts on:
 *  admin      - lead totals by source, unassigned leads, executives, overdue first calls, integration status
 *  manager    - team, new leads, pending and overdue first calls, executive performance, WhatsApp alerts
 *  team_leader- executives, assigned leads, pending and overdue calls, follow-ups due today
 *  executive  - three cards: my new leads, customers to call, follow-ups today
 * Every number goes through Scope, so it only counts the user's own team.
 */
final class RoleDashboard
{
    public static function kind(): ?string
    {
        return match (Auth::role()) {
            'super_admin', 'admin' => 'admin',
            'sales_manager' => 'manager',
            'team_leader' => 'team_leader',
            'sales_executive' => 'executive',
            default => null,
        };
    }

    public static function data(string $kind): array
    {
        [$ls, $lp] = Scope::leads('l');
        $open = "l.deleted_at IS NULL AND s.slug NOT IN ('won','lost')";
        $base = 'FROM leads l JOIN lead_statuses s ON s.id = l.status_id';
        $sla = fn(string $status) => (int)DB::val("SELECT COUNT(DISTINCT f.lead_id) FROM lead_first_call_sla f JOIN leads l ON l.id = f.lead_id WHERE l.deleted_at IS NULL AND f.status IN ($status)" . $ls, $lp);
        $d = ['kind' => $kind];

        if ($kind === 'executive') {
            $me = Auth::id();
            $d['new'] = (int)DB::val("SELECT COUNT(*) $base WHERE l.deleted_at IS NULL AND s.slug = 'new' AND l.assigned_to = ?", [$me]);
            $d['to_call'] = (int)DB::val("SELECT COUNT(DISTINCT f.lead_id) FROM lead_first_call_sla f JOIN leads l ON l.id = f.lead_id WHERE l.deleted_at IS NULL AND f.status IN ('open','overdue') AND f.assigned_to = ?", [$me]);
            $d['late'] = (int)DB::val("SELECT COUNT(*) FROM lead_first_call_sla f JOIN leads l ON l.id = f.lead_id WHERE l.deleted_at IS NULL AND f.status = 'overdue' AND f.assigned_to = ?", [$me]);
            $d['followups'] = (int)DB::val("SELECT COUNT(*) FROM followups WHERE status = 'pending' AND assigned_to = ? AND scheduled_at < DATE_ADD(CURDATE(), INTERVAL 1 DAY)", [$me]);
            $d['call_list'] = DB::all("SELECT l.id, l.lead_code, l.full_name, l.mobile, l.city, l.requirement, f.due_at, f.status, src.name source
                FROM lead_first_call_sla f JOIN leads l ON l.id = f.lead_id LEFT JOIN lead_sources src ON src.id = l.source_id
                WHERE l.deleted_at IS NULL AND f.status IN ('open','overdue') AND f.assigned_to = ? ORDER BY f.due_at LIMIT 20", [$me]);
            return $d;
        }

        $team = Scope::team();
        $teamIds = Auth::can('leads.view_all') && $kind === 'admin' ? null : $team;
        $execSql = "SELECT u.id, u.name FROM users u JOIN roles r ON r.id = u.role_id WHERE u.is_active = 1 AND r.slug = 'sales_executive'";
        $p = [];
        if ($teamIds !== null) {
            $execSql .= ' AND u.id IN (' . DB::in($teamIds, $p) . ')';
        }
        $execs = DB::pairs($execSql . ' ORDER BY u.name', $p);
        $d['executives'] = count($execs);
        $d['pending_calls'] = $sla("'open','overdue'");
        $d['overdue_calls'] = $sla("'overdue'");

        if ($kind === 'admin') {
            $src = fn(string $name) => (int)DB::val("SELECT COUNT(*) FROM leads l JOIN lead_sources ls ON ls.id = l.source_id WHERE l.deleted_at IS NULL AND ls.name = ?", [$name]);
            $d['total'] = (int)DB::val('SELECT COUNT(*) FROM leads WHERE deleted_at IS NULL');
            $d['today'] = (int)DB::val('SELECT COUNT(*) FROM leads WHERE deleted_at IS NULL AND created_at >= CURDATE()');
            $d['facebook'] = $src('Facebook Ads');
            $d['instagram'] = $src('Instagram Ads');
            $d['website'] = $src('Website');
            $d['unassigned'] = (int)DB::val("SELECT COUNT(*) $base WHERE $open AND l.assigned_to IS NULL");
            $wa = WhatsApp::config();
            $tplOk = (bool)DB::val("SELECT 1 FROM wa_templates WHERE name = 'avon_first_call_overdue' AND status = 'APPROVED'");
            $d['whatsapp'] = $wa['enabled'] ? ($tplOk ? ['on', 'Connected, alert template approved'] : ['warn', 'Connected, alert template not approved yet']) : ['off', 'Not connected'];
            $meta = MetaLeads::config();
            $d['meta'] = $meta['enabled'] && $meta['status'] === 'connected' ? ['on', 'Connected'] : ($meta['status'] === 'error' ? ['err', 'Connection test failed'] : ['off', 'Not connected']);
            $d['jobs_late'] = array_keys(array_filter(Jobs::status(), fn($j) => $j['late']));
            return $d;
        }

        $d['team_size'] = max(0, count($team) - 1);
        $d['new'] = (int)DB::val("SELECT COUNT(*) $base WHERE l.deleted_at IS NULL AND s.slug = 'new'" . $ls, $lp);
        $d['assigned'] = (int)DB::val("SELECT COUNT(*) $base WHERE $open AND l.assigned_to IS NOT NULL" . $ls, $lp);
        [$fs, $fp] = Scope::followups('f');
        $d['followups_today'] = (int)DB::val("SELECT COUNT(*) FROM followups f WHERE f.status = 'pending' AND f.scheduled_at < DATE_ADD(CURDATE(), INTERVAL 1 DAY)" . $fs, $fp);
        // Per executive: open leads, first calls pending / overdue, calls made today and how many were answered
        $rows = [];
        foreach ($execs as $id => $name) {
            $rows[] = ['id' => $id, 'name' => $name] + DB::row("SELECT
                (SELECT COUNT(*) FROM leads l JOIN lead_statuses s ON s.id = l.status_id WHERE $open AND l.assigned_to = :u1) open_leads,
                (SELECT COUNT(*) FROM lead_first_call_sla f WHERE f.assigned_to = :u2 AND f.status IN ('open','overdue')) pending,
                (SELECT COUNT(*) FROM lead_first_call_sla f WHERE f.assigned_to = :u3 AND f.status = 'overdue') overdue,
                (SELECT COUNT(*) FROM lead_call_logs c WHERE c.user_id = :u4 AND c.called_at >= CURDATE()) calls_today,
                (SELECT COUNT(*) FROM lead_call_logs c WHERE c.user_id = :u5 AND c.called_at >= CURDATE() AND c.connected = 1) talks_today,
                (SELECT COUNT(*) FROM followups fu WHERE fu.assigned_to = :u6 AND fu.status = 'pending' AND fu.scheduled_at < DATE_ADD(CURDATE(), INTERVAL 1 DAY)) followups",
                ['u1' => $id, 'u2' => $id, 'u3' => $id, 'u4' => $id, 'u5' => $id, 'u6' => $id]);
        }
        $d['performance'] = $rows;
        $d['overdue_list'] = DB::all("SELECT l.id, l.lead_code, l.full_name, l.mobile, u.name owner, f.due_at FROM lead_first_call_sla f JOIN leads l ON l.id = f.lead_id
            LEFT JOIN users u ON u.id = f.assigned_to WHERE l.deleted_at IS NULL AND f.status = 'overdue'" . $ls . ' ORDER BY f.due_at LIMIT 10', $lp);
        if ($kind === 'manager') {
            $p = [];
            $d['alerts'] = DB::all('SELECT q.*, u.name recipient, l.lead_code FROM whatsapp_notification_queue q LEFT JOIN users u ON u.id = q.user_id LEFT JOIN leads l ON l.id = q.lead_id
                WHERE q.user_id IN (' . DB::in($team, $p) . ') ORDER BY q.id DESC LIMIT 6', $p);
        }
        return $d;
    }
}
