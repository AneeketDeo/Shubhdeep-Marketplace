-- Run this idempotent migration in your Supabase SQL Editor to upgrade an existing database

-- 1. Allow 'cancelled' in orders.status check constraint
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check
  CHECK (status IN ('pending', 'shipped', 'delivered', 'cancelled'));

-- 2. Add optional MRP column to products for discount display
ALTER TABLE products ADD COLUMN IF NOT EXISTS mrp NUMERIC(10, 2);

-- 3. Ensure settings table exists (for Razorpay toggle)
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

INSERT INTO settings (key, value)
VALUES ('razorpay_enabled', '{"enabled": true}'::jsonb)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE settings ENABLE ROW LEVEL SECURITY;

-- 4. Enable trigram extension & index for faster product search
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS idx_products_title_trgm ON products USING gin (title gin_trgm_ops);

-- 5. Optional table to log customer contact inquiries
CREATE TABLE IF NOT EXISTS contact_messages (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE contact_messages ENABLE ROW LEVEL SECURITY;

-- 6. Customer billing & subscription management profiles
CREATE TABLE IF NOT EXISTS billing_profiles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL DEFAULT 'standard',
  subscription_status TEXT NOT NULL DEFAULT 'free',
  next_billing_date TIMESTAMP WITH TIME ZONE,
  promo_code TEXT,
  payment_methods JSONB NOT NULL DEFAULT '[]'::jsonb,
  seats JSONB NOT NULL DEFAULT '[]'::jsonb,
  billing_events JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE billing_profiles ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'billing_profiles' AND policyname = 'Users can view own billing profile'
  ) THEN
    CREATE POLICY "Users can view own billing profile" ON billing_profiles
      FOR SELECT USING (auth.uid() = user_id);
  END IF;
END $$;

-- 7. Structured application & audit logs (SOC 2: 365-day retention policy)
CREATE TABLE IF NOT EXISTS application_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  retain_until TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT (NOW() + INTERVAL '365 days'),
  level TEXT NOT NULL CHECK (level IN ('debug', 'info', 'warn', 'error')),
  category TEXT NOT NULL,
  event TEXT NOT NULL,
  message TEXT NOT NULL,
  request_id TEXT,
  user_id UUID,
  actor_email TEXT,
  duration_ms INTEGER,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

ALTER TABLE application_logs ADD COLUMN IF NOT EXISTS retain_until TIMESTAMP WITH TIME ZONE DEFAULT (NOW() + INTERVAL '365 days');

CREATE INDEX IF NOT EXISTS idx_application_logs_created_at ON application_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_application_logs_retain_until ON application_logs (retain_until);
CREATE INDEX IF NOT EXISTS idx_application_logs_level_category ON application_logs (level, category);

ALTER TABLE application_logs ENABLE ROW LEVEL SECURITY;
