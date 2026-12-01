<?php
declare(strict_types=1);

/**
 * WhatsApp notifications to staff (Avon Fitness edition): queued in MySQL, sent by cron with an
 * approved template, retried with back-off (1, 5, 15, 60 minutes, then failed), never sent twice
 * (dedupe key). Delivery, read and failure receipts arrive through the existing WhatsApp webhook
 * on whatsapp_messages and are joined by message id. Nothing here blocks the CRM: a message that
 * cannot be sent stays in the queue with its error.
 */
final class NotificationQueue
{
    private const BACKOFF_MINUTES = [1, 5, 15, 60];

    public static function push(string $dedupeKey, string $template, string $phone, array $params, ?int $leadId = null, ?int $userId = null): bool
    {
        if (trim($phone) === '') {
            return false;
        }
        return DB::run('INSERT IGNORE INTO whatsapp_notification_queue (dedupe_key, lead_id, user_id, phone, template_name, params, status, next_attempt_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, NOW())', [mb_substr($dedupeKey, 0, 120), $leadId, $userId, $phone, $template, json_encode(array_values($params), JSON_UNESCAPED_UNICODE), 'pending'])->rowCount() > 0;
    }

    /** Cron: sends due messages. Returns [sent, failed, waiting]. */
    public static function process(int $limit = 50, ?callable $sender = null): array
    {
        $sent = $failed = $waiting = 0;
        $ready = $sender !== null || WhatsApp::cloudReady();
        foreach (DB::all("SELECT * FROM whatsapp_notification_queue WHERE status = 'pending' AND next_attempt_at <= NOW() ORDER BY id LIMIT " . (int)$limit) as $m) {
            $tpl = DB::row("SELECT * FROM wa_templates WHERE name = ? AND status = 'APPROVED' ORDER BY id LIMIT 1", [$m['template_name']]);
            if (!$ready || (!$tpl && $sender === null)) {
                $why = !$ready ? 'WhatsApp Cloud API is not connected.' : 'Template ' . $m['template_name'] . ' is not approved by Meta yet.';
                self::retry($m, $why);
                $waiting++;
                continue;
            }
            $params = json_decode((string)$m['params'], true) ?: [];
            try {
                $r = $sender ? $sender($m, $params) : WhatsApp::sendTemplate((string)$m['phone'], $tpl, $params, ['user_id' => $m['user_id'] ? (int)$m['user_id'] : null, 'lead_id' => $m['lead_id'] ? (int)$m['lead_id'] : null, 'source' => 'alert', 'sent_by' => null]);
            } catch (Throwable $e) {
                $r = ['ok' => false, 'error' => $e->getMessage()];
            }
            if (!empty($r['ok'])) {
                DB::run("UPDATE whatsapp_notification_queue SET status = 'sent', attempts = attempts + 1, wa_message_id = ?, sent_at = NOW(), last_error = NULL WHERE id = ?", [$r['id'] ?? null, $m['id']]);
                $sent++;
            } else {
                $failed += self::retry($m, (string)($r['error'] ?? 'Unknown error')) ? 0 : 1;
            }
        }
        return [$sent, $failed, $waiting];
    }

    /** Schedules the next attempt; returns false when the message is given up as failed. */
    private static function retry(array $m, string $error): bool
    {
        $attempt = (int)$m['attempts'];
        if ($attempt >= count(self::BACKOFF_MINUTES)) {
            DB::run("UPDATE whatsapp_notification_queue SET status = 'failed', attempts = attempts + 1, last_error = ? WHERE id = ?", [mb_substr($error, 0, 500), $m['id']]);
            app_log('warning', 'WhatsApp notification ' . $m['id'] . ' failed: ' . $error);
            return false;
        }
        DB::run('UPDATE whatsapp_notification_queue SET attempts = attempts + 1, last_error = ?, next_attempt_at = DATE_ADD(NOW(), INTERVAL ? MINUTE) WHERE id = ?',
            [mb_substr($error, 0, 500), self::BACKOFF_MINUTES[$attempt], $m['id']]);
        return true;
    }

    /** Admin "Retry" on failed messages: puts them back in the queue. */
    public static function requeueFailed(?int $id = null): int
    {
        return DB::run("UPDATE whatsapp_notification_queue SET status = 'pending', attempts = 0, next_attempt_at = NOW() WHERE status = 'failed'" . ($id ? ' AND id = ' . (int)$id : ''))->rowCount();
    }
}
