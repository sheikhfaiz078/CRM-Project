<?php
declare(strict_types=1);

/**
 * QR enquiry codes (Avon Fitness edition). Staff create a code per poster, brochure, stall or
 * vehicle; people scan it and fill a short form at /q/CODE that creates a lead with the code's
 * campaign, source and executive. Scans and leads are counted per code.
 * Spam protection: hidden honeypot field, a signed form time (too-fast posts are refused), and
 * at most 20 submissions per IP address per hour.
 */
final class QrController extends Controller
{
    protected array $postOnly = ['save', 'toggle'];

    private const MIN_FILL_SECONDS = 3;
    private const MAX_PER_IP_PER_HOUR = 20;

    // ------------------------------------------------------------------ public
    public function go(): void
    {
        $code = (string)input('c', '');
        $qr = preg_match('/^[A-Za-z0-9]{6,16}$/', $code) ? DB::row('SELECT * FROM qr_codes WHERE code = ?', [$code]) : null;
        header('X-Robots-Tag: noindex, nofollow');
        if (!$qr || !$qr['is_active']) {
            $this->publicPage(['qr' => null, 'state' => 'closed']);
            return;
        }
        if (!is_post()) {
            if (!Auth::check()) {
                DB::run('UPDATE qr_codes SET scans = scans + 1, last_scan_at = NOW() WHERE id = ?', [$qr['id']]);
            }
            $this->publicPage(['qr' => $qr, 'state' => 'form', 'ts' => $this->stamp(), 'old' => [], 'errors' => []]);
            return;
        }

        $old = ['full_name' => input_str('full_name', 150), 'mobile' => input_str('mobile', 20), 'email' => input_str('email', 150), 'city' => input_str('city', 80), 'requirement' => input_str('requirement', 2000)];
        // Bots: a filled honeypot or a too-fast post gets the thank-you page and nothing is saved.
        if ((string)input('website', '') !== '' || !$this->stampOk((string)input('ts', ''))) {
            $this->log('spam', 'Refused submission for ' . $qr['code'] . ' from ' . client_ip());
            $this->publicPage(['qr' => $qr, 'state' => 'thanks']);
            return;
        }
        $recent = (int)DB::val("SELECT COUNT(*) FROM integration_logs WHERE provider = 'qr' AND message LIKE ? AND created_at > DATE_SUB(NOW(), INTERVAL 1 HOUR)", ['%' . client_ip() . '%']);
        if ($recent >= self::MAX_PER_IP_PER_HOUR) {
            $this->publicPage(['qr' => $qr, 'state' => 'form', 'ts' => $this->stamp(), 'old' => $old, 'errors' => ['form' => 'Too many enquiries from this connection. Please try again in an hour or call us.']]);
            return;
        }
        if (!input('consent')) {
            $this->publicPage(['qr' => $qr, 'state' => 'form', 'ts' => $this->stamp(), 'old' => $old, 'errors' => ['consent' => 'Please agree to be contacted so we can reply.']]);
            return;
        }
        $source = $qr['source_id'] ?: DB::val("SELECT id FROM lead_sources WHERE name = 'QR Code'");
        $map = $old + [
            'source_id' => $source, 'campaign_id' => $qr['campaign_id'], 'campaign_name' => $qr['campaign_id'] ? DB::val('SELECT name FROM campaigns WHERE id = ?', [$qr['campaign_id']]) : null,
            'platform' => 'QR Code', 'landing_page' => 'QR ' . $qr['code'] . ': ' . $qr['name'] . ($qr['location'] ? ' (' . $qr['location'] . ')' : ''),
            'utm_source' => 'qr', 'utm_medium' => 'offline', 'utm_campaign' => $qr['code'],
        ];
        [$data, $errors] = LeadService::clean(array_map(fn($v) => $v === null ? null : (string)$v, $map));
        if ($errors) {
            $this->publicPage(['qr' => $qr, 'state' => 'form', 'ts' => $this->stamp(), 'old' => $old, 'errors' => $errors]);
            return;
        }
        Auth::actAsSystem();
        $dups = LeadService::duplicates($data['mobile'], $data['email']);
        $lead = $dups && $dups[0]['type'] === 'lead' ? $dups[0] : null;
        if ($lead) {
            // A repeat enquiry is added to the existing lead instead of creating a duplicate.
            log_activity((int)$lead['id'], null, 'note', 'Repeat enquiry by QR code ' . $qr['code'] . ' (' . $qr['name'] . '): ' . str_limit((string)$data['requirement'], 300), [], null, null, null);
            if ($owner = DB::val('SELECT assigned_to FROM leads WHERE id = ?', [$lead['id']])) {
                Notifier::send((int)$owner, 'lead_assigned', 'Repeat enquiry: ' . $lead['name'], 'Scanned QR code ' . $qr['name'] . ' and asked again.', Notifier::link('leads/view', ['id' => $lead['id']]));
            }
            $this->log('ok', 'Repeat enquiry ' . $lead['code'] . ' by ' . $qr['code'] . ' from ' . client_ip());
        } else {
            try {
                $res = LeadService::create($data, ['method' => 'api', 'assigned_to' => $qr['assign_to'] ? (int)$qr['assign_to'] : null]);
            } catch (DomainException $e) {
                $this->publicPage(['qr' => $qr, 'state' => 'form', 'ts' => $this->stamp(), 'old' => $old, 'errors' => ['form' => 'We could not save your enquiry. Please call us instead.']]);
                return;
            }
            DB::run('UPDATE qr_codes SET leads = leads + 1 WHERE id = ?', [$qr['id']]);
            $this->log('ok', 'Created ' . $res['code'] . ' by ' . $qr['code'] . ' from ' . client_ip());
        }
        $this->publicPage(['qr' => $qr, 'state' => 'thanks']);
    }

