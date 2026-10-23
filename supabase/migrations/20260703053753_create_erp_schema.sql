/*
# ERP Schema — Companies, Users, SKU Master, Price History, CMS, Images, Audit

## Overview
Creates the full Phase-1 schema for a multi-company e-commerce ERP:
SKU Master Data, Price History, platform-wise CMS content (Amazon/Flipkart),
and platform-tagged Image Management. All tables carry `company_id` so data
stays isolated per company. `sku_code` is unique per company (composite key).

## Tables created
1. `companies` — the two companies (Company A / Company B)
2. `app_users` — application-level user profile (linked to auth.users)
3. `user_company_access` — maps a user to one or more companies + role
4. `product_types`, `product_series`, `product_segments` — shared lookup masters
5. `skus` — SKU master data (one row per company+sku_code)
6. `price_history` — full MRP / Selling Price timeline per SKU
7. `cms_content` — platform-wise listing content (Amazon/Flipkart/…), config-driven via JSONB `content` field
8. `images` — platform-tagged image records per SKU (path stored, file in storage)
9. `audit_log` — who changed what and when, for every table

## Security
- RLS enabled on every table.
- Policies use `TO anon, authenticated` because this is a single-tenant back-office
  tool (no public sign-up); the anon-key client operates the app. Data isolation
  between companies is enforced in application logic via `company_id` filtering,
  not per-user RLS, matching the multi-company switcher requirement.

## Notes
- `sku_code` uniqueness is scoped per company: UNIQUE(company_id, sku_code).
- Price history: on update, old record effective_to = today, new record inserted.
- CMS content stored as JSONB so adding a new platform is a config change, not a schema change.
- Image records store the storage path; actual files live in Supabase Storage.
*/

-- 1. Companies
CREATE TABLE IF NOT EXISTS companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  code text NOT NULL UNIQUE,
  created_at timestamptz DEFAULT now()
);

-- 2. App users (profile, separate from auth.users)
CREATE TABLE IF NOT EXISTS app_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  full_name text,
  created_at timestamptz DEFAULT now()
);

-- 3. User ↔ company access with role
CREATE TABLE IF NOT EXISTS user_company_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'content_executive' CHECK (role IN ('admin','content_executive','image_executive')),
  can_switch_company boolean NOT NULL DEFAULT false,
  created_at timestamptz DEFAULT now(),
  UNIQUE(user_id, company_id)
);

-- 4. Lookup masters (shared across companies)
CREATE TABLE IF NOT EXISTS product_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  created_at timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS product_series (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  created_at timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS product_segments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  created_at timestamptz DEFAULT now()
);

-- 5. SKU Master
CREATE TABLE IF NOT EXISTS skus (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  sku_code text NOT NULL,
  prayag_code text,
  description text,
  color text,
  product_type text REFERENCES product_types(name) ON DELETE SET NULL,
  product_series text REFERENCES product_series(name) ON DELETE SET NULL,
  product_segment text REFERENCES product_segments(name) ON DELETE SET NULL,
  current_mrp numeric(12,2),
  current_selling_price numeric(12,2),
  created_by text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE(company_id, sku_code)
);
CREATE INDEX IF NOT EXISTS idx_skus_company ON skus(company_id);
CREATE INDEX IF NOT EXISTS idx_skus_prayag ON skus(company_id, prayag_code);

