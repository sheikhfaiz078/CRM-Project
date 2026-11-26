<?php
declare(strict_types=1);

/**
 * Automatic database upgrades. Runs on the first request after new files are
 * uploaded (and from cron), so no phpMyAdmin step is needed. Every statement
 * is idempotent; a MySQL named lock stops two requests upgrading at once.
 */
final class Migrator
{
    public const VERSION = 3;

    public static function run(): void
    {
        if ((int)setting('schema_version', '1') >= self::VERSION) {
            return;
        }
        if (!(int)DB::val("SELECT GET_LOCK('gymcrm_schema', 15)")) {
            return;
        }
        try {
            setting('__reset');
            $current = (int)setting('schema_version', '1');
            if ($current < 2) {
                self::v2();
                setting_set('schema_version', '2');
            }
            if ($current < 3) {
                self::v3();
                setting_set('schema_version', '3');
            }
        } catch (Throwable $e) {
            app_log('error', 'Database upgrade failed: ' . $e->getMessage());
        } finally {
            DB::val("SELECT RELEASE_LOCK('gymcrm_schema')");
        }
    }

    private static function hasColumn(string $table, string $column): bool
    {
        return (bool)DB::val('SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?', [$table, $column]);
    }

    private static function hasIndex(string $table, string $index): bool
    {
        return (bool)DB::val('SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?', [$table, $index]);
    }

    /** v3: photos, voice notes, documents, locations and reactions on WhatsApp messages. */
    private static function v3(): void
    {
        $cols = [
            'media_type' => 'ADD COLUMN media_type VARCHAR(20) NULL AFTER body',
            'media_id' => 'ADD COLUMN media_id VARCHAR(160) NULL AFTER media_type',
            'media_mime' => 'ADD COLUMN media_mime VARCHAR(100) NULL AFTER media_id',
            'media_name' => 'ADD COLUMN media_name VARCHAR(255) NULL AFTER media_mime',
            'media_path' => 'ADD COLUMN media_path VARCHAR(255) NULL AFTER media_name',
            'media_size' => 'ADD COLUMN media_size INT UNSIGNED NULL AFTER media_path',
        ];
        foreach ($cols as $col => $ddl) {
            if (!self::hasColumn('whatsapp_messages', $col)) {
                DB::run('ALTER TABLE whatsapp_messages ' . $ddl);
            }
        }
    }

