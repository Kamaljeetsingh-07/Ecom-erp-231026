/*
# Seed Auth Users + App Profiles + Company Access

## Overview
Creates three test users in Supabase Auth (admin, content executive, image executive),
links them to app_users profiles, and assigns company access with roles.
This makes the login page authenticate against real backend users —
the role and company access are decided by the backend, not selected at login.

## Users created
1. admin@prayag.com / admin123 — Admin/Owner, access to BOTH companies, can switch
2. content@prayag.com / content123 — Content Executive, locked to Company A (Prayag Enterprises)
3. image@prayag.com / image123 — Image Executive, locked to Company A (Prayag Enterprises)

## Tables modified
- auth.users (3 new users with hashed passwords)
- app_users (3 new profiles linked to auth.users)
- user_company_access (4 access rows — admin gets 2, others get 1 each)

## Notes
- Passwords are bcrypt-hashed using crypt() with the pgcrypto extension.
- Email confirmation is OFF — users can sign in immediately.
- The admin user has can_switch_company=true and access to both companies.
*/

-- Ensure pgcrypto is available for crypt()
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Insert auth users with bcrypt-hashed passwords
-- Using cost factor 10 to match Supabase's default
INSERT INTO auth.users (
  instance_id,
  id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  created_at,
  updated_at,
  raw_app_meta_data,
  raw_user_meta_data,
  is_sso_user
)
SELECT
  '00000000-0000-0000-0000-000000000000',
  gen_random_uuid(),
  'authenticated',
  'authenticated',
  email,
  crypt(password, gen_salt('bf', 10)),
  now(),
  now(),
  now(),
  '{}'::jsonb,
  '{}'::jsonb,
  false
FROM (VALUES
  ('admin@prayag.com', 'admin123'),
  ('content@prayag.com', 'content123'),
  ('image@prayag.com', 'image123')
) AS t(email, password)
WHERE NOT EXISTS (SELECT 1 FROM auth.users WHERE auth.users.email = t.email);

-- Link to app_users profiles
INSERT INTO app_users (auth_id, email, full_name)
SELECT u.id, u.email, name
FROM auth.users u
JOIN (VALUES
  ('admin@prayag.com', 'Prayag Admin'),
  ('content@prayag.com', 'Content Executive'),
  ('image@prayag.com', 'Image Executive')
) AS t(email, name) ON t.email = u.email
WHERE NOT EXISTS (SELECT 1 FROM app_users WHERE app_users.email = u.email);

-- Assign company access with roles
-- Admin: both companies, can switch
INSERT INTO user_company_access (user_id, company_id, role, can_switch_company)
SELECT au.id, c.id, 'admin', true
FROM app_users au, companies c
WHERE au.email = 'admin@prayag.com'
  AND NOT EXISTS (
    SELECT 1 FROM user_company_access uca WHERE uca.user_id = au.id AND uca.company_id = c.id
  );

-- Content Executive: Company A only
INSERT INTO user_company_access (user_id, company_id, role, can_switch_company)
SELECT au.id, c.id, 'content_executive', false
FROM app_users au, companies c
WHERE au.email = 'content@prayag.com' AND c.code = 'PRY'
  AND NOT EXISTS (
    SELECT 1 FROM user_company_access uca WHERE uca.user_id = au.id AND uca.company_id = c.id
  );

-- Image Executive: Company A only
INSERT INTO user_company_access (user_id, company_id, role, can_switch_company)
SELECT au.id, c.id, 'image_executive', false
FROM app_users au, companies c
WHERE au.email = 'image@prayag.com' AND c.code = 'PRY'
  AND NOT EXISTS (
    SELECT 1 FROM user_company_access uca WHERE uca.user_id = au.id AND uca.company_id = c.id
  );
