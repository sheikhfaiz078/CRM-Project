<?php
declare(strict_types=1);

/**
 * Automatic database upgrades. Runs on the first request after new files are
 * uploaded (and from cron), so no phpMyAdmin step is needed. Every statement
 * is idempotent; a MySQL named lock stops two requests upgrading at once.
 */
final class Migrator
{
    public const VERSION = 9;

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
            if ($current < 4) {
                self::v4();
                setting_set('schema_version', '4');
            }
            if ($current < 5) {
                self::v5();
                setting_set('schema_version', '5');
            }
            if ($current < 6) {
                self::v6();
                setting_set('schema_version', '6');
            }
            if ($current < 7) {
                self::v7();
                setting_set('schema_version', '7');
            }
            if ($current < 8) {
                self::v8();
                setting_set('schema_version', '8');
            }
            if ($current < 9) {
                self::v9();
                setting_set('schema_version', '9');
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

    /**
     * v9 (Avon Fitness edition): settings defaults for the first-call deadline, the shared round-robin
     * counter (continuing from the old engine's last person), and a fresh first-call deadline for
     * leads created in the last 7 days that are still "New" and were never called. Older leads get
     * no deadline, so going live does not flood managers with alerts about old enquiries.
     */
    private static function v9(): void
    {
        foreach (['first_call_sla_hours' => '24', 'sla_on_reassign' => 'restart', 'sla_alert_admins' => '0'] as $k => $v) {
            DB::run('INSERT IGNORE INTO company_settings (setting_key, setting_value) VALUES (?, ?)', [$k, $v]);
        }
        $last = (int)setting('round_robin_last_user', '0');
        DB::run('INSERT IGNORE INTO round_robin_counters (pool_key, last_user_id, assigned, updated_at) VALUES (?, ?, 0, NOW())',
            ['all', $last && DB::val('SELECT 1 FROM users WHERE id = ?', [$last]) ? $last : null]);
        $hours = max(1, (int)setting('first_call_sla_hours', '24'));
        DB::run("INSERT INTO lead_first_call_sla (lead_id, assigned_to, assigned_at, due_at, status)
            SELECT l.id, l.assigned_to, NOW(), DATE_ADD(NOW(), INTERVAL $hours HOUR), 'open'
            FROM leads l JOIN lead_statuses s ON s.id = l.status_id
            WHERE l.deleted_at IS NULL AND l.assigned_to IS NOT NULL AND s.slug = 'new' AND l.created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
              AND NOT EXISTS (SELECT 1 FROM lead_first_call_sla f WHERE f.lead_id = l.id)
              AND NOT EXISTS (SELECT 1 FROM lead_call_logs c WHERE c.lead_id = l.id)");
    }

    /**
     * v8 (Avon Fitness edition): sales hierarchy (Team Leader role, team visibility), one fair
     * round-robin engine (per-pool counters locked in MySQL, pause, daily limits), call outcomes,
     * 24-hour first-call SLA with escalations, a WhatsApp notification queue, Meta Lead Ads queue,
     * imports and field mapping, and a cron run log. Only adds tables, columns and rows.
     */
    private static function v8(): void
    {
        $t = ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';

        // --- Hierarchy: Admin -> Manager -> Team Leader -> Executive (users.reports_to) ---
        DB::run("INSERT IGNORE INTO roles (name, slug, description, is_system) VALUES ('Team Leader', 'team_leader', 'Leads a group of sales executives: sees and assigns their leads, monitors first calls and follow-ups', 1)");
        DB::run("INSERT IGNORE INTO role_permissions (role_id, permission_id)
            SELECT r.id, p.id FROM roles r JOIN permissions p ON p.slug IN (
              'dashboard.view','leads.view','leads.create','leads.edit','leads.assign','pipeline.view','pipeline.move',
              'customers.view','customers.create','customers.edit','products.view','quotations.view','quotations.create','quotations.edit',
              'orders.view','followups.view','followups.manage','tasks.view','tasks.manage','team.view','team.performance','reports.leads','services.view','whatsapp.use')
            WHERE r.slug = 'team_leader'");
        // Managers see their own team (everyone who reports to them, at any depth), not every record.
        DB::run("DELETE rp FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
            WHERE r.slug = 'sales_manager' AND p.slug IN ('leads.view_all','customers.view_all','quotations.view_all','orders.view_all','followups.view_all','tasks.view_all')");

        foreach ([
            'lead_paused' => "ADD COLUMN lead_paused TINYINT(1) NOT NULL DEFAULT 0 AFTER in_round_robin",
            'daily_lead_limit' => "ADD COLUMN daily_lead_limit INT UNSIGNED NULL AFTER lead_paused",
        ] as $col => $ddl) {
            if (!self::hasColumn('users', $col)) {
                DB::run('ALTER TABLE users ' . $ddl);
            }
        }

        // --- One assignment engine: a counter row per pool, locked with SELECT ... FOR UPDATE ---
        DB::run("CREATE TABLE IF NOT EXISTS round_robin_counters (
            pool_key      VARCHAR(60)  NOT NULL,
            last_user_id  INT UNSIGNED NULL,
            assigned      INT UNSIGNED NOT NULL DEFAULT 0,
            updated_at    DATETIME     NULL,
            PRIMARY KEY (pool_key)
        )$t");
        foreach (['Facebook Ads', 'Instagram Ads', 'Website', 'QR Code', 'WhatsApp', 'Manual Entry', 'CSV Import', 'External API'] as $i => $name) {
            DB::run('INSERT IGNORE INTO lead_sources (name, is_active, sort_order) VALUES (?, 1, ?)', [$name, 50 + $i]);
        }

        // --- Calls: attempted vs connected ---
        DB::run("CREATE TABLE IF NOT EXISTS lead_call_logs (
            id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            lead_id     INT UNSIGNED NOT NULL,
            user_id     INT UNSIGNED NULL,
            outcome     ENUM('connected','not_answered','busy','switched_off','not_reachable','wrong_number','call_back_later') NOT NULL,
            connected   TINYINT(1)   NOT NULL DEFAULT 0,
            notes       VARCHAR(1000) NULL,
            called_at   DATETIME     NOT NULL,
            created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_lcl_lead (lead_id, called_at),
            KEY idx_lcl_user (user_id, called_at),
            CONSTRAINT fk_lcl_lead FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE CASCADE,
            CONSTRAINT fk_lcl_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
        )$t");

        // --- First-call SLA: one row per assignment; the first call attempt closes it ---
        DB::run("CREATE TABLE IF NOT EXISTS lead_first_call_sla (
            id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            lead_id          INT UNSIGNED NOT NULL,
            assigned_to      INT UNSIGNED NULL,
            assigned_at      DATETIME     NOT NULL,
            due_at           DATETIME     NOT NULL,
            status           ENUM('open','met','overdue','closed') NOT NULL DEFAULT 'open',
            first_attempt_at DATETIME     NULL,
            call_log_id      BIGINT UNSIGNED NULL,
            overdue_at       DATETIME     NULL,
            closed_reason    VARCHAR(100) NULL,
            created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_sla_due (status, due_at),
            KEY idx_sla_lead (lead_id, status),
            KEY idx_sla_owner (assigned_to, status),
            CONSTRAINT fk_sla_lead FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE CASCADE,
            CONSTRAINT fk_sla_user FOREIGN KEY (assigned_to) REFERENCES users (id) ON DELETE SET NULL
        )$t");
        DB::run("CREATE TABLE IF NOT EXISTS lead_escalations (
            id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            lead_id     INT UNSIGNED NOT NULL,
            sla_id      BIGINT UNSIGNED NULL,
            level       ENUM('team_leader','manager','admin') NOT NULL,
            user_id     INT UNSIGNED NULL,
            channel     ENUM('in_app','whatsapp') NOT NULL,
            note        VARCHAR(255) NULL,
            created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uq_esc (sla_id, user_id, channel),
            KEY idx_esc_lead (lead_id),
            CONSTRAINT fk_esc_lead FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE CASCADE,
            CONSTRAINT fk_esc_sla FOREIGN KEY (sla_id) REFERENCES lead_first_call_sla (id) ON DELETE CASCADE,
            CONSTRAINT fk_esc_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
        )$t");

        // --- WhatsApp notifications to staff: queued, retried, status from the delivery webhook ---
        DB::run("CREATE TABLE IF NOT EXISTS whatsapp_notification_queue (
            id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            dedupe_key       VARCHAR(120) NOT NULL,
            lead_id          INT UNSIGNED NULL,
            user_id          INT UNSIGNED NULL,
            phone            VARCHAR(20)  NOT NULL,
            template_name    VARCHAR(250) NOT NULL,
            params           TEXT         NOT NULL,
            status           ENUM('pending','sent','failed','cancelled') NOT NULL DEFAULT 'pending',
            attempts         TINYINT UNSIGNED NOT NULL DEFAULT 0,
            next_attempt_at  DATETIME     NOT NULL,
            wa_message_id    VARCHAR(80)  NULL,
            last_error       VARCHAR(500) NULL,
            sent_at          DATETIME     NULL,
            created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uq_wnq_dedupe (dedupe_key),
            KEY idx_wnq_due (status, next_attempt_at),
            KEY idx_wnq_lead (lead_id),
            CONSTRAINT fk_wnq_lead FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE SET NULL,
            CONSTRAINT fk_wnq_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
        )$t");

        // --- Meta Lead Ads: queue of webhook events, one import per Meta lead id, pages, forms, field mapping ---
        DB::run("CREATE TABLE IF NOT EXISTS meta_webhook_events (
            id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            leadgen_id       VARCHAR(40)  NOT NULL,
            page_id          VARCHAR(40)  NULL,
            form_id          VARCHAR(40)  NULL,
            ad_id            VARCHAR(40)  NULL,
            adgroup_id       VARCHAR(40)  NULL,
            meta_created_at  DATETIME     NULL,
            via              ENUM('webhook','reconcile','manual','test') NOT NULL DEFAULT 'webhook',
            status           ENUM('pending','processing','imported','duplicate','failed') NOT NULL DEFAULT 'pending',
            attempts         TINYINT UNSIGNED NOT NULL DEFAULT 0,
            next_attempt_at  DATETIME     NOT NULL,
            last_error       VARCHAR(500) NULL,
            lead_id          INT UNSIGNED NULL,
            payload          TEXT         NULL,
            received_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
            processed_at     DATETIME     NULL,
            PRIMARY KEY (id),
            KEY idx_mwe_due (status, next_attempt_at),
            KEY idx_mwe_leadgen (leadgen_id),
            KEY idx_mwe_received (received_at)
        )$t");
        DB::run("CREATE TABLE IF NOT EXISTS meta_lead_imports (
            leadgen_id       VARCHAR(40)  NOT NULL,
            lead_id          INT UNSIGNED NULL,
            page_id          VARCHAR(40)  NULL,
            form_id          VARCHAR(40)  NULL,
            ad_id            VARCHAR(40)  NULL,
            adset_id         VARCHAR(40)  NULL,
            campaign_id      VARCHAR(40)  NULL,
            campaign_name    VARCHAR(200) NULL,
            adset_name       VARCHAR(200) NULL,
            ad_name          VARCHAR(200) NULL,
            platform         ENUM('facebook','instagram','unknown') NOT NULL DEFAULT 'unknown',
            meta_created_at  DATETIME     NULL,
            field_data       TEXT         NULL,
            imported_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (leadgen_id),
            KEY idx_mli_lead (lead_id),
            KEY idx_mli_imported (imported_at),
            KEY idx_mli_form (form_id),
            CONSTRAINT fk_mli_lead FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE SET NULL
        )$t");
        DB::run("CREATE TABLE IF NOT EXISTS meta_pages (
            page_id          VARCHAR(40)  NOT NULL,
            name             VARCHAR(200) NULL,
            access_token     TEXT         NULL,
            subscribed       TINYINT(1)   NOT NULL DEFAULT 0,
            synced_at        DATETIME     NULL,
            PRIMARY KEY (page_id)
        )$t");
        DB::run("CREATE TABLE IF NOT EXISTS meta_lead_forms (
            form_id          VARCHAR(40)  NOT NULL,
            page_id          VARCHAR(40)  NULL,
            name             VARCHAR(200) NULL,
            status           VARCHAR(30)  NULL,
            leads_count      INT UNSIGNED NULL,
            questions        TEXT         NULL,
            last_lead_time   DATETIME     NULL,
            synced_at        DATETIME     NULL,
            PRIMARY KEY (form_id),
            KEY idx_mlf_page (page_id)
        )$t");
        DB::run("CREATE TABLE IF NOT EXISTS meta_field_mappings (
            id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
            form_id    VARCHAR(40)  NOT NULL DEFAULT '',
            meta_field VARCHAR(150) NOT NULL,
            crm_field  VARCHAR(40)  NOT NULL,
            PRIMARY KEY (id),
            UNIQUE KEY uq_mfm (form_id, meta_field)
        )$t");
        // Default mapping for every form ('' = all forms); forms can override per question.
        foreach ([
            'full_name' => 'full_name', 'first_name' => 'first_name', 'last_name' => 'last_name', 'phone_number' => 'mobile', 'phone' => 'mobile',
            'email' => 'email', 'city' => 'city', 'state' => 'state', 'zip_code' => 'pincode', 'post_code' => 'pincode', 'company_name' => 'company_name',
            'street_address' => 'address', 'job_title' => 'business_category',
        ] as $meta => $crm) {
            DB::run("INSERT IGNORE INTO meta_field_mappings (form_id, meta_field, crm_field) VALUES ('', ?, ?)", [$meta, $crm]);
        }
        foreach (['product_interest_id' => "ADD COLUMN product_interest_id INT UNSIGNED NULL AFTER requirement"] as $col => $ddl) {
            if (!self::hasColumn('leads', $col)) {
                DB::run('ALTER TABLE leads ' . $ddl);
                DB::run('ALTER TABLE leads ADD CONSTRAINT fk_leads_product_interest FOREIGN KEY (product_interest_id) REFERENCES products (id) ON DELETE SET NULL');
            }
        }

        // --- Cron run log ---
        DB::run("CREATE TABLE IF NOT EXISTS cron_execution_logs (
            id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            job          VARCHAR(40)  NOT NULL,
            started_at   DATETIME     NOT NULL,
            finished_at  DATETIME     NULL,
            status       ENUM('running','ok','failed','skipped') NOT NULL DEFAULT 'running',
            summary      VARCHAR(500) NULL,
            error        VARCHAR(1000) NULL,
            PRIMARY KEY (id),
            KEY idx_cel_job (job, started_at)
        )$t");
    }

    /**
     * v7 (Avon Fitness edition): proforma invoices (from an order, a frozen copy of its items and
     * totals) and GST credit / debit notes against a tax invoice (they adjust what is owed).
     */
    private static function v7(): void
    {
        DB::run("CREATE TABLE IF NOT EXISTS proforma_invoices (
            id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
            proforma_number  VARCHAR(30)  NOT NULL,
            order_id         INT UNSIGNED NOT NULL,
            customer_id      INT UNSIGNED NOT NULL,
            proforma_date    DATE         NOT NULL,
            valid_until      DATE         NULL,
            status           ENUM('issued','cancelled') NOT NULL DEFAULT 'issued',
            bill_name        VARCHAR(150) NOT NULL,
            bill_company     VARCHAR(150) NULL,
            bill_address     TEXT         NULL,
            bill_state_code  CHAR(2)      NULL,
            bill_gstin       VARCHAR(15)  NULL,
            bill_phone       VARCHAR(20)  NULL,
            bill_email       VARCHAR(150) NULL,
            ship_address     TEXT         NULL,
            place_of_supply  CHAR(2)      NOT NULL,
            supply_type      ENUM('intra','inter') NOT NULL,
            subtotal         DECIMAL(14,2) NOT NULL DEFAULT 0.00,
            discount_total   DECIMAL(14,2) NOT NULL DEFAULT 0.00,
            charges_total    DECIMAL(14,2) NOT NULL DEFAULT 0.00,
            taxable_amount   DECIMAL(14,2) NOT NULL DEFAULT 0.00,
            cgst_amount      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
            sgst_amount      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
            igst_amount      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
            tax_total        DECIMAL(14,2) NOT NULL DEFAULT 0.00,
            round_off        DECIMAL(6,2)  NOT NULL DEFAULT 0.00,
            grand_total      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
            items_json       MEDIUMTEXT   NOT NULL,
            notes            TEXT         NULL,
            cancelled_reason VARCHAR(255) NULL,
            created_by       INT UNSIGNED NULL,
            created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uq_pi_number (proforma_number),
            KEY idx_pi_order (order_id),
            CONSTRAINT fk_pi_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE RESTRICT,
            CONSTRAINT fk_pi_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE RESTRICT,
            CONSTRAINT fk_pi_user FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        DB::run("CREATE TABLE IF NOT EXISTS invoice_notes (
            id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
            note_number      VARCHAR(30)  NOT NULL,
            note_type        ENUM('credit','debit') NOT NULL,
            invoice_id       INT UNSIGNED NOT NULL,
            order_id         INT UNSIGNED NOT NULL,
            customer_id      INT UNSIGNED NOT NULL,
            note_date        DATE         NOT NULL,
            reason           VARCHAR(255) NOT NULL,
            gst_rate         DECIMAL(5,2) NOT NULL,
            taxable_amount   DECIMAL(14,2) NOT NULL,
            cgst_amount      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
            sgst_amount      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
            igst_amount      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
            total            DECIMAL(14,2) NOT NULL,
            status           ENUM('issued','cancelled') NOT NULL DEFAULT 'issued',
            cancelled_reason VARCHAR(255) NULL,
            created_by       INT UNSIGNED NULL,
            created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uq_note_number (note_number),
            KEY idx_note_invoice (invoice_id),
            KEY idx_note_date (note_date),
            CONSTRAINT fk_note_invoice FOREIGN KEY (invoice_id) REFERENCES invoices (id) ON DELETE RESTRICT,
            CONSTRAINT fk_note_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE RESTRICT,
            CONSTRAINT fk_note_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE RESTRICT,
            CONSTRAINT fk_note_user FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    }

    /**
     * v6 (Avon Fitness edition): QR enquiry codes. Each code opens a short public enquiry form
     * (/q/CODE) that creates a lead with its campaign and source, and counts scans and leads.
     */
    private static function v6(): void
    {
        DB::run("CREATE TABLE IF NOT EXISTS qr_codes (
            id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
            code          VARCHAR(16)  NOT NULL,
            name          VARCHAR(150) NOT NULL,
            location      VARCHAR(150) NULL,
            campaign_id   INT UNSIGNED NULL,
            source_id     INT UNSIGNED NULL,
            assign_to     INT UNSIGNED NULL,
            headline      VARCHAR(150) NULL,
            intro         VARCHAR(500) NULL,
            thank_you     VARCHAR(500) NULL,
            is_active     TINYINT(1)   NOT NULL DEFAULT 1,
            scans         INT UNSIGNED NOT NULL DEFAULT 0,
            leads         INT UNSIGNED NOT NULL DEFAULT 0,
            last_scan_at  DATETIME     NULL,
            created_by    INT UNSIGNED NULL,
            created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at    DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uq_qr_code (code),
            KEY idx_qr_campaign (campaign_id),
            CONSTRAINT fk_qr_campaign FOREIGN KEY (campaign_id) REFERENCES campaigns (id) ON DELETE SET NULL,
            CONSTRAINT fk_qr_source FOREIGN KEY (source_id) REFERENCES lead_sources (id) ON DELETE SET NULL,
            CONSTRAINT fk_qr_assign FOREIGN KEY (assign_to) REFERENCES users (id) ON DELETE SET NULL,
            CONSTRAINT fk_qr_user FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        DB::run("INSERT IGNORE INTO lead_sources (name, is_active, sort_order) VALUES ('QR Code', 1, 45)");
    }

    /**
     * v5 (Avon Fitness edition): product pricing. Minimum/maximum selling prices on products, pricing
     * rules (product or category, customer or customer category, quantity band, fixed price or
     * discount, promotion dates), price flags on quotations, and the pricing.manage permission.
     */
    private static function v5(): void
    {
        foreach (['min_selling_price' => 'AFTER selling_price', 'max_selling_price' => 'AFTER min_selling_price'] as $col => $pos) {
            if (!self::hasColumn('products', $col)) {
                DB::run("ALTER TABLE products ADD COLUMN $col DECIMAL(14,2) NULL $pos");
            }
        }
        DB::run("CREATE TABLE IF NOT EXISTS product_price_rules (
            id                INT UNSIGNED NOT NULL AUTO_INCREMENT,
            name              VARCHAR(120) NOT NULL,
            product_id        INT UNSIGNED NULL,
            category_id       INT UNSIGNED NULL,
            customer_id       INT UNSIGNED NULL,
            customer_category VARCHAR(40)  NULL,
            min_qty           DECIMAL(12,3) NOT NULL DEFAULT 1,
            max_qty           DECIMAL(12,3) NULL,
            price             DECIMAL(14,2) NULL,
            discount_percent  DECIMAL(5,2)  NULL,
            is_promotion      TINYINT(1)   NOT NULL DEFAULT 0,
            starts_on         DATE         NULL,
            ends_on           DATE         NULL,
            is_active         TINYINT(1)   NOT NULL DEFAULT 1,
            created_by        INT UNSIGNED NULL,
            created_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at        DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_ppr_product (product_id),
            KEY idx_ppr_category (category_id),
            KEY idx_ppr_customer (customer_id),
            KEY idx_ppr_active (is_active, starts_on, ends_on),
            CONSTRAINT fk_ppr_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE,
            CONSTRAINT fk_ppr_category FOREIGN KEY (category_id) REFERENCES product_categories (id) ON DELETE CASCADE,
            CONSTRAINT fk_ppr_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE CASCADE,
            CONSTRAINT fk_ppr_user FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        if (!self::hasColumn('quotations', 'price_flags')) {
            DB::run('ALTER TABLE quotations ADD COLUMN price_flags TEXT NULL');
        }
        DB::run("INSERT IGNORE INTO permissions (slug, module, label, sort_order) VALUES ('pricing.manage', 'products', 'Manage pricing rules and minimum/maximum prices', 44)");
        DB::run("INSERT IGNORE INTO role_permissions (role_id, permission_id)
            SELECT r.id, p.id FROM roles r JOIN permissions p ON p.slug = 'pricing.manage' WHERE r.slug IN ('admin', 'sales_manager')");
    }

    /** v4 (Avon Fitness edition): territory on staff profiles. */
    private static function v4(): void
    {
        if (!self::hasColumn('users', 'territory')) {
            DB::run('ALTER TABLE users ADD COLUMN territory VARCHAR(200) NULL AFTER department');
        }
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