    /** v2: WhatsApp automation (contacts, Meta templates, automations, runs) and team alerts. */
    private static function v2(): void
    {
        DB::run("CREATE TABLE IF NOT EXISTS wa_contacts (
            wa_id            VARCHAR(20)  NOT NULL,
            lead_id          INT UNSIGNED NULL,
            customer_id      INT UNSIGNED NULL,
            user_id          INT UNSIGNED NULL,
            profile_name     VARCHAR(120) NULL,
            last_inbound_at  DATETIME     NULL,
            last_outbound_at DATETIME     NULL,
            last_message_at  DATETIME     NULL,
            unread           INT          NOT NULL DEFAULT 0,
            opted_out_at     DATETIME     NULL,
            bot_prompted_at  DATETIME     NULL,
            human_reply_at   DATETIME     NULL,
            created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at       DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (wa_id),
            KEY idx_wac_lead (lead_id),
            KEY idx_wac_customer (customer_id),
            KEY idx_wac_last (last_message_at),
            CONSTRAINT fk_wac_lead FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE SET NULL,
            CONSTRAINT fk_wac_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE SET NULL,
            CONSTRAINT fk_wac_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        DB::run("CREATE TABLE IF NOT EXISTS wa_templates (
            id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
            meta_id         VARCHAR(40)  NULL,
            name            VARCHAR(250) NOT NULL,
            language        VARCHAR(15)  NOT NULL DEFAULT 'en',
            category        VARCHAR(20)  NOT NULL DEFAULT 'UTILITY',
            status          VARCHAR(20)  NOT NULL DEFAULT 'DRAFT',
            body            TEXT         NOT NULL,
            footer          VARCHAR(60)  NULL,
            param_count     TINYINT      NOT NULL DEFAULT 0,
            default_params  TEXT         NULL,
            rejected_reason VARCHAR(255) NULL,
            synced_at       DATETIME     NULL,
            created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at      DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uq_wat_name_lang (name, language)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        DB::run("CREATE TABLE IF NOT EXISTS wa_automations (
            id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
            name           VARCHAR(120) NOT NULL,
            trigger_event  VARCHAR(40)  NOT NULL,
            conditions     TEXT         NULL,
            is_active      TINYINT(1)   NOT NULL DEFAULT 0,
            stop_on_reply  TINYINT(1)   NOT NULL DEFAULT 1,
            stop_on_closed TINYINT(1)   NOT NULL DEFAULT 1,
            preset         VARCHAR(40)  NULL,
            created_by     INT UNSIGNED NULL,
            created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at     DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_waa_trigger (trigger_event, is_active),
            CONSTRAINT fk_waa_user FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        DB::run("CREATE TABLE IF NOT EXISTS wa_automation_steps (
            id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
            automation_id INT UNSIGNED NOT NULL,
            sort_order    INT          NOT NULL DEFAULT 0,
            delay_value   INT          NOT NULL DEFAULT 0,
            delay_unit    ENUM('minutes','hours','days') NOT NULL DEFAULT 'minutes',
            action        VARCHAR(30)  NOT NULL DEFAULT 'send_contact',
            template_id   INT UNSIGNED NULL,
            params        TEXT         NULL,
            recipient     VARCHAR(20)  NOT NULL DEFAULT 'contact',
            message       VARCHAR(500) NULL,
            PRIMARY KEY (id),
            KEY idx_was_auto (automation_id, sort_order),
            CONSTRAINT fk_was_auto FOREIGN KEY (automation_id) REFERENCES wa_automations (id) ON DELETE CASCADE,
            CONSTRAINT fk_was_tpl FOREIGN KEY (template_id) REFERENCES wa_templates (id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        DB::run("CREATE TABLE IF NOT EXISTS wa_runs (
            id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            automation_id INT UNSIGNED NOT NULL,
            dedupe_key    VARCHAR(80)  NOT NULL,
            lead_id       INT UNSIGNED NULL,
            customer_id   INT UNSIGNED NULL,
            ref_type      VARCHAR(20)  NULL,
            ref_id        INT UNSIGNED NULL,
            next_step     INT          NOT NULL DEFAULT 0,
            next_run_at   DATETIME     NULL,
            status        ENUM('active','done','stopped','failed') NOT NULL DEFAULT 'active',
            stop_reason   VARCHAR(160) NULL,
            sent_count    INT          NOT NULL DEFAULT 0,
            started_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at    DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uq_war_dedupe (dedupe_key),
            KEY idx_war_due (status, next_run_at),
            KEY idx_war_lead (lead_id, status),
            KEY idx_war_customer (customer_id, status),
            CONSTRAINT fk_war_auto FOREIGN KEY (automation_id) REFERENCES wa_automations (id) ON DELETE CASCADE,
            CONSTRAINT fk_war_lead FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE CASCADE,
            CONSTRAINT fk_war_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        $cols = [
            'wa_id' => 'ADD COLUMN wa_id VARCHAR(20) NULL AFTER phone',
            'user_id' => 'ADD COLUMN user_id INT UNSIGNED NULL AFTER customer_id',
            'run_id' => 'ADD COLUMN run_id BIGINT UNSIGNED NULL AFTER template_id',
            'source' => "ADD COLUMN source VARCHAR(20) NULL AFTER channel",
            'template_name' => 'ADD COLUMN template_name VARCHAR(250) NULL AFTER template_id',
        ];
        foreach ($cols as $col => $ddl) {
            if (!self::hasColumn('whatsapp_messages', $col)) {
                DB::run('ALTER TABLE whatsapp_messages ' . $ddl);
            }
        }
        if (!self::hasIndex('whatsapp_messages', 'idx_wm_waid')) {
            DB::run('ALTER TABLE whatsapp_messages ADD KEY idx_wm_waid (wa_id, id)');
        }
        foreach (DB::all('SELECT id, phone FROM whatsapp_messages WHERE wa_id IS NULL LIMIT 20000') as $m) {
            DB::run('UPDATE whatsapp_messages SET wa_id = ? WHERE id = ?', [mb_substr(wa_number($m['phone']), 0, 20), $m['id']]);
        }
        if (!self::hasColumn('users', 'wa_alerts')) {
            DB::run('ALTER TABLE users ADD COLUMN wa_alerts TINYINT(1) NOT NULL DEFAULT 1 AFTER phone');
        }

        DB::run("INSERT IGNORE INTO permissions (slug, module, label, sort_order) VALUES
            ('whatsapp.manage', 'communication', 'Connect WhatsApp, manage automations and Meta templates', 162),
            ('whatsapp.inbox_all', 'communication', 'See every WhatsApp conversation (not only own leads)', 163)");
        DB::run("INSERT IGNORE INTO role_permissions (role_id, permission_id)
            SELECT r.id, p.id FROM roles r JOIN permissions p ON p.slug IN ('whatsapp.manage', 'whatsapp.inbox_all') WHERE r.slug = 'admin'");
        DB::run("INSERT IGNORE INTO role_permissions (role_id, permission_id)
            SELECT r.id, p.id FROM roles r JOIN permissions p ON p.slug = 'whatsapp.inbox_all' WHERE r.slug = 'sales_manager'");
        DB::run("INSERT IGNORE INTO lead_sources (name) SELECT 'WhatsApp' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM lead_sources WHERE name = 'WhatsApp')");
    }
}
