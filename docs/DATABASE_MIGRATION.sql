-- =====================================================================================
-- Avon Fitness CRM – database upgrade v8 + v9 (Hostinger PHP + MySQL edition)
-- Date: 2026-12-01
--
-- YOU NORMALLY DO NOT NEED THIS FILE. The CRM upgrades its own database automatically on the
-- first page load (or cron run) after the new files are uploaded (crm_app/services/Migrator.php,
-- versions 8 and 9). Use this file only if the automatic upgrade cannot run, for example to apply
-- it by hand in phpMyAdmin on a staging copy first.
--
-- Safe by design:
--   * only ADDS tables, columns, indexes and rows; nothing is dropped or deleted except the
--     six "view all" permissions removed from the Sales Manager role (managers now see their own
--     team; see DATABASE_ROLLBACK_GUIDE.md to give them back);
--   * every statement can run twice without harm (IF NOT EXISTS / INSERT IGNORE);
--   * written for MariaDB 10.4+ (what Hostinger provides as "MySQL"). On MySQL 8 remove the words
--     "IF NOT EXISTS" from the two ALTER TABLE ... ADD COLUMN lines and run them only once.
--
-- BEFORE RUNNING: export a full backup (phpMyAdmin -> Export -> Custom -> all tables) and keep it.
-- Run it on a staging copy first. Requires the database to be at schema_version 7 or later.
-- =====================================================================================

SET NAMES utf8mb4;
-- The CRM stores dates in India time (config timezone Asia/Kolkata); use the same here.
SET time_zone = '+05:30';

-- ---------------------------------------------------------------- v8: hierarchy
INSERT IGNORE INTO roles (name, slug, description, is_system)
VALUES ('Team Leader', 'team_leader', 'Leads a group of sales executives: sees and assigns their leads, monitors first calls and follow-ups', 1);

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.slug IN (
  'dashboard.view','leads.view','leads.create','leads.edit','leads.assign','pipeline.view','pipeline.move',
  'customers.view','customers.create','customers.edit','products.view','quotations.view','quotations.create','quotations.edit',
  'orders.view','followups.view','followups.manage','tasks.view','tasks.manage','team.view','team.performance','reports.leads','services.view','whatsapp.use')
WHERE r.slug = 'team_leader';

-- Managers see their own team (everyone who reports to them, at any depth), not every record.
DELETE rp FROM role_permissions rp
  JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
 WHERE r.slug = 'sales_manager'
   AND p.slug IN ('leads.view_all','customers.view_all','quotations.view_all','orders.view_all','followups.view_all','tasks.view_all');

ALTER TABLE users ADD COLUMN IF NOT EXISTS lead_paused TINYINT(1) NOT NULL DEFAULT 0 AFTER in_round_robin;
ALTER TABLE users ADD COLUMN IF NOT EXISTS daily_lead_limit INT UNSIGNED NULL AFTER lead_paused;

