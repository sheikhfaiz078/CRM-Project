<?php
declare(strict_types=1);

// WhatsApp alert queue: dedupe, send, retry with back-off, give up, requeue.
DB::run("UPDATE whatsapp_notification_queue SET status = 'cancelled' WHERE status = 'pending'");
$p = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];
T::ok(NotificationQueue::push('test:1', 'avon_first_call_overdue', '9876500001', $p), 'Message is queued');
T::ok(!NotificationQueue::push('test:1', 'avon_first_call_overdue', '9876500001', $p), 'Same dedupe key is never queued twice');
T::ok(!NotificationQueue::push('test:2', 'avon_first_call_overdue', '', $p), 'Empty phone is not queued');

[$sent] = NotificationQueue::process(10, fn($m, $params) => ['ok' => true, 'id' => 'wamid.TEST1']);
T::eq(1, $sent, 'Queued message is sent');
$row = DB::row("SELECT * FROM whatsapp_notification_queue WHERE dedupe_key = 'test:1'");
T::eq(['sent', 'wamid.TEST1', 1], [$row['status'], $row['wa_message_id'], (int)$row['attempts']], 'Status, message id and attempt count are stored');

NotificationQueue::push('test:3', 'avon_first_call_overdue', '9876500002', $p);
$fail = fn($m, $params) => ['ok' => false, 'error' => '(#131026) Message undeliverable'];
NotificationQueue::process(10, $fail);
$row = DB::row("SELECT * FROM whatsapp_notification_queue WHERE dedupe_key = 'test:3'");
T::eq(['pending', 1], [$row['status'], (int)$row['attempts']], 'Failed send stays pending for a retry');
T::ok(strtotime($row['next_attempt_at']) > time(), 'Retry is scheduled later (back-off)');
T::ok(str_contains((string)$row['last_error'], '131026'), 'API error is recorded');
for ($i = 0; $i < 4; $i++) {
    DB::run("UPDATE whatsapp_notification_queue SET next_attempt_at = NOW() WHERE dedupe_key = 'test:3'");
    NotificationQueue::process(10, $fail);
}
$row = DB::row("SELECT * FROM whatsapp_notification_queue WHERE dedupe_key = 'test:3'");
T::eq(['failed', 5], [$row['status'], (int)$row['attempts']], 'After 5 attempts the message is marked failed');
T::eq(1, NotificationQueue::requeueFailed((int)$row['id']), 'Admin can retry a failed message');
T::eq('pending', DB::val("SELECT status FROM whatsapp_notification_queue WHERE dedupe_key = 'test:3'"), 'Retried message is pending again');

$threw = fn($m, $params) => throw new RuntimeException('Network down');
NotificationQueue::process(10, $threw);
T::ok(str_contains((string)DB::val("SELECT last_error FROM whatsapp_notification_queue WHERE dedupe_key = 'test:3'"), 'Network down'), 'Exceptions are caught and recorded, the job continues');

// Without a WhatsApp connection nothing is lost
DB::run("UPDATE whatsapp_notification_queue SET status = 'cancelled' WHERE status = 'pending'");
NotificationQueue::push('test:4', 'avon_first_call_overdue', '9876500003', $p);
if (!WhatsApp::cloudReady()) {
    [, , $waiting] = NotificationQueue::process(10);
    T::eq(1, $waiting, 'Without WhatsApp connected the alert waits in the queue');
    T::ok(str_contains((string)DB::val("SELECT last_error FROM whatsapp_notification_queue WHERE dedupe_key = 'test:4'"), 'not connected'), 'Reason is shown on the alert');
} else {
    T::ok(true, 'WhatsApp is connected on this copy (waiting-state check skipped)');
}