-- 6. Price History
CREATE TABLE IF NOT EXISTS price_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku_id uuid NOT NULL REFERENCES skus(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  price_type text NOT NULL CHECK (price_type IN ('MRP','Selling Price')),
  price_value numeric(12,2) NOT NULL,
  effective_from date NOT NULL,
  effective_to date,
  changed_by text,
  changed_on timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_price_history_sku ON price_history(sku_id);
CREATE INDEX IF NOT EXISTS idx_price_history_active ON price_history(company_id, price_type) WHERE effective_to IS NULL;

-- 7. CMS content (platform-wise, config-driven JSONB)
CREATE TABLE IF NOT EXISTS cms_content (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku_id uuid NOT NULL REFERENCES skus(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  platform text NOT NULL CHECK (platform IN ('amazon','flipkart','meesho','myntra')),
  content jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by text,
  updated_at timestamptz DEFAULT now(),
  UNIQUE(sku_id, platform)
);
CREATE INDEX IF NOT EXISTS idx_cms_company_platform ON cms_content(company_id, platform);

-- 8. Images (platform-tagged)
CREATE TABLE IF NOT EXISTS images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku_id uuid NOT NULL REFERENCES skus(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  platform text NOT NULL CHECK (platform IN ('amazon','flipkart','common')),
  storage_path text NOT NULL,
  file_name text,
  file_size bigint,
  mime_type text,
  sort_order int NOT NULL DEFAULT 0,
  uploaded_by text,
  uploaded_at timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_images_sku ON images(sku_id);
CREATE INDEX IF NOT EXISTS idx_images_company_platform ON images(company_id, platform);

-- 9. Audit log
CREATE TABLE IF NOT EXISTS audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid REFERENCES companies(id) ON DELETE SET NULL,
  table_name text NOT NULL,
  record_id uuid,
  action text NOT NULL CHECK (action IN ('INSERT','UPDATE','DELETE')),
  field_changes jsonb,
  changed_by text,
  changed_on timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_company ON audit_log(company_id, changed_on DESC);

-- ============ RLS ============
ALTER TABLE companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_company_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_series ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_segments ENABLE ROW LEVEL SECURITY;
ALTER TABLE skus ENABLE ROW LEVEL SECURITY;
ALTER TABLE price_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE cms_content ENABLE ROW LEVEL SECURITY;
ALTER TABLE images ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;

-- Helper: anon+auth CRUD for all tables (single-tenant back-office tool)
CREATE OR REPLACE FUNCTION anon_crud_policies(tbl text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('DROP POLICY IF EXISTS %I ON %I;', 'anon_select_'||tbl, tbl);
  EXECUTE format('CREATE POLICY %I ON %I FOR SELECT TO anon, authenticated USING (true);', 'anon_select_'||tbl, tbl);
  EXECUTE format('DROP POLICY IF EXISTS %I ON %I;', 'anon_insert_'||tbl, tbl);
  EXECUTE format('CREATE POLICY %I ON %I FOR INSERT TO anon, authenticated WITH CHECK (true);', 'anon_insert_'||tbl, tbl);
  EXECUTE format('DROP POLICY IF EXISTS %I ON %I;', 'anon_update_'||tbl, tbl);
  EXECUTE format('CREATE POLICY %I ON %I FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);', 'anon_update_'||tbl, tbl);
  EXECUTE format('DROP POLICY IF EXISTS %I ON %I;', 'anon_delete_'||tbl, tbl);
  EXECUTE format('CREATE POLICY %I ON %I FOR DELETE TO anon, authenticated USING (true);', 'anon_delete_'||tbl, tbl);
END $$;

SELECT anon_crud_policies('companies');
SELECT anon_crud_policies('app_users');
SELECT anon_crud_policies('user_company_access');
SELECT anon_crud_policies('product_types');
SELECT anon_crud_policies('product_series');
SELECT anon_crud_policies('product_segments');
SELECT anon_crud_policies('skus');
SELECT anon_crud_policies('price_history');
SELECT anon_crud_policies('cms_content');
SELECT anon_crud_policies('images');
SELECT anon_crud_policies('audit_log');

-- ============ Seed data ============
INSERT INTO companies (name, code) VALUES
  ('Prayag Enterprises', 'PRY'),
  ('Prayag Commerce', 'PRC')
ON CONFLICT (code) DO NOTHING;

INSERT INTO product_types (name) VALUES
  ('T-Shirt'),('Shirt'),('Kurta'),('Trousers'),('Jeans'),('Jacket'),('Saree'),('Dress')
ON CONFLICT (name) DO NOTHING;

INSERT INTO product_series (name) VALUES
  ('Classic'),('Premium'),('Casual'),('Formal'),('Festive'),('Sport'),('Eco')
ON CONFLICT (name) DO NOTHING;

INSERT INTO product_segments (name) VALUES
  ('Men'),('Women'),('Kids'),('Unisex')
ON CONFLICT (name) DO NOTHING;
