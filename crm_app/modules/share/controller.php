<?php
declare(strict_types=1);

/**
 * Public, token-protected customer views. "Viewed" status for quotations is
 * real tracking: it is recorded only when the customer opens this link.
 */
final class ShareController extends Controller
{
    public function quote(): void
    {
        $token = (string)input('t', '');
        if (!preg_match('/^[a-f0-9]{40}$/', $token)) {
            abort(404, 'This link is not valid.');
        }
        $q = DB::row('SELECT * FROM quotations WHERE share_token = ? AND deleted_at IS NULL', [$token]);
        if (!$q || $q['status'] === 'draft') {
            abort(404, 'This quotation is not available.');
        }
        header('X-Robots-Tag: noindex, nofollow');
        // Staff previews (signed-in users) are not counted as customer views.
        if (!Auth::check()) {
            $first = !$q['first_viewed_at'];
            DB::run('UPDATE quotations SET view_count = view_count + 1, last_viewed_at = NOW(), first_viewed_at = COALESCE(first_viewed_at, NOW()) WHERE id = ?', [$q['id']]);
            if ($q['status'] === 'sent') {
                DB::update('quotations', ['status' => 'viewed'], 'id = ?', [$q['id']]);
            }
            if ($first) {
                log_activity($q['lead_id'] ? (int)$q['lead_id'] : null, $q['customer_id'] ? (int)$q['customer_id'] : null, 'quotation', 'Quotation ' . $q['quote_number'] . ' opened by the customer for the first time.', [], null, null, null);
                if ($q['assigned_to']) {
                    Notifier::send((int)$q['assigned_to'], 'quotation_new', 'Customer viewed ' . $q['quote_number'], $q['bill_name'] . ' opened the quotation just now – a good moment to follow up.', Notifier::link('quotations/view', ['id' => $q['id']]));
                }
            }
        }
        $data = QuotationsControllerData::documentData($q);
        render_view(APP_ROOT . '/modules/quotations/views/document.php', $data + ['title' => 'Quotation ' . $q['quote_number'] . ' · ' . setting('company_name', ''), 'filename' => 'Quotation-' . $q['quote_number'], 'public' => true], 'document');
    }
}

/** Small bridge so the public controller can reuse the quotation document data without the staff controller. */
final class QuotationsControllerData
{
    public static function documentData(array $q): array
    {
        require_once APP_ROOT . '/modules/quotations/controller.php';
        return QuotationsController::documentData($q);
    }
}
