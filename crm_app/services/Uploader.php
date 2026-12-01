<?php
declare(strict_types=1);

/**
 * Validated uploads.
 *  - Images: MIME sniffed with finfo, verified with getimagesize, then
 *    re-encoded by GD (strips any embedded payload, resizes, compresses).
 *  - Documents: stored OUTSIDE the web root under random names and served
 *    only through the permission-checked download controller.
 */
final class Uploader
{
    private const IMAGE_MIMES = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp', 'image/gif' => 'gif'];
    private const DOC_MIMES = [
        'application/pdf' => 'pdf', 'image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp',
        'application/msword' => 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' => 'docx',
        'application/vnd.ms-excel' => 'xls', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' => 'xlsx',
        'text/csv' => 'csv', 'text/plain' => 'txt', 'application/zip' => 'zip',
    ];

    public static function maxBytes(): int
    {
        return max(1, (int)config('upload_max_mb', 8)) * 1024 * 1024;
    }

    private static function check(?array $f): void
    {
        if (!$f || !isset($f['error']) || is_array($f['error'])) {
            throw new DomainException('No file was uploaded.');
        }
        if ($f['error'] === UPLOAD_ERR_INI_SIZE || $f['error'] === UPLOAD_ERR_FORM_SIZE || ($f['size'] ?? 0) > self::maxBytes()) {
            throw new DomainException('File is too large. Maximum size is ' . (int)config('upload_max_mb', 8) . ' MB.');
        }
        if ($f['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) {
            throw new DomainException('Upload failed. Please try again.');
        }
        $ext = strtolower(pathinfo((string)$f['name'], PATHINFO_EXTENSION));
        if (preg_match('/^(php\d?|phtml|phar|pht|cgi|pl|py|sh|exe|js|htaccess|html?|svg)$/', $ext)) {
            throw new DomainException('This file type is not allowed.');
        }
    }

    public static function mime(string $path): string
    {
        $fi = new finfo(FILEINFO_MIME_TYPE);
        return (string)$fi->file($path);
    }

    /** Saves a public image under PUBLIC_ROOT/$dir. Returns the relative path (e.g. uploads/products/x.jpg). */
    public static function image(array $f, string $dir, int $maxW = 1600): string
    {
        self::check($f);
        $mime = self::mime($f['tmp_name']);
        if (!isset(self::IMAGE_MIMES[$mime]) || @getimagesize($f['tmp_name']) === false) {
            throw new DomainException('Upload a JPG, PNG, WEBP or GIF image.');
        }
        return self::storeImage($f['tmp_name'], $mime, $dir, $maxW, true);
    }

    /**
     * Downloads a public image (used by product import "Image URL" column).
     * Guards: http(s) only, public IP addresses only (no internal network),
     * no redirects, 15 s timeout, size limit, then the same validation and
     * GD re-encoding as a normal upload.
     */
    public static function imageFromUrl(string $url, string $dir, int $maxW = 1600): string
    {
        $parts = parse_url($url);
        $scheme = strtolower((string)($parts['scheme'] ?? ''));
        $host = (string)($parts['host'] ?? '');
        if (!in_array($scheme, ['http', 'https'], true) || $host === '' || isset($parts['user'])) {
            throw new DomainException('Image URL must be a public http(s) address.');
        }
        $ips = filter_var($host, FILTER_VALIDATE_IP) ? [$host] : (gethostbynamel($host) ?: []);
        if (!$ips) {
            throw new DomainException('Image host could not be resolved.');
        }
        foreach ($ips as $ip) {
            if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
                throw new DomainException('Image URL points to a private network address.');
            }
        }
        if (!function_exists('curl_init')) {
            throw new RuntimeException('The PHP cURL extension is needed to download images.');
        }
        // Temp file inside the CRM's own storage (works where open_basedir blocks the system temp folder).
        $tmpDir = is_dir(STORAGE_PATH . '/tmp') || @mkdir(STORAGE_PATH . '/tmp', 0750, true) ? STORAGE_PATH . '/tmp' : sys_get_temp_dir();
        $tmp = @tempnam($tmpDir, 'img');
        $fh = $tmp ? @fopen($tmp, 'wb') : false;
        if (!$fh) {
            throw new RuntimeException('No writable temporary folder for image downloads.');
        }
        $max = self::maxBytes();
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_FILE => $fh, CURLOPT_FOLLOWLOCATION => false, CURLOPT_TIMEOUT => 15, CURLOPT_CONNECTTIMEOUT => 8,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS, CURLOPT_USERAGENT => 'AvonFitnessCRM-image-import/1.0',
            CURLOPT_NOPROGRESS => false,
            CURLOPT_PROGRESSFUNCTION => static fn($c, $dlTotal, $dl) => $dl > $max ? 1 : 0,
        ]);
        $ok = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);
        fclose($fh);
        try {
            if (!$ok || $code !== 200) {
                throw new DomainException('Image download failed (' . ($err ?: 'HTTP ' . $code) . ').');
            }
            $mime = self::mime($tmp);
            if (!isset(self::IMAGE_MIMES[$mime]) || @getimagesize($tmp) === false) {
                throw new DomainException('The URL did not return a JPG, PNG, WEBP or GIF image.');
            }
            return self::storeImage($tmp, $mime, $dir, $maxW, false);
        } finally {
            if (is_file($tmp)) {
                @unlink($tmp);
            }
        }
    }

    /**
     * Validates a picture that is already stored under the public uploads folder
     * (for example an image pack extracted into public_html/uploads/products/).
     * Returns the normalised relative path, or null when it is missing or not an image.
     */
    public static function existingPublicImage(string $rel): ?string
    {
        $rel = ltrim(str_replace('\\', '/', trim($rel)), '/');
        if (!preg_match('#^uploads/[A-Za-z0-9_/-]+\.(?:jpe?g|png|webp|gif)$#i', $rel) || str_contains($rel, '//')) {
            return null;
        }
        $root = PUBLIC_ROOT !== '' ? PUBLIC_ROOT : (string)config('public_path', '');
        $full = rtrim($root, '/\\') . '/' . $rel;
        if (!is_file($full) || filesize($full) > self::maxBytes() || !isset(self::IMAGE_MIMES[self::mime($full)]) || @getimagesize($full) === false) {
            return null;
        }
        return $rel;
    }

    /** Resizes and re-encodes a validated image file into PUBLIC_ROOT/$dir. */
    private static function storeImage(string $source, string $mime, string $dir, int $maxW, bool $isUpload): string
    {
        $root = PUBLIC_ROOT !== '' ? PUBLIC_ROOT : (string)config('public_path', '');
        $target = rtrim($root, '/\\') . '/' . trim($dir, '/');
        if (!is_dir($target) && !@mkdir($target, 0755, true)) {
            throw new RuntimeException('Upload folder is not writable: ' . $dir);
        }
        $name = date('Ym') . '-' . bin2hex(random_bytes(10));
        if (!function_exists('imagecreatefromstring')) {
            $ext = self::IMAGE_MIMES[$mime];
            $isUpload ? move_uploaded_file($source, $target . '/' . $name . '.' . $ext) : copy($source, $target . '/' . $name . '.' . $ext);
            return trim($dir, '/') . '/' . $name . '.' . $ext;
        }
        $src = @imagecreatefromstring((string)file_get_contents($source));
        if (!$src) {
            throw new DomainException('The image could not be processed.');
        }
        $w = imagesx($src);
        $h = imagesy($src);
        if ($w > $maxW) {
            $nh = (int)round($h * $maxW / $w);
            $dst = imagecreatetruecolor($maxW, $nh);
            imagealphablending($dst, false);
            imagesavealpha($dst, true);
            imagecopyresampled($dst, $src, 0, 0, 0, 0, $maxW, $nh, $w, $h);
            imagedestroy($src);
            $src = $dst;
        }
        if ($mime === 'image/png' || $mime === 'image/gif') {
            imagesavealpha($src, true);
            $file = $name . '.png';
            imagepng($src, $target . '/' . $file, 7);
        } else {
            $file = $name . '.jpg';
            imagejpeg($src, $target . '/' . $file, 82);
        }
        imagedestroy($src);
        return trim($dir, '/') . '/' . $file;
    }

    public static function deletePublic(?string $rel): void
    {
        if (!$rel || !str_starts_with($rel, 'uploads/') || str_contains($rel, '..')) {
            return;
        }
        $root = PUBLIC_ROOT !== '' ? PUBLIC_ROOT : (string)config('public_path', '');
        $p = rtrim($root, '/\\') . '/' . $rel;
        if (is_file($p)) {
            @unlink($p);
        }
    }

    /** Stores a private document. Returns [stored_name, mime, size, original_name]. */
    public static function document(array $f): array
    {
        self::check($f);
        $mime = self::mime($f['tmp_name']);
        if ($mime === 'application/octet-stream' && strtolower(pathinfo((string)$f['name'], PATHINFO_EXTENSION)) === 'csv') {
            $mime = 'text/csv';
        }
        if (!isset(self::DOC_MIMES[$mime])) {
            throw new DomainException('Allowed files: PDF, images, Word, Excel, CSV, TXT and ZIP.');
        }
        $dir = STORAGE_PATH . '/uploads/' . date('Y/m');
        if (!is_dir($dir) && !@mkdir($dir, 0750, true)) {
            throw new RuntimeException('Attachment storage is not writable.');
        }
        $stored = date('Y/m') . '/' . bin2hex(random_bytes(16)) . '.' . self::DOC_MIMES[$mime];
        if (!move_uploaded_file($f['tmp_name'], STORAGE_PATH . '/uploads/' . $stored)) {
            throw new RuntimeException('Could not save the file.');
        }
        $orig = preg_replace('/[^\w.\- ()]+/u', '_', basename((string)$f['name'])) ?: 'file';
        return [$stored, $mime, (int)$f['size'], mb_substr($orig, 0, 255)];
    }
}
