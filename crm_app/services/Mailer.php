<?php
declare(strict_types=1);

/**
 * Minimal mailer: PHP mail() (works on Hostinger) or authenticated SMTP
 * (Hostinger mail: smtp.hostinger.com, port 465 SSL or 587 TLS).
 */
final class Mailer
{
    public static function send(string $to, string $subject, string $html): void
    {
        if (!filter_var($to, FILTER_VALIDATE_EMAIL)) {
            throw new InvalidArgumentException('Invalid recipient address.');
        }
        $fromEmail = (string)setting('mail_from_email', '') ?: (string)setting('company_email', '');
        $fromName = (string)setting('mail_from_name', '') ?: (string)setting('company_name', 'CRM');
        if ($fromEmail === '') {
            throw new RuntimeException('Set a "From" e-mail address in Settings → E-mail before sending mail.');
        }
        $subject = str_replace(["\r", "\n"], '', $subject);
        $fromName = str_replace(["\r", "\n", '"'], '', $fromName);
        $body = self::wrap($subject, $html);

        if (setting('mail_driver', 'mail') === 'smtp') {
            self::smtp($to, $subject, $body, $fromEmail, $fromName);
            return;
        }
        $headers = [
            'MIME-Version: 1.0',
            'Content-Type: text/html; charset=UTF-8',
            'From: "' . $fromName . '" <' . $fromEmail . '>',
            'Reply-To: ' . $fromEmail,
            'X-Mailer: AvonFitnessCRM',
        ];
        $encodedSubject = '=?UTF-8?B?' . base64_encode($subject) . '?=';
        if (!@mail($to, $encodedSubject, $body, implode("\r\n", $headers), '-f' . $fromEmail)) {
            throw new RuntimeException('PHP mail() could not send the message. Configure SMTP in Settings → E-mail.');
        }
    }

    private static function wrap(string $title, string $html): string
    {
        $company = e(setting('company_name', 'CRM'));
        return '<!doctype html><html><body style="margin:0;background:#F8F5EF;font-family:Arial,sans-serif;color:#292720">'
            . '<div style="max-width:560px;margin:24px auto;background:#fff;border:1px solid #E9E1D5;border-radius:12px;padding:28px">'
            . '<div style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#B99B72;margin-bottom:12px">' . $company . '</div>'
            . '<h2 style="margin:0 0 16px;font-size:20px">' . e($title) . '</h2><div style="color:#68645B;font-size:14px;line-height:1.6">' . $html . '</div>'
            . '</div></body></html>';
    }

    private static function smtp(string $to, string $subject, string $body, string $fromEmail, string $fromName): void
    {
        $host = (string)setting('smtp_host', '');
        $port = (int)setting('smtp_port', '465');
        $secure = (string)setting('smtp_secure', 'ssl');
        $user = (string)setting('smtp_user', '');
        $pass = decrypt_secret((string)setting('smtp_pass', ''));
        if ($host === '') {
            throw new RuntimeException('SMTP host is not configured.');
        }
        $remote = ($secure === 'ssl' ? 'ssl://' : 'tcp://') . $host . ':' . $port;
        $ctx = stream_context_create(['ssl' => ['verify_peer' => true, 'verify_peer_name' => true]]);
        $fp = @stream_socket_client($remote, $errno, $errstr, 15, STREAM_CLIENT_CONNECT, $ctx);
        if (!$fp) {
            throw new RuntimeException('SMTP connection failed: ' . $errstr);
        }
        stream_set_timeout($fp, 15);
        $read = static function () use ($fp): string {
            $data = '';
            while (($line = fgets($fp, 515)) !== false) {
                $data .= $line;
                if (isset($line[3]) && $line[3] === ' ') {
                    break;
                }
            }
            return $data;
        };
        $cmd = static function (string $c, array $okCodes) use ($fp, $read): string {
            if ($c !== '') {
                fwrite($fp, $c . "\r\n");
            }
            $r = $read();
            if (!in_array((int)substr($r, 0, 3), $okCodes, true)) {
                throw new RuntimeException('SMTP error: ' . trim($r));
            }
            return $r;
        };
        $ehloHost = parse_url((string)config('app_url', ''), PHP_URL_HOST) ?: 'localhost';
        $cmd('', [220]);
        $cmd('EHLO ' . $ehloHost, [250]);
        if ($secure === 'tls') {
            $cmd('STARTTLS', [220]);
            if (!stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT | STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT)) {
                throw new RuntimeException('Could not start TLS with the SMTP server.');
            }
            $cmd('EHLO ' . $ehloHost, [250]);
        }
        if ($user !== '') {
            $cmd('AUTH LOGIN', [334]);
            $cmd(base64_encode($user), [334]);
            $cmd(base64_encode($pass), [235]);
        }
        $cmd('MAIL FROM:<' . $fromEmail . '>', [250]);
        $cmd('RCPT TO:<' . $to . '>', [250, 251]);
        $cmd('DATA', [354]);
        $headers = 'Date: ' . date('r') . "\r\n"
            . 'From: "' . $fromName . '" <' . $fromEmail . ">\r\n"
            . 'To: <' . $to . ">\r\n"
            . 'Subject: =?UTF-8?B?' . base64_encode($subject) . "?=\r\n"
            . 'Message-ID: <' . bin2hex(random_bytes(8)) . '@' . $ehloHost . ">\r\n"
            . "MIME-Version: 1.0\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n";
        $data = $headers . "\r\n" . chunk_split(base64_encode($body)) . "\r\n.";
        $cmd($data, [250]);
        fwrite($fp, "QUIT\r\n");
        fclose($fp);
    }
}
