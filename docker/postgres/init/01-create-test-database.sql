-- Runs once, when the PostgreSQL volume is first created.
-- crm_dev is created by POSTGRES_DB; crm_test is used by the automated end-to-end tests.
CREATE DATABASE crm_test;