-- ---------------------------------------------------------------- v8: one round-robin engine
CREATE TABLE IF NOT EXISTS round_robin_counters (
  pool_key      VARCHAR(60)  NOT NULL,
  last_user_id  INT UNSIGNED NULL,
  assigned      INT UNSIGNED NOT NULL DEFAULT 0,
  updated_at    DATETIME     NULL,
  PRIMARY KEY (pool_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO lead_sources (name, is_active, sort_order) VALUES
  ('Facebook Ads', 1, 50), ('Instagram Ads', 1, 51), ('Website', 1, 52), ('QR Code', 1, 53),
  ('WhatsApp', 1, 54), ('Manual Entry', 1, 55), ('CSV Import', 1, 56), ('External API', 1, 57);

-- ---------------------------------------------------------------- v8: calls and first-call SLA
CREATE TABLE IF NOT EXISTS lead_call_logs (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lead_first_call_sla (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lead_escalations (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------- v8: WhatsApp alert queue
CREATE TABLE IF NOT EXISTS whatsapp_notification_queue (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------- v8: Meta Lead Ads
CREATE TABLE IF NOT EXISTS meta_webhook_events (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS meta_lead_imports (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS meta_pages (
  page_id          VARCHAR(40)  NOT NULL,
  name             VARCHAR(200) NULL,
  access_token     TEXT         NULL,
  subscribed       TINYINT(1)   NOT NULL DEFAULT 0,
  synced_at        DATETIME     NULL,
  PRIMARY KEY (page_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS meta_lead_forms (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS meta_field_mappings (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  form_id    VARCHAR(40)  NOT NULL DEFAULT '',
  meta_field VARCHAR(150) NOT NULL,
  crm_field  VARCHAR(40)  NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_mfm (form_id, meta_field)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Default mapping for every form ('' = all forms); each form can override it in the CRM.
INSERT IGNORE INTO meta_field_mappings (form_id, meta_field, crm_field) VALUES
  ('', 'full_name', 'full_name'), ('', 'first_name', 'first_name'), ('', 'last_name', 'last_name'),
  ('', 'phone_number', 'mobile'), ('', 'phone', 'mobile'), ('', 'email', 'email'), ('', 'city', 'city'),
  ('', 'state', 'state'), ('', 'zip_code', 'pincode'), ('', 'post_code', 'pincode'),
  ('', 'company_name', 'company_name'), ('', 'street_address', 'address'), ('', 'job_title', 'business_category');

-- Product interest on the lead, linked to the product catalogue.
ALTER TABLE leads ADD COLUMN IF NOT EXISTS product_interest_id INT UNSIGNED NULL AFTER requirement;
-- Run the next line once (it fails harmlessly with "Duplicate key" if the link already exists).
ALTER TABLE leads ADD CONSTRAINT fk_leads_product_interest FOREIGN KEY (product_interest_id) REFERENCES products (id) ON DELETE SET NULL;

-- ---------------------------------------------------------------- v8: cron run log
CREATE TABLE IF NOT EXISTS cron_execution_logs (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  job          VARCHAR(40)  NOT NULL,
  started_at   DATETIME     NOT NULL,
  finished_at  DATETIME     NULL,
  status       ENUM('running','ok','failed','skipped') NOT NULL DEFAULT 'running',
  summary      VARCHAR(500) NULL,
  error        VARCHAR(1000) NULL,
  PRIMARY KEY (id),
  KEY idx_cel_job (job, started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO company_settings (setting_key, setting_value) VALUES ('schema_version', '8')
  ON DUPLICATE KEY UPDATE setting_value = GREATEST(CAST(setting_value AS UNSIGNED), 8);

-- ---------------------------------------------------------------- v9: defaults and go-live
INSERT IGNORE INTO company_settings (setting_key, setting_value) VALUES
  ('first_call_sla_hours', '24'), ('sla_on_reassign', 'restart'), ('sla_alert_admins', '0');

-- Shared round-robin counter, continuing after the person the old engine assigned last.
INSERT IGNORE INTO round_robin_counters (pool_key, last_user_id, assigned, updated_at)
SELECT 'all', (SELECT u.id FROM users u JOIN company_settings s ON s.setting_key = 'round_robin_last_user' AND u.id = CAST(s.setting_value AS UNSIGNED)), 0, NOW();

-- Fresh 24-hour first-call deadline (from now) for leads created in the last 7 days that are still
-- "New" and were never called. Older leads get no deadline, so going live does not flood managers.
INSERT INTO lead_first_call_sla (lead_id, assigned_to, assigned_at, due_at, status)
SELECT l.id, l.assigned_to, NOW(), DATE_ADD(NOW(), INTERVAL 24 HOUR), 'open'
  FROM leads l JOIN lead_statuses s ON s.id = l.status_id
 WHERE l.deleted_at IS NULL AND l.assigned_to IS NOT NULL AND s.slug = 'new' AND l.created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
   AND NOT EXISTS (SELECT 1 FROM lead_first_call_sla f WHERE f.lead_id = l.id)
   AND NOT EXISTS (SELECT 1 FROM lead_call_logs c WHERE c.lead_id = l.id);

INSERT INTO company_settings (setting_key, setting_value) VALUES ('schema_version', '9')
  ON DUPLICATE KEY UPDATE setting_value = GREATEST(CAST(setting_value AS UNSIGNED), 9);

-- Done. Open the CRM: Settings -> System status shows the scheduled jobs; Settings -> Leads & assignment
-- shows the distribution pool and the first-call deadline.
