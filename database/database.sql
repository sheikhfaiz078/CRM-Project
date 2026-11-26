-- =====================================================================
--  GymSales CRM - Gym Equipment Sales CRM
--  Complete database schema + seed data
--  Compatible with MySQL 5.7+/8.x and MariaDB 10.4+ (Hostinger phpMyAdmin)
--  Import this file into an EMPTY database. It is safe to re-run:
--  tables use IF NOT EXISTS and seed rows use INSERT IGNORE.
--  No user accounts are created here: the first Super Admin is created
--  by install.php (see docs/INSTALLATION.md).
-- =====================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;
SET sql_mode = 'NO_AUTO_VALUE_ON_ZERO';

-- ---------------------------------------------------------------------
-- 1. Roles, permissions, users
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS roles (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name          VARCHAR(60)  NOT NULL,
  slug          VARCHAR(60)  NOT NULL,
  description   VARCHAR(255) NULL,
  is_system     TINYINT(1)   NOT NULL DEFAULT 0,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_roles_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS permissions (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  slug        VARCHAR(60)  NOT NULL,
  module      VARCHAR(40)  NOT NULL,
  label       VARCHAR(120) NOT NULL,
  sort_order  INT          NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_permissions_slug (slug),
  KEY idx_permissions_module (module)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id       INT UNSIGNED NOT NULL,
  permission_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  KEY idx_rp_permission (permission_id),
  CONSTRAINT fk_rp_role FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE CASCADE,
  CONSTRAINT fk_rp_permission FOREIGN KEY (permission_id) REFERENCES permissions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS users (
  id                  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  role_id             INT UNSIGNED NOT NULL,
  employee_code       VARCHAR(20)  NULL,
  name                VARCHAR(120) NOT NULL,
  email               VARCHAR(150) NOT NULL,
  phone               VARCHAR(20)  NULL,
  password_hash       VARCHAR(255) NOT NULL,
  designation         VARCHAR(80)  NULL,
  department          VARCHAR(80)  NULL,
  joining_date        DATE         NULL,
  reports_to          INT UNSIGNED NULL,
  is_active           TINYINT(1)   NOT NULL DEFAULT 1,
  in_round_robin      TINYINT(1)   NOT NULL DEFAULT 0,
  failed_attempts     INT          NOT NULL DEFAULT 0,
  locked_until        DATETIME     NULL,
  last_login_at       DATETIME     NULL,
  last_login_ip       VARCHAR(45)  NULL,
  password_changed_at DATETIME     NULL,
  created_by          INT UNSIGNED NULL,
  created_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  UNIQUE KEY uq_users_employee_code (employee_code),
  KEY idx_users_role (role_id),
  KEY idx_users_reports_to (reports_to),
  CONSTRAINT fk_users_role FOREIGN KEY (role_id) REFERENCES roles (id),
  CONSTRAINT fk_users_reports_to FOREIGN KEY (reports_to) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS login_history (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     INT UNSIGNED NULL,
  email       VARCHAR(150) NOT NULL,
  ip_address  VARCHAR(45)  NOT NULL,
  user_agent  VARCHAR(255) NULL,
  success     TINYINT(1)   NOT NULL DEFAULT 0,
  reason      VARCHAR(60)  NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_lh_email_time (email, created_at),
  KEY idx_lh_ip_time (ip_address, created_at),
  KEY idx_lh_user (user_id),
  CONSTRAINT fk_lh_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS password_resets (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     INT UNSIGNED NOT NULL,
  token_hash  CHAR(64)     NOT NULL,
  expires_at  DATETIME     NOT NULL,
  used_at     DATETIME     NULL,
  ip_address  VARCHAR(45)  NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_pr_token (token_hash),
  KEY idx_pr_user (user_id),
  CONSTRAINT fk_pr_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 2. Lead masters
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS lead_sources (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name        VARCHAR(60)  NOT NULL,
  is_active   TINYINT(1)   NOT NULL DEFAULT 1,
  sort_order  INT          NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ls_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lead_statuses (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name        VARCHAR(60)  NOT NULL,
  slug        VARCHAR(40)  NOT NULL,
  color       VARCHAR(7)   NOT NULL DEFAULT '#8295A5',
  sort_order  INT          NOT NULL DEFAULT 0,
  is_won      TINYINT(1)   NOT NULL DEFAULT 0,
  is_lost     TINYINT(1)   NOT NULL DEFAULT 0,
  is_active   TINYINT(1)   NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_lst_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lost_reasons (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name        VARCHAR(80)  NOT NULL,
  sort_order  INT          NOT NULL DEFAULT 0,
  is_active   TINYINT(1)   NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_lr_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 3. Campaigns
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS campaigns (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name            VARCHAR(150) NOT NULL,
  platform        VARCHAR(30)  NOT NULL,
  objective       VARCHAR(80)  NULL,
  start_date      DATE         NULL,
  end_date        DATE         NULL,
  budget          DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  status          ENUM('planned','active','paused','completed') NOT NULL DEFAULT 'active',
  utm_campaign    VARCHAR(150) NULL,
  external_id     VARCHAR(100) NULL,
  sync_source     ENUM('manual','meta_api','google_api') NOT NULL DEFAULT 'manual',
  last_synced_at  DATETIME     NULL,
  notes           TEXT         NULL,
  created_by      INT UNSIGNED NULL,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_camp_platform (platform),
  KEY idx_camp_utm (utm_campaign),
  KEY idx_camp_dates (start_date, end_date),
  CONSTRAINT fk_camp_user FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS campaign_metrics (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  campaign_id     INT UNSIGNED NOT NULL,
  metric_date     DATE         NOT NULL,
  impressions     BIGINT UNSIGNED NOT NULL DEFAULT 0,
  clicks          INT UNSIGNED NOT NULL DEFAULT 0,
  spend           DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  leads_reported  INT UNSIGNED NOT NULL DEFAULT 0,
  data_source     ENUM('manual','meta_api','google_api') NOT NULL DEFAULT 'manual',
  created_by      INT UNSIGNED NULL,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cm_campaign_date (campaign_id, metric_date),
  CONSTRAINT fk_cm_campaign FOREIGN KEY (campaign_id) REFERENCES campaigns (id) ON DELETE CASCADE,
  CONSTRAINT fk_cm_user FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 4. Customers
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS customers (
  id                  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  customer_code       VARCHAR(20)  NOT NULL,
  lead_id             INT UNSIGNED NULL,
  name                VARCHAR(150) NOT NULL,
  company_name        VARCHAR(150) NULL,
  mobile              VARCHAR(20)  NOT NULL,
  mobile_norm         VARCHAR(15)  NULL,
  alt_mobile          VARCHAR(20)  NULL,
  email               VARCHAR(150) NULL,
  customer_category   VARCHAR(40)  NULL,
  business_category   VARCHAR(80)  NULL,
  customer_type       ENUM('B2B','B2C') NOT NULL DEFAULT 'B2B',
  gstin               VARCHAR(15)  NULL,
  pan                 VARCHAR(10)  NULL,
  account_manager_id  INT UNSIGNED NULL,
  customer_since      DATE         NULL,
  notes               TEXT         NULL,
  is_active           TINYINT(1)   NOT NULL DEFAULT 1,
  created_by          INT UNSIGNED NULL,
  created_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME     NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cust_code (customer_code),
  KEY idx_cust_mobile (mobile_norm),
  KEY idx_cust_email (email),
  KEY idx_cust_manager (account_manager_id),
  KEY idx_cust_lead (lead_id),
  KEY idx_cust_name (name),
  KEY idx_cust_deleted (deleted_at),
  CONSTRAINT fk_cust_manager FOREIGN KEY (account_manager_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_cust_creator FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_cust_lead FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS customer_addresses (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  customer_id   INT UNSIGNED NOT NULL,
  address_type  ENUM('billing','shipping','site') NOT NULL DEFAULT 'billing',
  contact_name  VARCHAR(120) NULL,
  phone         VARCHAR(20)  NULL,
  line1         VARCHAR(255) NOT NULL,
  line2         VARCHAR(255) NULL,
  city          VARCHAR(80)  NULL,
  state         VARCHAR(80)  NULL,
  state_code    CHAR(2)      NULL,
  country       VARCHAR(60)  NOT NULL DEFAULT 'India',
  pincode       VARCHAR(10)  NULL,
  is_default    TINYINT(1)   NOT NULL DEFAULT 0,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_ca_customer (customer_id, address_type),
  CONSTRAINT fk_ca_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 5. Leads
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS leads (
  id                  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  lead_code           VARCHAR(20)  NOT NULL,
  full_name           VARCHAR(150) NOT NULL,
  company_name        VARCHAR(150) NULL,
  mobile              VARCHAR(20)  NOT NULL,
  mobile_norm         VARCHAR(15)  NULL,
  alt_mobile          VARCHAR(20)  NULL,
  email               VARCHAR(150) NULL,
  city                VARCHAR(80)  NULL,
  state               VARCHAR(80)  NULL,
  country             VARCHAR(60)  NOT NULL DEFAULT 'India',
  address             TEXT         NULL,
  pincode             VARCHAR(10)  NULL,
  customer_type       ENUM('B2B','B2C') NOT NULL DEFAULT 'B2B',
  customer_category   VARCHAR(40)  NULL,
  business_category   VARCHAR(80)  NULL,
  gym_type            VARCHAR(60)  NULL,
  business_name       VARCHAR(150) NULL,
  business_size       VARCHAR(40)  NULL,
  gym_members         INT UNSIGNED NULL,
  current_setup       TEXT         NULL,
  project_type        ENUM('new','existing','upgrade') NULL,
  requirement         TEXT         NULL,
  estimated_budget    DECIMAL(14,2) NULL,
  purchase_timeline   VARCHAR(40)  NULL,
  source_id           INT UNSIGNED NULL,
  marketing_channel   VARCHAR(60)  NULL,
  campaign_id         INT UNSIGNED NULL,
  campaign_name       VARCHAR(150) NULL,
  adset_name          VARCHAR(150) NULL,
  ad_name             VARCHAR(150) NULL,
  platform            VARCHAR(60)  NULL,
  landing_page        VARCHAR(255) NULL,
  utm_source          VARCHAR(150) NULL,
  utm_medium          VARCHAR(150) NULL,
  utm_campaign        VARCHAR(150) NULL,
  status_id           INT UNSIGNED NOT NULL,
  priority            ENUM('low','medium','high','hot') NOT NULL DEFAULT 'medium',
  assigned_to         INT UNSIGNED NULL,
  assigned_at         DATETIME     NULL,
  created_by          INT UNSIGNED NULL,
  next_followup_at    DATETIME     NULL,
  last_contacted_at   DATETIME     NULL,
  lost_reason_id      INT UNSIGNED NULL,
  lost_note           TEXT         NULL,
  customer_id         INT UNSIGNED NULL,
  converted_at        DATETIME     NULL,
  duplicate_of        INT UNSIGNED NULL,
  duplicate_status    ENUM('none','pending','confirmed','cleared') NOT NULL DEFAULT 'none',
  external_ref        VARCHAR(100) NULL,
  created_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME     NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_leads_code (lead_code),
  UNIQUE KEY uq_leads_external (external_ref),
  KEY idx_leads_status (status_id),
  KEY idx_leads_assigned (assigned_to, status_id),
  KEY idx_leads_source (source_id),
  KEY idx_leads_campaign (campaign_id),
  KEY idx_leads_created (created_at),
  KEY idx_leads_city (city),
  KEY idx_leads_mobile (mobile_norm),
  KEY idx_leads_email (email),
  KEY idx_leads_followup (next_followup_at),
  KEY idx_leads_dup (duplicate_status),
  KEY idx_leads_deleted (deleted_at),
  KEY idx_leads_customer (customer_id),
  CONSTRAINT fk_leads_status FOREIGN KEY (status_id) REFERENCES lead_statuses (id),
  CONSTRAINT fk_leads_source FOREIGN KEY (source_id) REFERENCES lead_sources (id) ON DELETE SET NULL,
  CONSTRAINT fk_leads_campaign FOREIGN KEY (campaign_id) REFERENCES campaigns (id) ON DELETE SET NULL,
  CONSTRAINT fk_leads_assigned FOREIGN KEY (assigned_to) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_leads_creator FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_leads_lost FOREIGN KEY (lost_reason_id) REFERENCES lost_reasons (id) ON DELETE SET NULL,
  CONSTRAINT fk_leads_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE SET NULL,
  CONSTRAINT fk_leads_dup FOREIGN KEY (duplicate_of) REFERENCES leads (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lead_assignments (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  lead_id       INT UNSIGNED NOT NULL,
  from_user_id  INT UNSIGNED NULL,
  to_user_id    INT UNSIGNED NULL,
  assigned_by   INT UNSIGNED NULL,
  method        ENUM('manual','round_robin','bulk','import','api','system') NOT NULL DEFAULT 'manual',
  note          VARCHAR(255) NULL,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_la_lead (lead_id),
  KEY idx_la_to (to_user_id, created_at),
  CONSTRAINT fk_la_lead FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE CASCADE,
  CONSTRAINT fk_la_from FOREIGN KEY (from_user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_la_to FOREIGN KEY (to_user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_la_by FOREIGN KEY (assigned_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lead_activities (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  lead_id         INT UNSIGNED NULL,
  customer_id     INT UNSIGNED NULL,
  user_id         INT UNSIGNED NULL,
  activity_type   VARCHAR(30)  NOT NULL,
  description     TEXT         NOT NULL,
  old_status_id   INT UNSIGNED NULL,
  new_status_id   INT UNSIGNED NULL,
  meta            TEXT         NULL,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_act_lead (lead_id, created_at),
  KEY idx_act_customer (customer_id, created_at),
  KEY idx_act_user_type (user_id, activity_type, created_at),
  KEY idx_act_type_time (activity_type, created_at),
  CONSTRAINT fk_act_lead FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE CASCADE,
  CONSTRAINT fk_act_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE CASCADE,
  CONSTRAINT fk_act_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 6. Products, categories, suppliers, warehouses, inventory
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS product_categories (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  parent_id   INT UNSIGNED NULL,
  name        VARCHAR(100) NOT NULL,
  slug        VARCHAR(120) NOT NULL,
  description VARCHAR(255) NULL,
  sort_order  INT          NOT NULL DEFAULT 0,
  is_active   TINYINT(1)   NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_pc_slug (slug),
  KEY idx_pc_parent (parent_id),
  CONSTRAINT fk_pc_parent FOREIGN KEY (parent_id) REFERENCES product_categories (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS products (
  id                    INT UNSIGNED NOT NULL AUTO_INCREMENT,
  sku                   VARCHAR(60)  NOT NULL,
  name                  VARCHAR(200) NOT NULL,
  brand                 VARCHAR(80)  NULL,
  category_id           INT UNSIGNED NULL,
  subcategory_id        INT UNSIGNED NULL,
  description           TEXT         NULL,
  specifications        TEXT         NULL,
  hsn_code              VARCHAR(12)  NULL,
  unit                  VARCHAR(20)  NOT NULL DEFAULT 'Nos',
  selling_price         DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  mrp                   DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  dealer_price          DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  wholesale_price       DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  gst_rate              DECIMAL(5,2) NOT NULL DEFAULT 18.00,
  min_stock             INT          NOT NULL DEFAULT 0,
  status                ENUM('active','inactive','discontinued') NOT NULL DEFAULT 'active',
  warranty_months       INT          NOT NULL DEFAULT 0,
  installation_required TINYINT(1)   NOT NULL DEFAULT 0,
  delivery_info         VARCHAR(255) NULL,
  weight_kg             DECIMAL(10,2) NULL,
  created_by            INT UNSIGNED NULL,
  created_at            DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_products_sku (sku),
  KEY idx_products_cat (category_id),
  KEY idx_products_subcat (subcategory_id),
  KEY idx_products_status (status),
  KEY idx_products_name (name),
  CONSTRAINT fk_products_cat FOREIGN KEY (category_id) REFERENCES product_categories (id) ON DELETE SET NULL,
  CONSTRAINT fk_products_subcat FOREIGN KEY (subcategory_id) REFERENCES product_categories (id) ON DELETE SET NULL,
  CONSTRAINT fk_products_user FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS product_images (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id  INT UNSIGNED NOT NULL,
  file_path   VARCHAR(255) NOT NULL,
  is_primary  TINYINT(1)   NOT NULL DEFAULT 0,
  sort_order  INT          NOT NULL DEFAULT 0,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_pi_product (product_id),
  CONSTRAINT fk_pi_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS suppliers (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name            VARCHAR(150) NOT NULL,
  company         VARCHAR(150) NULL,
  contact_person  VARCHAR(120) NULL,
  phone           VARCHAR(20)  NULL,
  email           VARCHAR(150) NULL,
  address         TEXT         NULL,
  city            VARCHAR(80)  NULL,
  state           VARCHAR(80)  NULL,
  gstin           VARCHAR(15)  NULL,
  purchase_terms  TEXT         NULL,
  notes           TEXT         NULL,
  is_active       TINYINT(1)   NOT NULL DEFAULT 1,
  created_by      INT UNSIGNED NULL,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_sup_name (name),
  CONSTRAINT fk_sup_user FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS supplier_products (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  supplier_id     INT UNSIGNED NOT NULL,
  product_id      INT UNSIGNED NOT NULL,
  supplier_sku    VARCHAR(60)  NULL,
  cost_price      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  lead_time_days  INT          NULL,
  is_preferred    TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sp (supplier_id, product_id),
  KEY idx_sp_product (product_id),
  CONSTRAINT fk_sp_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers (id) ON DELETE CASCADE,
  CONSTRAINT fk_sp_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS warehouses (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name        VARCHAR(100) NOT NULL,
  code        VARCHAR(20)  NOT NULL,
  address     TEXT         NULL,
  city        VARCHAR(80)  NULL,
  state       VARCHAR(80)  NULL,
  is_default  TINYINT(1)   NOT NULL DEFAULT 0,
  is_active   TINYINT(1)   NOT NULL DEFAULT 1,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_wh_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inventory (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id    INT UNSIGNED NOT NULL,
  warehouse_id  INT UNSIGNED NOT NULL,
  qty_on_hand   INT          NOT NULL DEFAULT 0,
  qty_reserved  INT          NOT NULL DEFAULT 0,
  qty_damaged   INT          NOT NULL DEFAULT 0,
  qty_sold      INT          NOT NULL DEFAULT 0,
  bin_location  VARCHAR(60)  NULL,
  updated_at    DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_inv (product_id, warehouse_id),
  KEY idx_inv_wh (warehouse_id),
  CONSTRAINT fk_inv_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE,
  CONSTRAINT fk_inv_wh FOREIGN KEY (warehouse_id) REFERENCES warehouses (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS stock_movements (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id      INT UNSIGNED NOT NULL,
  warehouse_id    INT UNSIGNED NOT NULL,
  movement_type   ENUM('opening','purchase_in','adjust_in','adjust_out','reserve','unreserve','dispatch','return_in','damage','damage_writeoff','damage_repair','transfer_in','transfer_out') NOT NULL,
  qty             INT          NOT NULL,
  on_hand_after   INT          NOT NULL,
  reserved_after  INT          NOT NULL,
  supplier_id     INT UNSIGNED NULL,
  unit_cost       DECIMAL(14,2) NULL,
  reference_type  VARCHAR(30)  NULL,
  reference_id    INT UNSIGNED NULL,
  reference_no    VARCHAR(60)  NULL,
  note            VARCHAR(255) NULL,
  user_id         INT UNSIGNED NULL,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_sm_product (product_id, created_at),
  KEY idx_sm_wh (warehouse_id),
  KEY idx_sm_supplier (supplier_id),
  KEY idx_sm_ref (reference_type, reference_id),
  KEY idx_sm_type (movement_type, created_at),
  CONSTRAINT fk_sm_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE,
  CONSTRAINT fk_sm_wh FOREIGN KEY (warehouse_id) REFERENCES warehouses (id) ON DELETE RESTRICT,
  CONSTRAINT fk_sm_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers (id) ON DELETE SET NULL,
  CONSTRAINT fk_sm_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 7. Quotations
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quotations (
  id                      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  quote_number            VARCHAR(30)  NOT NULL,
  lead_id                 INT UNSIGNED NULL,
  customer_id             INT UNSIGNED NULL,
  subject                 VARCHAR(200) NULL,
  quote_date              DATE         NOT NULL,
  valid_until             DATE         NOT NULL,
  status                  ENUM('draft','sent','viewed','negotiation','pending_approval','approved','rejected','expired','converted') NOT NULL DEFAULT 'draft',
  bill_name               VARCHAR(150) NOT NULL,
  bill_company            VARCHAR(150) NULL,
  bill_address            TEXT         NULL,
  bill_state_code         CHAR(2)      NULL,
  bill_gstin              VARCHAR(15)  NULL,
  bill_phone              VARCHAR(20)  NULL,
  bill_email              VARCHAR(150) NULL,
  ship_address            TEXT         NULL,
  place_of_supply         CHAR(2)      NOT NULL,
  supply_type             ENUM('intra','inter') NOT NULL,
  overall_discount_type   ENUM('percent','amount') NOT NULL DEFAULT 'amount',
  overall_discount_value  DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  subtotal                DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  discount_total          DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  charges_total           DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  taxable_amount          DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  cgst_amount             DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  sgst_amount             DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  igst_amount             DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  tax_total               DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  round_off               DECIMAL(6,2)  NOT NULL DEFAULT 0.00,
  grand_total             DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  terms                   TEXT         NULL,
  payment_terms           TEXT         NULL,
  delivery_terms          TEXT         NULL,
  customer_notes          TEXT         NULL,
  internal_notes          TEXT         NULL,
  share_token             CHAR(40)     NULL,
  view_count              INT          NOT NULL DEFAULT 0,
  first_viewed_at         DATETIME     NULL,
  last_viewed_at          DATETIME     NULL,
  sent_at                 DATETIME     NULL,
  approved_by             INT UNSIGNED NULL,
  approved_at             DATETIME     NULL,
  rejected_reason         VARCHAR(255) NULL,
  assigned_to             INT UNSIGNED NULL,
  converted_order_id      INT UNSIGNED NULL,
  created_by              INT UNSIGNED NULL,
  created_at              DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at              DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
  deleted_at              DATETIME     NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_q_number (quote_number),
  UNIQUE KEY uq_q_token (share_token),
  KEY idx_q_lead (lead_id),
  KEY idx_q_customer (customer_id),
  KEY idx_q_status (status),
  KEY idx_q_assigned (assigned_to),
  KEY idx_q_date (quote_date),
  CONSTRAINT fk_q_lead FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE SET NULL,
  CONSTRAINT fk_q_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE SET NULL,
  CONSTRAINT fk_q_assigned FOREIGN KEY (assigned_to) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_q_creator FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_q_approver FOREIGN KEY (approved_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_items (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  quotation_id     INT UNSIGNED NOT NULL,
  item_type        ENUM('product','charge','optional') NOT NULL DEFAULT 'product',
  product_id       INT UNSIGNED NULL,
  name             VARCHAR(255) NOT NULL,
  description      TEXT         NULL,
  sku              VARCHAR(60)  NULL,
  hsn_code         VARCHAR(12)  NULL,
  unit             VARCHAR(20)  NOT NULL DEFAULT 'Nos',
  qty              DECIMAL(12,2) NOT NULL DEFAULT 1.00,
  unit_price       DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  discount_type    ENUM('percent','amount') NOT NULL DEFAULT 'percent',
  discount_value   DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  gross_amount     DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  discount_amount  DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  taxable_amount   DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  gst_rate         DECIMAL(5,2)  NOT NULL DEFAULT 0.00,
  cgst_amount      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  sgst_amount      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  igst_amount      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  line_total       DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  sort_order       INT          NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  KEY idx_qi_quote (quotation_id),
  KEY idx_qi_product (product_id),
  CONSTRAINT fk_qi_quote FOREIGN KEY (quotation_id) REFERENCES quotations (id) ON DELETE CASCADE,
  CONSTRAINT fk_qi_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 8. Orders
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS orders (
  id                      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_number            VARCHAR(30)  NOT NULL,
  quotation_id            INT UNSIGNED NULL,
  customer_id             INT UNSIGNED NOT NULL,
  lead_id                 INT UNSIGNED NULL,
  order_date              DATE         NOT NULL,
  status                  ENUM('received','advance_pending','advance_received','processing','packed','dispatched','in_transit','delivered','installation_pending','installation_completed','closed','cancelled') NOT NULL DEFAULT 'received',
  expected_delivery_date  DATE         NULL,
  warehouse_id            INT UNSIGNED NULL,
  bill_name               VARCHAR(150) NOT NULL,
  bill_company            VARCHAR(150) NULL,
  bill_address            TEXT         NULL,
  bill_state_code         CHAR(2)      NULL,
  bill_gstin              VARCHAR(15)  NULL,
  bill_phone              VARCHAR(20)  NULL,
  bill_email              VARCHAR(150) NULL,
  ship_address            TEXT         NULL,
  place_of_supply         CHAR(2)      NOT NULL,
  supply_type             ENUM('intra','inter') NOT NULL,
  subtotal                DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  discount_total          DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  charges_total           DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  taxable_amount          DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  cgst_amount             DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  sgst_amount             DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  igst_amount             DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  tax_total               DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  round_off               DECIMAL(6,2)  NOT NULL DEFAULT 0.00,
  grand_total             DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  amount_paid             DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  balance_due             DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  installation_required   TINYINT(1)   NOT NULL DEFAULT 0,
  installation_notes      TEXT         NULL,
  notes                   TEXT         NULL,
  stock_state             ENUM('none','reserved','deducted','released','returned') NOT NULL DEFAULT 'none',
  assigned_to             INT UNSIGNED NULL,
  cancelled_reason        VARCHAR(255) NULL,
  cancelled_at            DATETIME     NULL,
  cancelled_by            INT UNSIGNED NULL,
  created_by              INT UNSIGNED NULL,
  created_at              DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at              DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_o_number (order_number),
  UNIQUE KEY uq_o_quote (quotation_id),
  KEY idx_o_customer (customer_id),
  KEY idx_o_status (status),
  KEY idx_o_date (order_date),
  KEY idx_o_assigned (assigned_to),
  KEY idx_o_lead (lead_id),
  CONSTRAINT fk_o_quote FOREIGN KEY (quotation_id) REFERENCES quotations (id) ON DELETE SET NULL,
  CONSTRAINT fk_o_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE RESTRICT,
  CONSTRAINT fk_o_lead FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE SET NULL,
  CONSTRAINT fk_o_wh FOREIGN KEY (warehouse_id) REFERENCES warehouses (id) ON DELETE SET NULL,
  CONSTRAINT fk_o_assigned FOREIGN KEY (assigned_to) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_o_creator FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_o_canceller FOREIGN KEY (cancelled_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS order_items (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id         INT UNSIGNED NOT NULL,
  item_type        ENUM('product','charge') NOT NULL DEFAULT 'product',
  product_id       INT UNSIGNED NULL,
  name             VARCHAR(255) NOT NULL,
  description      TEXT         NULL,
  sku              VARCHAR(60)  NULL,
  hsn_code         VARCHAR(12)  NULL,
  unit             VARCHAR(20)  NOT NULL DEFAULT 'Nos',
  qty              DECIMAL(12,2) NOT NULL DEFAULT 1.00,
  unit_price       DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  discount_type    ENUM('percent','amount') NOT NULL DEFAULT 'percent',
  discount_value   DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  gross_amount     DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  discount_amount  DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  taxable_amount   DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  gst_rate         DECIMAL(5,2)  NOT NULL DEFAULT 0.00,
  cgst_amount      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  sgst_amount      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  igst_amount      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  line_total       DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  sort_order       INT          NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  KEY idx_oi_order (order_id),
  KEY idx_oi_product (product_id),
  CONSTRAINT fk_oi_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE,
  CONSTRAINT fk_oi_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS order_status_history (
  id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id     INT UNSIGNED NOT NULL,
  from_status  VARCHAR(30)  NULL,
  to_status    VARCHAR(30)  NOT NULL,
  note         VARCHAR(255) NULL,
  user_id      INT UNSIGNED NULL,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_osh_order (order_id, created_at),
  CONSTRAINT fk_osh_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE,
  CONSTRAINT fk_osh_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 9. Invoices & payments
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS invoices (
  id                INT UNSIGNED NOT NULL AUTO_INCREMENT,
  invoice_number    VARCHAR(30)  NOT NULL,
  order_id          INT UNSIGNED NOT NULL,
  customer_id       INT UNSIGNED NOT NULL,
  invoice_date      DATE         NOT NULL,
  due_date          DATE         NULL,
  status            ENUM('pending','partially_paid','paid','overdue','refunded','cancelled') NOT NULL DEFAULT 'pending',
  bill_name         VARCHAR(150) NOT NULL,
  bill_company      VARCHAR(150) NULL,
  bill_address      TEXT         NULL,
  bill_state_code   CHAR(2)      NULL,
  bill_gstin        VARCHAR(15)  NULL,
  bill_phone        VARCHAR(20)  NULL,
  bill_email        VARCHAR(150) NULL,
  ship_address      TEXT         NULL,
  place_of_supply   CHAR(2)      NOT NULL,
  supply_type       ENUM('intra','inter') NOT NULL,
  subtotal          DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  discount_total    DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  charges_total     DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  taxable_amount    DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  cgst_amount       DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  sgst_amount       DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  igst_amount       DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  tax_total         DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  round_off         DECIMAL(6,2)  NOT NULL DEFAULT 0.00,
  grand_total       DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  amount_paid       DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  balance_due       DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  terms             TEXT         NULL,
  notes             TEXT         NULL,
  cancelled_reason  VARCHAR(255) NULL,
  cancelled_at      DATETIME     NULL,
  created_by        INT UNSIGNED NULL,
  created_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_inv_number (invoice_number),
  KEY idx_inv_order (order_id),
  KEY idx_inv_customer (customer_id),
  KEY idx_inv_status (status, due_date),
  KEY idx_inv_date (invoice_date),
  CONSTRAINT fk_inv_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE RESTRICT,
  CONSTRAINT fk_inv_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE RESTRICT,
  CONSTRAINT fk_inv_creator FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS invoice_items (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  invoice_id       INT UNSIGNED NOT NULL,
  item_type        ENUM('product','charge') NOT NULL DEFAULT 'product',
  product_id       INT UNSIGNED NULL,
  name             VARCHAR(255) NOT NULL,
  description      TEXT         NULL,
  sku              VARCHAR(60)  NULL,
  hsn_code         VARCHAR(12)  NULL,
  unit             VARCHAR(20)  NOT NULL DEFAULT 'Nos',
  qty              DECIMAL(12,2) NOT NULL DEFAULT 1.00,
  unit_price       DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  discount_type    ENUM('percent','amount') NOT NULL DEFAULT 'percent',
  discount_value   DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  gross_amount     DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  discount_amount  DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  taxable_amount   DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  gst_rate         DECIMAL(5,2)  NOT NULL DEFAULT 0.00,
  cgst_amount      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  sgst_amount      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  igst_amount      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  line_total       DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  sort_order       INT          NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  KEY idx_ii_invoice (invoice_id),
  KEY idx_ii_product (product_id),
  CONSTRAINT fk_ii_invoice FOREIGN KEY (invoice_id) REFERENCES invoices (id) ON DELETE CASCADE,
  CONSTRAINT fk_ii_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payments (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  receipt_number  VARCHAR(30)  NOT NULL,
  order_id        INT UNSIGNED NOT NULL,
  invoice_id      INT UNSIGNED NULL,
  customer_id     INT UNSIGNED NOT NULL,
  payment_date    DATE         NOT NULL,
  amount          DECIMAL(14,2) NOT NULL,
  payment_type    ENUM('advance','partial','full','refund') NOT NULL DEFAULT 'partial',
  method          ENUM('upi','bank_transfer','neft','rtgs','imps','cash','cheque','gateway','other') NOT NULL,
  reference_no    VARCHAR(100) NULL,
  bank_name       VARCHAR(100) NULL,
  notes           VARCHAR(255) NULL,
  status          ENUM('received','void') NOT NULL DEFAULT 'received',
  void_reason     VARCHAR(255) NULL,
  voided_by       INT UNSIGNED NULL,
  voided_at       DATETIME     NULL,
  recorded_by     INT UNSIGNED NULL,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_pay_receipt (receipt_number),
  KEY idx_pay_order (order_id),
  KEY idx_pay_invoice (invoice_id),
  KEY idx_pay_customer (customer_id),
  KEY idx_pay_date (payment_date),
  KEY idx_pay_status (status),
  CONSTRAINT fk_pay_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE RESTRICT,
  CONSTRAINT fk_pay_invoice FOREIGN KEY (invoice_id) REFERENCES invoices (id) ON DELETE SET NULL,
  CONSTRAINT fk_pay_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE RESTRICT,
  CONSTRAINT fk_pay_recorder FOREIGN KEY (recorded_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_pay_voider FOREIGN KEY (voided_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 10. Follow-ups & tasks
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS followups (
  id                   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  lead_id              INT UNSIGNED NULL,
  customer_id          INT UNSIGNED NULL,
  followup_type        ENUM('call','whatsapp','email','demo','meeting','site_visit') NOT NULL DEFAULT 'call',
  scheduled_at         DATETIME     NOT NULL,
  remind_before_min    INT          NOT NULL DEFAULT 15,
  purpose              VARCHAR(255) NULL,
  assigned_to          INT UNSIGNED NULL,
  status               ENUM('pending','completed','rescheduled','cancelled') NOT NULL DEFAULT 'pending',
  outcome              VARCHAR(60)  NULL,
  completion_notes     TEXT         NULL,
  completed_at         DATETIME     NULL,
  completed_by         INT UNSIGNED NULL,
  rescheduled_to_id    INT UNSIGNED NULL,
  reminder_sent_at     DATETIME     NULL,
  overdue_notified_at  DATETIME     NULL,
  created_by           INT UNSIGNED NULL,
  created_at           DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at           DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_fu_lead (lead_id, status),
  KEY idx_fu_customer (customer_id, status),
  KEY idx_fu_assigned (assigned_to, status, scheduled_at),
  KEY idx_fu_status_time (status, scheduled_at),
  CONSTRAINT fk_fu_lead FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE CASCADE,
  CONSTRAINT fk_fu_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE CASCADE,
  CONSTRAINT fk_fu_assigned FOREIGN KEY (assigned_to) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_fu_completed FOREIGN KEY (completed_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_fu_creator FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tasks (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  title         VARCHAR(200) NOT NULL,
  description   TEXT         NULL,
  related_type  ENUM('none','lead','customer','quotation','order','service') NOT NULL DEFAULT 'none',
  related_id    INT UNSIGNED NULL,
  priority      ENUM('low','medium','high','urgent') NOT NULL DEFAULT 'medium',
  status        ENUM('open','in_progress','done','cancelled') NOT NULL DEFAULT 'open',
  due_at        DATETIME     NULL,
  assigned_to   INT UNSIGNED NULL,
  created_by    INT UNSIGNED NULL,
  completed_at  DATETIME     NULL,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_tasks_assigned (assigned_to, status, due_at),
  KEY idx_tasks_related (related_type, related_id),
  CONSTRAINT fk_tasks_assigned FOREIGN KEY (assigned_to) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_tasks_creator FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 11. Delivery, installation, service
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS service_teams (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name            VARCHAR(120) NOT NULL,
  team_type       ENUM('delivery','installation','service') NOT NULL,
  contact_person  VARCHAR(120) NULL,
  phone           VARCHAR(20)  NULL,
  members         VARCHAR(255) NULL,
  is_active       TINYINT(1)   NOT NULL DEFAULT 1,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_st_type (team_type, is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS deliveries (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id         INT UNSIGNED NOT NULL,
  team_id          INT UNSIGNED NULL,
  delivery_person  VARCHAR(120) NULL,
  contact_phone    VARCHAR(20)  NULL,
  vehicle_no       VARCHAR(30)  NULL,
  transporter      VARCHAR(120) NULL,
  tracking_no      VARCHAR(80)  NULL,
  scheduled_date   DATE         NULL,
  dispatched_at    DATETIME     NULL,
  delivered_at     DATETIME     NULL,
  site_address     TEXT         NULL,
  status           ENUM('scheduled','dispatched','in_transit','delivered','failed','cancelled') NOT NULL DEFAULT 'scheduled',
  received_by      VARCHAR(120) NULL,
  notes            TEXT         NULL,
  created_by       INT UNSIGNED NULL,
  created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_del_order (order_id),
  KEY idx_del_status (status, scheduled_date),
  CONSTRAINT fk_del_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE,
  CONSTRAINT fk_del_team FOREIGN KEY (team_id) REFERENCES service_teams (id) ON DELETE SET NULL,
  CONSTRAINT fk_del_creator FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS installations (
  id                     INT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id               INT UNSIGNED NOT NULL,
  customer_id            INT UNSIGNED NOT NULL,
  team_id                INT UNSIGNED NULL,
  technician_name        VARCHAR(120) NULL,
  technician_phone       VARCHAR(20)  NULL,
  scheduled_date         DATE         NULL,
  started_at             DATETIME     NULL,
  completed_at           DATETIME     NULL,
  site_address           TEXT         NULL,
  status                 ENUM('pending','scheduled','in_progress','completed','on_hold','cancelled') NOT NULL DEFAULT 'pending',
  technician_notes       TEXT         NULL,
  customer_acknowledged  TINYINT(1)   NOT NULL DEFAULT 0,
  acknowledged_by        VARCHAR(120) NULL,
  acknowledged_at        DATETIME     NULL,
  warranty_start_date    DATE         NULL,
  created_by             INT UNSIGNED NULL,
  created_at             DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at             DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_ins_order (order_id),
  KEY idx_ins_customer (customer_id),
  KEY idx_ins_status (status, scheduled_date),
  CONSTRAINT fk_ins_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE,
  CONSTRAINT fk_ins_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE CASCADE,
  CONSTRAINT fk_ins_team FOREIGN KEY (team_id) REFERENCES service_teams (id) ON DELETE SET NULL,
  CONSTRAINT fk_ins_creator FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS service_requests (
  id                INT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_number    VARCHAR(30)  NOT NULL,
  customer_id       INT UNSIGNED NOT NULL,
  order_id          INT UNSIGNED NULL,
  product_id        INT UNSIGNED NULL,
  serial_no         VARCHAR(80)  NULL,
  request_type      ENUM('repair','maintenance','warranty','installation','relocation','other') NOT NULL DEFAULT 'repair',
  priority          ENUM('low','medium','high','urgent') NOT NULL DEFAULT 'medium',
  description       TEXT         NOT NULL,
  site_address      TEXT         NULL,
  status            ENUM('new','assigned','scheduled','in_progress','completed','on_hold','cancelled') NOT NULL DEFAULT 'new',
  team_id           INT UNSIGNED NULL,
  assigned_to       INT UNSIGNED NULL,
  technician_name   VARCHAR(120) NULL,
  scheduled_date    DATE         NULL,
  completed_at      DATETIME     NULL,
  resolution_notes  TEXT         NULL,
  under_warranty    TINYINT(1)   NOT NULL DEFAULT 0,
  service_charge    DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  created_by        INT UNSIGNED NULL,
  created_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sr_number (request_number),
  KEY idx_sr_customer (customer_id),
  KEY idx_sr_status (status),
  KEY idx_sr_assigned (assigned_to),
  CONSTRAINT fk_sr_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE CASCADE,
  CONSTRAINT fk_sr_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE SET NULL,
  CONSTRAINT fk_sr_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE SET NULL,
  CONSTRAINT fk_sr_team FOREIGN KEY (team_id) REFERENCES service_teams (id) ON DELETE SET NULL,
  CONSTRAINT fk_sr_assigned FOREIGN KEY (assigned_to) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_sr_creator FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 12. WhatsApp, notifications, attachments, audit, settings
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS whatsapp_templates (
  id                      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name                    VARCHAR(100) NOT NULL,
  category                ENUM('followup','quotation','payment','order','general') NOT NULL DEFAULT 'general',
  body                    TEXT         NOT NULL,
  provider_template_name  VARCHAR(100) NULL,
  language_code           VARCHAR(10)  NOT NULL DEFAULT 'en',
  is_active               TINYINT(1)   NOT NULL DEFAULT 1,
  created_at              DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at              DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_wt_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS whatsapp_messages (
  id                   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  lead_id              INT UNSIGNED NULL,
  customer_id          INT UNSIGNED NULL,
  phone                VARCHAR(20)  NOT NULL,
  template_id          INT UNSIGNED NULL,
  body                 TEXT         NOT NULL,
  channel              ENUM('click_to_chat','cloud_api') NOT NULL DEFAULT 'click_to_chat',
  direction            ENUM('out','in') NOT NULL DEFAULT 'out',
  status               ENUM('prepared','opened','queued','sent','delivered','read','failed') NOT NULL DEFAULT 'prepared',
  provider             VARCHAR(40)  NULL,
  provider_message_id  VARCHAR(120) NULL,
  error_message        VARCHAR(255) NULL,
  sent_by              INT UNSIGNED NULL,
  created_at           DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at           DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_wm_lead (lead_id),
  KEY idx_wm_customer (customer_id),
  KEY idx_wm_provider (provider_message_id),
  CONSTRAINT fk_wm_lead FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE CASCADE,
  CONSTRAINT fk_wm_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE CASCADE,
  CONSTRAINT fk_wm_template FOREIGN KEY (template_id) REFERENCES whatsapp_templates (id) ON DELETE SET NULL,
  CONSTRAINT fk_wm_user FOREIGN KEY (sent_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notifications (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     INT UNSIGNED NOT NULL,
  type        VARCHAR(40)  NOT NULL,
  title       VARCHAR(150) NOT NULL,
  message     VARCHAR(500) NULL,
  link        VARCHAR(255) NULL,
  dedupe_key  VARCHAR(120) NULL,
  is_read     TINYINT(1)   NOT NULL DEFAULT 0,
  read_at     DATETIME     NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_notif_user (user_id, is_read, created_at),
  UNIQUE KEY uq_notif_dedupe (user_id, dedupe_key),
  CONSTRAINT fk_notif_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id   INT UNSIGNED NOT NULL,
  type      VARCHAR(40)  NOT NULL,
  in_app    TINYINT(1)   NOT NULL DEFAULT 1,
  email     TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, type),
  CONSTRAINT fk_np_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS attachments (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  entity_type    VARCHAR(30)  NOT NULL,
  entity_id      INT UNSIGNED NOT NULL,
  original_name  VARCHAR(255) NOT NULL,
  stored_name    VARCHAR(100) NOT NULL,
  mime_type      VARCHAR(100) NOT NULL,
  file_size      INT UNSIGNED NOT NULL,
  uploaded_by    INT UNSIGNED NULL,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_att_entity (entity_type, entity_id),
  CONSTRAINT fk_att_user FOREIGN KEY (uploaded_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id      INT UNSIGNED NULL,
  action       VARCHAR(40)  NOT NULL,
  entity_type  VARCHAR(40)  NOT NULL,
  entity_id    INT UNSIGNED NULL,
  old_values   MEDIUMTEXT   NULL,
  new_values   MEDIUMTEXT   NULL,
  ip_address   VARCHAR(45)  NULL,
  user_agent   VARCHAR(255) NULL,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_audit_entity (entity_type, entity_id),
  KEY idx_audit_user (user_id, created_at),
  KEY idx_audit_time (created_at),
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS company_settings (
  setting_key    VARCHAR(100) NOT NULL,
  setting_value  TEXT         NULL,
  updated_at     DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (setting_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS number_sequences (
  seq_key     VARCHAR(60)  NOT NULL,
  next_value  INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (seq_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS integrations (
  provider        VARCHAR(30)  NOT NULL,
  is_enabled      TINYINT(1)   NOT NULL DEFAULT 0,
  config          TEXT         NULL,
  status          VARCHAR(30)  NOT NULL DEFAULT 'not_configured',
  last_error      TEXT         NULL,
  last_synced_at  DATETIME     NULL,
  updated_at      DATETIME     NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (provider)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS integration_logs (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  provider    VARCHAR(30)  NOT NULL,
  event       VARCHAR(60)  NOT NULL,
  status      VARCHAR(20)  NOT NULL,
  message     VARCHAR(255) NULL,
  payload     MEDIUMTEXT   NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_il_provider (provider, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;

-- =====================================================================
--  SEED DATA
-- =====================================================================

INSERT IGNORE INTO roles (id, name, slug, description, is_system) VALUES
 (1, 'Super Admin',        'super_admin',        'Complete access to every module, user and setting', 1),
 (2, 'Admin',              'admin',              'Manages leads, employees, quotations, orders, products and reports', 1),
 (3, 'Sales Manager',      'sales_manager',      'Assigns leads, approves quotations and monitors the sales team', 1),
 (4, 'Sales Executive',    'sales_executive',    'Works assigned leads, follow-ups and quotations', 1),
 (5, 'Operations Manager', 'operations_manager', 'Runs confirmed orders, delivery and installation', 1),
 (6, 'Accounts Manager',   'accounts_manager',   'Invoices, payments and outstanding balances', 1);

INSERT IGNORE INTO permissions (slug, module, label, sort_order) VALUES
 ('dashboard.view',          'dashboard',     'View dashboard', 1),
 ('leads.view',              'leads',         'View own / assigned leads', 10),
 ('leads.view_all',          'leads',         'View all leads', 11),
 ('leads.create',            'leads',         'Create leads', 12),
 ('leads.edit',              'leads',         'Edit leads and change status', 13),
 ('leads.delete',            'leads',         'Delete leads', 14),
 ('leads.assign',            'leads',         'Assign / reassign leads', 15),
 ('leads.import',            'leads',         'Import leads', 16),
 ('leads.export',            'leads',         'Export leads', 17),
 ('leads.duplicates',        'leads',         'Review duplicate leads', 18),
 ('pipeline.view',           'pipeline',      'View sales pipeline', 20),
 ('pipeline.move',           'pipeline',      'Move leads between stages', 21),
 ('customers.view',          'customers',     'View own customers', 30),
 ('customers.view_all',      'customers',     'View all customers', 31),
 ('customers.create',        'customers',     'Create customers / convert leads', 32),
 ('customers.edit',          'customers',     'Edit customers', 33),
 ('customers.delete',        'customers',     'Delete customers', 34),
 ('customers.export',        'customers',     'Export customers', 35),
 ('products.view',           'products',      'View product catalogue', 40),
 ('products.manage',         'products',      'Create / edit products and categories', 41),
 ('products.import',         'products',      'Import / export products', 42),
 ('products.view_cost',      'products',      'See dealer and wholesale prices', 43),
 ('quotations.view',         'quotations',    'View own quotations', 50),
 ('quotations.view_all',     'quotations',    'View all quotations', 51),
 ('quotations.create',       'quotations',    'Create quotations', 52),
 ('quotations.edit',         'quotations',    'Edit quotations and update status', 53),
 ('quotations.approve',      'quotations',    'Approve quotations', 54),
 ('quotations.delete',       'quotations',    'Delete draft quotations', 55),
 ('orders.view',             'orders',        'View own orders', 60),
 ('orders.view_all',         'orders',        'View all orders', 61),
 ('orders.create',           'orders',        'Convert approved quotations to orders', 62),
 ('orders.update_status',    'orders',        'Update order progress', 63),
 ('orders.cancel',           'orders',        'Cancel orders', 64),
 ('invoices.view',           'payments',      'View invoices', 70),
 ('invoices.create',         'payments',      'Generate invoices', 71),
 ('invoices.cancel',         'payments',      'Cancel invoices', 72),
 ('payments.view',           'payments',      'View payments', 73),
 ('payments.record',         'payments',      'Record payments', 74),
 ('payments.void',           'payments',      'Void payments / record refunds', 75),
 ('inventory.view',          'inventory',     'View inventory', 80),
 ('inventory.adjust',        'inventory',     'Adjust stock and reverse stock', 81),
 ('inventory.allow_negative','inventory',     'Authorise negative stock', 82),
 ('inventory.warehouses',    'inventory',     'Manage warehouses', 83),
 ('suppliers.view',          'suppliers',     'View suppliers', 90),
 ('suppliers.manage',        'suppliers',     'Manage suppliers', 91),
 ('followups.view',          'followups',     'View own follow-ups', 100),
 ('followups.view_all',      'followups',     'View all follow-ups', 101),
 ('followups.manage',        'followups',     'Schedule / complete follow-ups', 102),
 ('tasks.view',              'tasks',         'View own tasks', 110),
 ('tasks.view_all',          'tasks',         'View all tasks', 111),
 ('tasks.manage',            'tasks',         'Create / update tasks', 112),
 ('team.view',               'team',          'View sales team', 120),
 ('team.performance',        'team',          'Compare employee performance', 121),
 ('users.manage',            'team',          'Manage users and employees', 122),
 ('campaigns.view',          'campaigns',     'View campaigns', 130),
 ('campaigns.manage',        'campaigns',     'Manage campaigns and metrics', 131),
 ('reports.leads',           'reports',       'Lead reports', 140),
 ('reports.sales',           'reports',       'Sales reports', 141),
 ('reports.financial',       'reports',       'Financial reports', 142),
 ('services.view',           'services',      'View delivery, installation and service', 150),
 ('services.manage',         'services',      'Manage delivery, installation and service', 151),
 ('whatsapp.use',            'communication', 'Use WhatsApp shortcuts and templates', 160),
 ('whatsapp.templates',      'communication', 'Manage message templates', 161),
 ('settings.manage',         'settings',      'Manage application settings', 170),
 ('roles.manage',            'settings',      'Manage roles and permissions', 171),
 ('audit.view',              'settings',      'View audit and login logs', 172),
 ('backup.manage',           'settings',      'Download database backups', 173),
 ('integrations.manage',     'settings',      'Manage API integrations', 174);

-- Super Admin: everything
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT 1, p.id FROM permissions p;

-- Admin: everything except system-level settings
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT 2, p.id FROM permissions p
WHERE p.slug NOT IN ('settings.manage','roles.manage','backup.manage','integrations.manage');

-- Sales Manager
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT 3, p.id FROM permissions p WHERE p.slug IN (
 'dashboard.view','leads.view','leads.view_all','leads.create','leads.edit','leads.assign','leads.import','leads.export','leads.duplicates',
 'pipeline.view','pipeline.move','customers.view','customers.view_all','customers.create','customers.edit','customers.export',
 'products.view','products.view_cost','quotations.view','quotations.view_all','quotations.create','quotations.edit','quotations.approve','quotations.delete',
 'orders.view','orders.view_all','orders.create','invoices.view','payments.view','inventory.view',
 'followups.view','followups.view_all','followups.manage','tasks.view','tasks.view_all','tasks.manage',
 'team.view','team.performance','campaigns.view','reports.leads','reports.sales','services.view','whatsapp.use');

-- Sales Executive
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT 4, p.id FROM permissions p WHERE p.slug IN (
 'dashboard.view','leads.view','leads.create','leads.edit','pipeline.view','pipeline.move',
 'customers.view','customers.create','customers.edit','products.view',
 'quotations.view','quotations.create','quotations.edit','orders.view',
 'followups.view','followups.manage','tasks.view','tasks.manage','services.view','whatsapp.use');

-- Operations Manager
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT 5, p.id FROM permissions p WHERE p.slug IN (
 'dashboard.view','customers.view','customers.view_all','products.view','products.manage',
 'orders.view','orders.view_all','orders.update_status','invoices.view',
 'inventory.view','inventory.adjust','inventory.warehouses','suppliers.view','suppliers.manage',
 'followups.view','followups.manage','tasks.view','tasks.view_all','tasks.manage',
 'services.view','services.manage','whatsapp.use');

-- Accounts Manager
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT 6, p.id FROM permissions p WHERE p.slug IN (
 'dashboard.view','customers.view','customers.view_all','customers.export','quotations.view','quotations.view_all',
 'orders.view','orders.view_all','invoices.view','invoices.create','invoices.cancel',
 'payments.view','payments.record','payments.void','reports.sales','reports.financial',
 'followups.view','followups.manage','tasks.view','tasks.manage','whatsapp.use');

INSERT IGNORE INTO lead_statuses (id, name, slug, color, sort_order, is_won, is_lost) VALUES
 (1,  'New Lead',              'new',                   '#8295A5', 1, 0, 0),
 (2,  'Contact Attempted',     'contact_attempted',     '#A39A8B', 2, 0, 0),
 (3,  'Contacted',             'contacted',             '#B99B72', 3, 0, 0),
 (4,  'Interested',            'interested',            '#C9A86A', 4, 0, 0),
 (5,  'Requirement Collected', 'requirement_collected', '#A88B63', 5, 0, 0),
 (6,  'Product Recommended',   'product_recommended',   '#9C8A6E', 6, 0, 0),
 (7,  'Quotation Sent',        'quotation_sent',        '#8E7B9A', 7, 0, 0),
 (8,  'Negotiation',           'negotiation',           '#D29A48', 8, 0, 0),
 (9,  'Order Confirmed',       'order_confirmed',       '#7C9A80', 9, 0, 0),
 (10, 'Payment Pending',       'payment_pending',       '#C08A55', 10, 0, 0),
 (11, 'Won',                   'won',                   '#66866A', 11, 1, 0),
 (12, 'Lost',                  'lost',                  '#C86E65', 12, 0, 1),
 (13, 'Future Follow-up',      'future_followup',       '#8C9AA6', 13, 0, 0);

INSERT IGNORE INTO lead_sources (name, sort_order) VALUES
 ('Facebook Ads',1),('Instagram Ads',2),('Google Ads',3),('Website',4),('WhatsApp',5),('IndiaMART',6),
 ('TradeIndia',7),('Justdial',8),('Referral',9),('Direct Call',10),('Walk-in',11),('Email',12),('Manual Entry',13),('Other',14);

INSERT IGNORE INTO lost_reasons (name, sort_order) VALUES
 ('Budget Issue',1),('Competitor Selected',2),('No Response',3),('Not Interested',4),('Project Cancelled',5),
 ('Incorrect Number',6),('Duplicate Lead',7),('Purchase Postponed',8),('Other',9);

INSERT IGNORE INTO product_categories (id, parent_id, name, slug, sort_order) VALUES
 (1, NULL, 'Strength Equipment',   'strength-equipment', 1),
 (2, NULL, 'Cardio Equipment',     'cardio-equipment', 2),
 (3, NULL, 'Free Weights',         'free-weights', 3),
 (4, NULL, 'Accessories',          'accessories', 4),
 (5, NULL, 'Complete Gym Setups',  'complete-gym-setups', 5);

INSERT IGNORE INTO product_categories (id, parent_id, name, slug, sort_order) VALUES
 (101,1,'Smith Machines','smith-machines',1),(102,1,'Power Racks','power-racks',2),(103,1,'Squat Racks','squat-racks',3),
 (104,1,'Cable Crossover Machines','cable-crossover-machines',4),(105,1,'Lat Pulldown Machines','lat-pulldown-machines',5),
 (106,1,'Chest Press Machines','chest-press-machines',6),(107,1,'Leg Press Machines','leg-press-machines',7),
 (108,1,'Pec Deck Machines','pec-deck-machines',8),(109,1,'Shoulder Press Machines','shoulder-press-machines',9),
 (110,1,'Functional Trainers','functional-trainers',10),
 (201,2,'Commercial Treadmills','commercial-treadmills',1),(202,2,'Home Treadmills','home-treadmills',2),
 (203,2,'Exercise Bikes','exercise-bikes',3),(204,2,'Spin Bikes','spin-bikes',4),(205,2,'Elliptical Trainers','elliptical-trainers',5),
 (206,2,'Cross Trainers','cross-trainers',6),(207,2,'Rowing Machines','rowing-machines',7),(208,2,'Stair Climbers','stair-climbers',8),
 (301,3,'Dumbbells','dumbbells',1),(302,3,'Barbells','barbells',2),(303,3,'Weight Plates','weight-plates',3),
 (304,3,'Kettlebells','kettlebells',4),(305,3,'Weight Benches','weight-benches',5),(306,3,'Adjustable Benches','adjustable-benches',6),
 (401,4,'Resistance Bands','resistance-bands',1),(402,4,'Gym Mats','gym-mats',2),(403,4,'Skipping Ropes','skipping-ropes',3),
 (404,4,'Gym Flooring','gym-flooring',4),(405,4,'Lifting Belts','lifting-belts',5),(406,4,'Gym Gloves','gym-gloves',6),
 (407,4,'Cable Attachments','cable-attachments',7),
 (501,5,'Home Gym Setup','home-gym-setup',1),(502,5,'Commercial Gym Setup','commercial-gym-setup',2),
 (503,5,'Hotel Gym Setup','hotel-gym-setup',3),(504,5,'Corporate Gym Setup','corporate-gym-setup',4),
 (505,5,'Society Gym Setup','society-gym-setup',5),(506,5,'Functional Training Zone','functional-training-zone',6);

INSERT IGNORE INTO warehouses (id, name, code, is_default) VALUES (1, 'Main Warehouse', 'MAIN', 1);

INSERT IGNORE INTO whatsapp_templates (name, category, body) VALUES
 ('Introduction', 'general', 'Hello {name}, thank you for your interest in {company}. I am {agent} and I will help you plan the right gym equipment for your requirement. When is a good time to talk?'),
 ('Follow-up reminder', 'followup', 'Hi {name}, this is {agent} from {company}. Following up on your gym equipment requirement. Can we schedule a quick call or a product demo this week?'),
 ('Quotation shared', 'quotation', 'Dear {name}, please find your quotation {quote_no} for {amount} here: {link}. The quotation is valid until {valid_until}. Happy to answer any questions. - {agent}, {company}'),
 ('Payment reminder', 'payment', 'Dear {name}, a gentle reminder that {amount} is pending against order {order_no}. Kindly arrange the payment at the earliest. Thank you - {company}'),
 ('Order update', 'order', 'Dear {name}, your order {order_no} is now: {order_status}. We will keep you updated on delivery and installation. - {company}');

INSERT IGNORE INTO integrations (provider, status) VALUES
 ('meta_lead_ads','not_configured'),('google_ads','not_configured'),('whatsapp_cloud','not_configured'),('website_form','not_configured');

INSERT IGNORE INTO company_settings (setting_key, setting_value) VALUES
 ('company_name', 'Your Company Name'),
 ('company_tagline', 'Commercial Gym Equipment & Complete Gym Setups'),
 ('company_address', ''),
 ('company_city', ''),
 ('company_state_code', '27'),
 ('company_pincode', ''),
 ('company_phone', ''),
 ('company_email', ''),
 ('company_website', ''),
 ('company_gstin', ''),
 ('company_pan', ''),
 ('company_logo', ''),
 ('bank_details', ''),
 ('authorised_signatory', 'Authorised Signatory'),
 ('currency_symbol', '₹'),
 ('lead_prefix', 'LD-'),
 ('customer_prefix', 'CUS-'),
 ('quote_prefix', 'QT/'),
 ('order_prefix', 'SO/'),
 ('invoice_prefix', 'INV/'),
 ('receipt_prefix', 'RCPT/'),
 ('service_prefix', 'SR-'),
 ('employee_prefix', 'EMP-'),
 ('quote_validity_days', '15'),
 ('invoice_due_days', '15'),
 ('charges_gst_rate', '18'),
 ('round_off_totals', '1'),
 ('quote_terms', '1. Prices are exclusive of GST unless stated.\n2. Delivery within 3-4 weeks from receipt of advance.\n3. Installation by our certified technicians.\n4. Warranty as per manufacturer terms from the date of installation.'),
 ('quote_payment_terms', '50% advance with purchase order, balance before dispatch.'),
 ('quote_delivery_terms', 'Delivery and installation at the customer site.'),
 ('invoice_terms', 'Goods once sold will not be taken back. Subject to local jurisdiction.'),
 ('duplicate_mode', 'warn'),
 ('assignment_mode', 'manual'),
 ('round_robin_last_user', '0'),
 ('reserve_on_order', '1'),
 ('default_warehouse_id', '1'),
 ('mail_driver', 'mail'),
 ('mail_from_email', ''),
 ('mail_from_name', ''),
 ('smtp_host', ''),
 ('smtp_port', '465'),
 ('smtp_secure', 'ssl'),
 ('smtp_user', ''),
 ('smtp_pass', ''),
 ('session_timeout_min', '120');
