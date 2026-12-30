-- Payment integrity, checkout idempotency and hot-path indexes.
-- Additive and idempotent: no existing rows are changed or removed.

-- One gateway order per payment row; the captured payment id and refunds are tracked separately.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS razorpay_order_id TEXT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS razorpay_payment_id TEXT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS refunded_amount NUMERIC(12, 2) NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_razorpay_order ON payments (razorpay_order_id) WHERE razorpay_order_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_razorpay_payment ON payments (razorpay_payment_id) WHERE razorpay_payment_id IS NOT NULL;

-- A repeated checkout submit returns the same order instead of creating another one.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_user_idempotency ON orders (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

-- Set only for new, unpaid online orders. When it passes, reserved stock is released.
-- Orders created before this migration keep NULL and are never touched.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_expires_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_orders_payment_expiry ON orders (payment_expires_at) WHERE payment_expires_at IS NOT NULL;

-- Processed gateway events, so a redelivered webhook is applied once.
CREATE TABLE IF NOT EXISTS payment_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Foreign keys that are filtered/joined on but had no index.
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders (user_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items (order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_product ON order_items (product_id);
CREATE INDEX IF NOT EXISTS idx_payments_order ON payments (order_id);
CREATE INDEX IF NOT EXISTS idx_addresses_user ON addresses (user_id);

-- Used by the dashboard's Website Control pages. Declared in 009 but absent from some databases.
CREATE TABLE IF NOT EXISTS website_settings (
  id SERIAL PRIMARY KEY,
  section_key VARCHAR(100) UNIQUE NOT NULL,
  heading VARCHAR(255) NOT NULL,
  description TEXT,
  image_url TEXT,
  button_text VARCHAR(100),
  button_link TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
