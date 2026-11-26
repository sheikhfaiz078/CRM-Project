<?php
declare(strict_types=1);

/** Private file storage for leads, customers, orders, suppliers and services. */
final class AttachmentsController extends Controller
{
    protected array $postOnly = ['upload', 'delete'];

    private const ENTITIES = [
        'lead' => ['leads.view', 'leads.edit'],
        'customer' => ['customers.view', 'customers.edit'],
        'order' => ['orders.view', 'orders.update_status'],
        'quotation' => ['quotations.view', 'quotations.edit'],
        'supplier' => ['suppliers.view', 'suppliers.manage'],
        'service' => ['services.view', 'services.manage'],
    ];

    /** Confirms the user may see (or change) the parent record. */
    private function checkEntity(string $type, int $id, bool $write): void
    {
        if (!isset(self::ENTITIES[$type])) {
            abort(404);
        }
        Auth::require(self::ENTITIES[$type][$write ? 1 : 0]);
        match ($type) {
            'lead' => Scope::lead($id),
            'customer' => Scope::customer($id),
            'order' => Scope::order($id),
            'quotation' => Scope::quotation($id),
            'supplier' => DB::val('SELECT id FROM suppliers WHERE id = ?', [$id]) ?: abort(404),
            'service' => DB::val('SELECT id FROM service_requests WHERE id = ?', [$id]) ?: abort(404),
        };
    }

    public function upload(): void
    {
        $type = (string)input('entity_type', '');
        $id = (int)input_int('entity_id');
        $this->checkEntity($type, $id, true);
        try {
            [$stored, $mime, $size, $orig] = Uploader::document($_FILES['file'] ?? []);
        } catch (DomainException $e) {
            json_fail($e->getMessage(), ['file' => $e->getMessage()]);
        }
        $aid = DB::insert('attachments', ['entity_type' => $type, 'entity_id' => $id, 'original_name' => $orig, 'stored_name' => $stored, 'mime_type' => $mime, 'file_size' => $size, 'uploaded_by' => Auth::id()]);
        if ($type === 'lead' || $type === 'customer') {
            log_activity($type === 'lead' ? $id : null, $type === 'customer' ? $id : null, 'attachment', 'File uploaded: ' . $orig . '.');
        }
        audit('upload', 'attachment', $aid, null, ['entity' => $type . ':' . $id, 'name' => $orig]);
        json_ok('File uploaded.', ['reload' => true]);
    }

    public function download(): void
    {
        $a = DB::row('SELECT * FROM attachments WHERE id = ?', [$this->id()]);
        if (!$a) {
            abort(404);
        }
        $this->checkEntity($a['entity_type'], (int)$a['entity_id'], false);
        $path = realpath(STORAGE_PATH . '/uploads/' . $a['stored_name']);
        $base = realpath(STORAGE_PATH . '/uploads');
        if (!$path || !$base || !str_starts_with($path, $base) || !is_file($path)) {
            abort(404, 'The file is missing from storage.');
        }
        $inline = in_array($a['mime_type'], ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'], true) && input('dl') !== '1';
        header('Content-Type: ' . $a['mime_type']);
        header('Content-Length: ' . filesize($path));
        header('Content-Disposition: ' . ($inline ? 'inline' : 'attachment') . '; filename="' . str_replace('"', '', $a['original_name']) . '"');
        header('X-Content-Type-Options: nosniff');
        header("Content-Security-Policy: default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
        header('Cache-Control: private, no-store');
        readfile($path);
        exit;
    }

    public function delete(): void
    {
        $a = DB::row('SELECT * FROM attachments WHERE id = ?', [$this->id()]);
        if (!$a) {
            json_fail('File not found.');
        }
        $this->checkEntity($a['entity_type'], (int)$a['entity_id'], true);
        $path = STORAGE_PATH . '/uploads/' . $a['stored_name'];
        DB::run('DELETE FROM attachments WHERE id = ?', [$a['id']]);
        if (is_file($path)) {
            @unlink($path);
        }
        audit('delete', 'attachment', (int)$a['id'], ['entity' => $a['entity_type'] . ':' . $a['entity_id'], 'name' => $a['original_name']], null);
        json_ok('File deleted.', ['reload' => true]);
    }
}
