<?php
/**
 * GymSales CRM – front controller.
 * All requests are routed here by .htaccess. Application code lives in
 * crm_app/ which should sit OUTSIDE public_html (one level up).
 */
declare(strict_types=1);

define('PUBLIC_ROOT', __DIR__);

$candidates = [
    __DIR__ . '/../crm_app/bootstrap.php',      // recommended: crm_app next to public_html
    __DIR__ . '/../../crm_app/bootstrap.php',   // CRM installed in a sub-folder of public_html
    __DIR__ . '/crm_app/bootstrap.php',         // fallback: inside public_html (protected by .htaccess)
];
foreach ($candidates as $file) {
    if (is_file($file)) {
        require $file;
        App::run();
        exit;
    }
}
http_response_code(500);
echo 'Application folder "crm_app" not found. See docs/INSTALLATION.md.';
