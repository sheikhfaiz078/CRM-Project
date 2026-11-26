<?php
/**
 * GymSales CRM configuration TEMPLATE.
 *
 * install.php writes the real file (config.php) for you. To configure by hand,
 * copy this file to config.php in the same folder and fill in the values.
 * Never place config.php inside a web-accessible folder without the
 * accompanying .htaccess "Require all denied" rule.
 */
return [
    'db' => [
        'host' => 'localhost',          // Hostinger: usually "localhost"
        'port' => 3306,
        'name' => 'u123456789_gymcrm',  // database name from hPanel
        'user' => 'u123456789_gymcrm',  // database user from hPanel
        'pass' => 'CHANGE-ME',
    ],
    // 64 hex characters. Used to encrypt stored API credentials and sign tokens.
    // Generate one with: php -r "echo bin2hex(random_bytes(32));"
    'app_key' => 'CHANGE-ME-64-HEX-CHARACTERS',

    // Full public URL of the CRM without trailing slash, e.g. https://crm.example.com
    // Used in e-mails, cron jobs and shared quotation links.
    'app_url' => 'https://crm.example.com',

    // Absolute path to the public folder (public_html or the sub-folder holding index.php).
    'public_path' => '/home/u123456789/domains/example.com/public_html',

    'pretty_urls' => true,    // false = use index.php?r=module/action when mod_rewrite is unavailable
    'force_https' => true,    // redirect http:// to https:// and mark cookies Secure
    'debug'       => false,   // NEVER true in production
    'timezone'    => 'Asia/Kolkata',
    'session_name'=> 'gymcrm_sid',
    'upload_max_mb' => 8,

    // Secret used by cron/reminders.php when it is triggered over HTTP instead of CLI.
    'cron_key' => 'CHANGE-ME-RANDOM',
];
