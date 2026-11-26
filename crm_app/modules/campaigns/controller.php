<?php
declare(strict_types=1);

final class CampaignsController extends Controller
{
    protected array $perm = ['campaigns.view'];
    protected array $postOnly = ['save', 'delete', 'metric_save', 'metric_delete'];

    private const QUALIFIED = "'requirement_collected','product_recommended','quotation_sent','negotiation','order_confirmed','payment_pending','won'";

    /** Funnel and cost metrics; ratios are only computed when the inputs exist. */
    public static function metrics(array $ids, ?string $from = null, ?string $to = null): array
    {
        $out = [];
        if (!$ids) {
            return $out;
        }
        $p = [];
        $in = DB::in($ids, $p);
        $mDate = $from ? ' AND m.metric_date BETWEEN ? AND ?' : '';
        $lDate = $from ? ' AND l.created_at BETWEEN ? AND ?' : '';
        $mp = $from ? [$from, $to] : [];
        $lp = $from ? [$from . ' 00:00:00', $to . ' 23:59:59'] : [];
        $spend = [];
        foreach (DB::all("SELECT m.campaign_id, SUM(m.spend) spend, SUM(m.impressions) impressions, SUM(m.clicks) clicks, SUM(m.leads_reported) reported FROM campaign_metrics m WHERE m.campaign_id IN ($in)$mDate GROUP BY m.campaign_id", array_merge($p, $mp)) as $r) {
            $spend[(int)$r['campaign_id']] = $r;
        }
        $leads = [];
        foreach (DB::all("SELECT l.campaign_id, COUNT(*) leads, SUM(s.slug IN (" . self::QUALIFIED . ")) qualified, SUM(l.customer_id IS NOT NULL) customers
                FROM leads l JOIN lead_statuses s ON s.id = l.status_id WHERE l.deleted_at IS NULL AND l.campaign_id IN ($in)$lDate GROUP BY l.campaign_id", array_merge($p, $lp)) as $r) {
            $leads[(int)$r['campaign_id']] = $r;
        }
        $orders = [];
        foreach (DB::all("SELECT l.campaign_id, COUNT(DISTINCT o.id) orders, COALESCE(SUM(o.grand_total),0) revenue FROM orders o JOIN leads l ON l.id = o.lead_id
                WHERE o.status <> 'cancelled' AND l.campaign_id IN ($in)$lDate GROUP BY l.campaign_id", array_merge($p, $lp)) as $r) {
            $orders[(int)$r['campaign_id']] = $r;
        }
        foreach ($ids as $id) {
            $s = $spend[$id] ?? ['spend' => 0, 'impressions' => 0, 'clicks' => 0, 'reported' => 0];
            $l = $leads[$id] ?? ['leads' => 0, 'qualified' => 0, 'customers' => 0];
            $o = $orders[$id] ?? ['orders' => 0, 'revenue' => 0];
            $sp = (float)$s['spend'];
            $nl = (int)$l['leads'];
            $out[$id] = [
                'spend' => $sp, 'impressions' => (int)$s['impressions'], 'clicks' => (int)$s['clicks'], 'reported' => (int)$s['reported'],
                'leads' => $nl, 'qualified' => (int)$l['qualified'], 'customers' => (int)$l['customers'], 'orders' => (int)$o['orders'], 'revenue' => (float)$o['revenue'],
                'cpl' => $nl > 0 && $sp > 0 ? round($sp / $nl, 2) : null,
                'cpc' => (int)$s['clicks'] > 0 && $sp > 0 ? round($sp / (int)$s['clicks'], 2) : null,
                'ctr' => (int)$s['impressions'] > 0 ? round((int)$s['clicks'] / (int)$s['impressions'] * 100, 2) : null,
                'lead_to_customer' => $nl > 0 ? round((int)$l['customers'] / $nl * 100, 1) : null,
                'conversion_rate' => (int)$s['clicks'] > 0 ? round($nl / (int)$s['clicks'] * 100, 2) : null,
                'cpa' => (int)$o['orders'] > 0 && $sp > 0 ? round($sp / (int)$o['orders'], 2) : null,
                'roas' => $sp > 0 ? round((float)$o['revenue'] / $sp, 2) : null,
            ];
        }
        return $out;
    }

    public function index(): void
    {
        $w = '1=1';
        $p = [];
        if ($pl = input_str('platform', 30)) {
            $w .= ' AND c.platform = ?';
            $p[] = $pl;
        }
        if ($st = input_in('status', array_keys(lists('campaign_status')))) {
            $w .= ' AND c.status = ?';
            $p[] = $st;
        }
        $from = input_date('from');
        $to = input_date('to');
        if ($from && $to) {
            $w .= ' AND (c.start_date IS NULL OR c.start_date <= ?) AND (c.end_date IS NULL OR c.end_date >= ?)';
            array_push($p, $to, $from);
        }
        $rows = DB::all("SELECT c.* FROM campaigns c WHERE $w ORDER BY c.status = 'active' DESC, c.start_date DESC, c.id DESC LIMIT 200", $p);
        $metrics = self::metrics(array_map(fn($r) => (int)$r['id'], $rows), $from && $to ? $from : null, $from && $to ? $to : null);
        $integrations = DB::pairs("SELECT provider, status FROM integrations WHERE provider IN ('meta_lead_ads','google_ads')");
        $this->render('campaigns/index', ['rows' => $rows, 'm' => $metrics, 'from' => $from, 'to' => $to, 'integrations' => $integrations], ['title' => 'Marketing campaigns', 'active' => 'campaigns', 'charts' => true]);
    }

    public function form(): void
    {
        Auth::require('campaigns.manage');
        $c = ($id = input_int('id')) ? (DB::row('SELECT * FROM campaigns WHERE id = ?', [$id]) ?? abort(404)) : ['status' => 'active', 'start_date' => today()];
        $this->modal('campaigns/_form', ['c' => $c]);
    }

    public function save(): void
    {
        Auth::require('campaigns.manage');
        $v = new Validator();
        $d = [
            'name' => input_str('name', 150), 'platform' => input_str('platform', 30), 'objective' => input_str('objective', 80),
            'start_date' => input_date('start_date'), 'end_date' => input_date('end_date'), 'budget' => (float)(input_dec('budget') ?? 0),
            'status' => input_in('status', array_keys(lists('campaign_status')), 'active'), 'utm_campaign' => input_str('utm_campaign', 150),
            'external_id' => input_str('external_id', 100), 'notes' => input_str('notes', 4000),
        ];
        $v->required('name', $d['name'], 'Campaign name')->required('platform', $d['platform'], 'Platform');
        if ($d['start_date'] && $d['end_date'] && $d['end_date'] < $d['start_date']) {
            $v->add('end_date', 'End date must be after the start date.');
        }
        if ($d['budget'] < 0) {
            $v->add('budget', 'Budget cannot be negative.');
        }
        $v->failIfErrors();
        if ($id = input_int('id')) {
            DB::update('campaigns', $d, 'id = ?', [$id]);
        } else {
            $id = DB::insert('campaigns', $d + ['created_by' => Auth::id()]);
        }
        if ($d['utm_campaign']) {
            $linked = DB::run('UPDATE leads SET campaign_id = ?, campaign_name = COALESCE(campaign_name, ?) WHERE campaign_id IS NULL AND utm_campaign = ?', [$id, $d['name'], $d['utm_campaign']])->rowCount();
            if ($linked) {
                flash('info', $linked . ' existing lead(s) with UTM campaign “' . $d['utm_campaign'] . '” were linked to this campaign.');
            }
        }
        flash('success', 'Campaign saved.');
        json_ok('', ['redirect' => url('campaigns/view', ['id' => $id])]);
    }

    public function view(): void
    {
        $c = DB::row('SELECT c.*, u.name creator FROM campaigns c LEFT JOIN users u ON u.id = c.created_by WHERE c.id = ?', [$this->id()]) ?? abort(404);
        $id = (int)$c['id'];
        [$ls, $lp] = Scope::leads('l');
        $this->render('campaigns/view', [
            'c' => $c, 'm' => self::metrics([$id])[$id],
            'daily' => DB::all('SELECT m.*, u.name user_name FROM campaign_metrics m LEFT JOIN users u ON u.id = m.created_by WHERE m.campaign_id = ? ORDER BY m.metric_date DESC', [$id]),
            'leadsByDay' => DB::pairs('SELECT DATE(created_at) d, COUNT(*) FROM leads WHERE campaign_id = ? AND deleted_at IS NULL GROUP BY d', [$id]),
            'leads' => DB::all('SELECT l.id, l.lead_code, l.full_name, l.city, l.created_at, s.name status, s.color, u.name assignee FROM leads l JOIN lead_statuses s ON s.id = l.status_id LEFT JOIN users u ON u.id = l.assigned_to WHERE l.campaign_id = ? AND l.deleted_at IS NULL' . $ls . ' ORDER BY l.id DESC LIMIT 50', array_merge([$id], $lp)),
        ], ['title' => $c['name'], 'active' => 'campaigns', 'charts' => true]);
    }

    public function delete(): void
    {
        Auth::require('campaigns.manage');
        $c = DB::row('SELECT * FROM campaigns WHERE id = ?', [$this->id()]) ?? json_fail('Campaign not found.');
        $leads = (int)DB::val('SELECT COUNT(*) FROM leads WHERE campaign_id = ?', [$c['id']]);
        DB::run('DELETE FROM campaigns WHERE id = ?', [$c['id']]);
        audit('delete', 'campaign', (int)$c['id'], ['name' => $c['name'], 'linked_leads' => $leads], null);
        flash('success', 'Campaign deleted.' . ($leads ? ' ' . $leads . ' lead(s) keep their campaign name but are no longer linked.' : ''));
        json_ok('', ['redirect' => url('campaigns')]);
    }

    public function metric_save(): void
    {
        Auth::require('campaigns.manage');
        $cid = input_int('campaign_id');
        if (!$cid || !DB::val('SELECT 1 FROM campaigns WHERE id = ?', [$cid])) {
            json_fail('Campaign not found.');
        }
        $date = input_date('metric_date');
        if (!$date) {
            json_fail('Choose the date.', ['metric_date' => 'Required']);
        }
        $vals = ['impressions' => max(0, (int)input_int('impressions')), 'clicks' => max(0, (int)input_int('clicks')), 'spend' => max(0, (float)(input_dec('spend') ?? 0)), 'leads_reported' => max(0, (int)input_int('leads_reported'))];
        if ($vals['clicks'] > $vals['impressions'] && $vals['impressions'] > 0) {
            json_fail('Clicks cannot exceed impressions.', ['clicks' => 'Check value']);
        }
        DB::run('INSERT INTO campaign_metrics (campaign_id, metric_date, impressions, clicks, spend, leads_reported, data_source, created_by) VALUES (?, ?, ?, ?, ?, ?, "manual", ?)
            ON DUPLICATE KEY UPDATE impressions = VALUES(impressions), clicks = VALUES(clicks), spend = VALUES(spend), leads_reported = VALUES(leads_reported), data_source = "manual", created_by = VALUES(created_by)',
            [$cid, $date, $vals['impressions'], $vals['clicks'], $vals['spend'], $vals['leads_reported'], Auth::id()]);
        json_ok('Metrics saved for ' . fdate($date) . '.', ['reload' => true]);
    }

    public function metric_delete(): void
    {
        Auth::require('campaigns.manage');
        DB::run('DELETE FROM campaign_metrics WHERE id = ?', [$this->id()]);
        json_ok('Entry removed.', ['reload' => true]);
    }
}