    private function publicPage(array $data): void
    {
        render_view(APP_ROOT . '/modules/qr/views/public.php', $data, 'public', ['title' => $data['qr']['headline'] ?? 'Enquiry']);
    }

    /** "time.signature": proves when the form was issued, so instant bot posts can be refused. */
    private function stamp(): string
    {
        $t = (string)time();
        return $t . '.' . substr(hash_hmac('sha256', 'qr-form|' . $t, (string)config('app_key', '')), 0, 32);
    }

    private function stampOk(string $stamp): bool
    {
        [$t, $sig] = array_pad(explode('.', $stamp, 2), 2, '');
        if (!ctype_digit($t) || !hash_equals(substr(hash_hmac('sha256', 'qr-form|' . $t, (string)config('app_key', '')), 0, 32), $sig)) {
            return false;
        }
        $age = time() - (int)$t;
        return $age >= self::MIN_FILL_SECONDS && $age <= 86400;
    }

    private function log(string $status, string $message): void
    {
        DB::insert('integration_logs', ['provider' => 'qr', 'event' => 'enquiry', 'status' => $status, 'message' => mb_substr($message, 0, 255)]);
    }

    // ------------------------------------------------------------------- staff
    public function index(): void
    {
        Auth::require('campaigns.view');
        $rows = DB::all('SELECT q.*, c.name campaign_name, s.name source_name, u.name assignee FROM qr_codes q LEFT JOIN campaigns c ON c.id = q.campaign_id
            LEFT JOIN lead_sources s ON s.id = q.source_id LEFT JOIN users u ON u.id = q.assign_to ORDER BY q.is_active DESC, q.id DESC');
        $this->render('qr/index', ['rows' => $rows], ['title' => 'QR enquiry codes', 'active' => 'qr']);
    }

    public function form(): void
    {
        Auth::require('campaigns.manage');
        $qr = ['is_active' => 1, 'headline' => 'Get a quote from Avon Fitness', 'intro' => 'Tell us what you need and our team will call you back.', 'thank_you' => 'Thank you! Our team will contact you shortly.'];
        if ($id = input_int('id')) {
            $qr = DB::row('SELECT * FROM qr_codes WHERE id = ?', [$id]) ?? abort(404);
        }
        $this->modal('qr/_form', [
            'qr' => $qr,
            'campaigns' => DB::pairs('SELECT id, name FROM campaigns ORDER BY id DESC'),
            'sources' => DB::pairs('SELECT id, name FROM lead_sources WHERE is_active = 1 ORDER BY sort_order, name'),
            'users' => sales_users(),
        ]);
    }

    public function save(): void
    {
        Auth::require('campaigns.manage');
        $v = new Validator();
        $name = input_str('name', 150);
        $v->required('name', $name, 'Name')->failIfErrors();
        $data = [
            'name' => $name, 'location' => input_str('location', 150), 'campaign_id' => input_int('campaign_id'), 'source_id' => input_int('source_id'),
            'assign_to' => input_int('assign_to'), 'headline' => input_str('headline', 150), 'intro' => input_str('intro', 500), 'thank_you' => input_str('thank_you', 500),
            'is_active' => input('is_active') ? 1 : 0,
        ];
        if ($id = input_int('id')) {
            DB::row('SELECT id FROM qr_codes WHERE id = ?', [$id]) ?? json_fail('QR code not found.');
            DB::update('qr_codes', $data, 'id = ?', [$id]);
            json_ok('QR code saved. Printed codes keep working.', ['reload' => true]);
        }
        do {
            $code = substr(strtr(base64_encode(random_bytes(9)), ['+' => '', '/' => '', '=' => '']), 0, 8);
        } while (strlen($code) < 8 || DB::val('SELECT 1 FROM qr_codes WHERE code = ?', [$code]));
        $data += ['code' => $code, 'created_by' => Auth::id()];
        DB::insert('qr_codes', $data);
        json_ok('QR code created. Print it from the list.', ['reload' => true]);
    }

    public function toggle(): void
    {
        Auth::require('campaigns.manage');
        $qr = DB::row('SELECT * FROM qr_codes WHERE id = ?', [$this->id()]) ?? json_fail('QR code not found.');
        DB::update('qr_codes', ['is_active' => $qr['is_active'] ? 0 : 1], 'id = ?', [$qr['id']]);
        json_ok($qr['is_active'] ? 'QR code paused: scans show a "no longer accepting enquiries" page.' : 'QR code active again.', ['reload' => true]);
    }

    /** Printable poster with the QR code, headline and short link. */
    public function print(): void
    {
        Auth::require('campaigns.view');
        $qr = DB::row('SELECT * FROM qr_codes WHERE id = ?', [$this->id()]) ?? abort(404);
        render_view(APP_ROOT . '/modules/qr/views/print.php', ['qr' => $qr, 'link' => rtrim((string)config('app_url', ''), '/') . '/q/' . $qr['code']], 'public', ['title' => 'QR code ' . $qr['name'], 'printable' => true]);
    }
}
