import "./config/env";

import fs from "fs";
import path from "path";
import app from "./app";
import { pool } from "./config/db";
import { validateEnv } from "./config/env";
import { expireUnpaidOrders } from "./utils/payments";

const PORT = Number(process.env.PORT) || 5000;
const EXPIRY_CHECK_MS = 5 * 60_000;

validateEnv();

// Keep the staff schema present across local and deployed databases. This is
// idempotent and avoids staff creation failing when a deployment has not yet
// run the standalone SQL migration.
const startServer = async () => {
  // Optional migration — never crash the server if DB is temporarily unreachable
  try {
    await pool.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS department TEXT");
    await pool.query("ALTER TABLE order_items ADD COLUMN IF NOT EXISTS inventory_deducted BOOLEAN NOT NULL DEFAULT FALSE");
    await pool.query("ALTER TABLE hero_banners ADD COLUMN IF NOT EXISTS display_order INTEGER");
    await pool.query(`
      WITH ordered AS (
        SELECT id, ROW_NUMBER() OVER (ORDER BY id ASC) AS next_order
        FROM hero_banners
      )
      UPDATE hero_banners AS banners
      SET display_order = ordered.next_order
      FROM ordered
      WHERE banners.id = ordered.id
        AND banners.display_order IS NULL
    `);
    await pool.query("ALTER TABLE hero_banners ALTER COLUMN display_order SET DEFAULT 0");
    await pool.query("ALTER TABLE hero_banners ALTER COLUMN display_order SET NOT NULL");
    await pool.query("CREATE INDEX IF NOT EXISTS idx_hero_banners_display_order ON hero_banners (display_order, id)");
  } catch (error) {
    console.warn("Warning: Staff schema migration skipped:", (error as Error).message);
  }
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS product_reviews (
        id SERIAL PRIMARY KEY,
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        reviewer_name VARCHAR(120) NOT NULL,
        rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
        title VARCHAR(160),
        comment TEXT,
        image_url TEXT,
        image_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
        is_verified_purchase BOOLEAN NOT NULL DEFAULT FALSE,
        status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'hidden')),
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await pool.query("ALTER TABLE product_reviews ADD COLUMN IF NOT EXISTS image_url TEXT");
    await pool.query("ALTER TABLE product_reviews ADD COLUMN IF NOT EXISTS image_urls JSONB NOT NULL DEFAULT '[]'::jsonb");
    await pool.query(`
      UPDATE product_reviews
      SET image_urls = jsonb_build_array(image_url)
      WHERE image_url IS NOT NULL AND image_url <> '' AND image_urls = '[]'::jsonb
    `);
    await pool.query("CREATE INDEX IF NOT EXISTS idx_product_reviews_product ON product_reviews (product_id, status)");
  } catch (error) {
    console.warn("Warning: Product review schema setup skipped:", (error as Error).message);
  }
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS custom_size_requests (
        id BIGSERIAL PRIMARY KEY,
        request_id TEXT NOT NULL UNIQUE,
        customer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        customer_name TEXT NOT NULL,
        customer_email TEXT NOT NULL,
        customer_phone TEXT,
        product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
        product_name TEXT NOT NULL,
        product_image TEXT,
        length_cm NUMERIC(10, 2) NOT NULL CHECK (length_cm > 0),
        width_cm NUMERIC(10, 2) NOT NULL CHECK (width_cm > 0),
        height_cm NUMERIC(10, 2) NOT NULL CHECK (height_cm > 0),
        measurement_unit TEXT NOT NULL DEFAULT 'CM' CHECK (measurement_unit = 'CM'),
        status TEXT NOT NULL DEFAULT 'Pending'
          CHECK (status IN ('Pending', 'Under Review', 'Quotation Sent', 'Approved', 'Rejected')),
        admin_remarks TEXT,
        quotation_amount NUMERIC(12, 2) CHECK (quotation_amount IS NULL OR quotation_amount >= 0),
        quotation_details TEXT,
        customer_decision TEXT CHECK (customer_decision IS NULL OR customer_decision IN ('Accepted', 'Rejected')),
        customer_decided_at TIMESTAMPTZ,
        quotation_sent_at TIMESTAMPTZ,
        order_id INTEGER UNIQUE REFERENCES orders(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await pool.query(`ALTER TABLE custom_size_requests ADD COLUMN IF NOT EXISTS order_id INTEGER UNIQUE REFERENCES orders(id) ON DELETE SET NULL`);
    await pool.query(`ALTER TABLE custom_size_requests ADD COLUMN IF NOT EXISTS additional_charges NUMERIC(12, 2) DEFAULT 0 CHECK (additional_charges IS NULL OR additional_charges >= 0)`);
    await pool.query(`ALTER TABLE custom_size_requests ADD COLUMN IF NOT EXISTS terms_and_conditions TEXT`);
    await pool.query(`ALTER TABLE custom_size_requests ADD COLUMN IF NOT EXISTS validity_date DATE`);
    await pool.query(`ALTER TABLE custom_size_requests ADD COLUMN IF NOT EXISTS reference_image TEXT`);
    await pool.query(`ALTER TABLE custom_size_requests ADD COLUMN IF NOT EXISTS customer_rejection_reason TEXT`);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS custom_size_request_history (
        id BIGSERIAL PRIMARY KEY,
        request_id BIGINT NOT NULL REFERENCES custom_size_requests(id) ON DELETE CASCADE,
        from_status TEXT,
        to_status TEXT NOT NULL,
        action_by_type TEXT NOT NULL CHECK (action_by_type IN ('customer', 'admin', 'system')),
        action_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        action_by_name TEXT,
        remarks TEXT,
        metadata JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_csr_history_request ON custom_size_request_history(request_id, created_at ASC)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS custom_size_requests_customer_created_idx ON custom_size_requests (customer_id, created_at DESC)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS custom_size_requests_status_created_idx ON custom_size_requests (status, created_at DESC)`);
  } catch (error) {
    console.warn("Warning: Custom size request schema setup skipped:", (error as Error).message);
  }
  try {
    // Additive and idempotent. Ordering and paying depend on it, so say so loudly if it fails.
    await pool.query(fs.readFileSync(path.join(__dirname, "../migrations/046_payment_integrity.sql"), "utf8"));
  } catch (error) {
    console.error("Migration 046_payment_integrity failed, checkout will not work:", (error as Error).message);
  }

  const server = app.listen(PORT, (error) => {
    if (error) {
      console.error(`Could not start on port ${PORT}:`, error.message);
      process.exit(1);
    }
    console.log(`Server running on http://localhost:${PORT}`);
  });

  const expiryTimer = setInterval(() => {
    expireUnpaidOrders().catch((error) => console.error("Unpaid order check failed:", error));
  }, EXPIRY_CHECK_MS);

  // Let requests in progress (a payment, for example) finish before a redeploy stops the process.
  const shutDown = () => {
    clearInterval(expiryTimer);
    server.close(() => void pool.end().finally(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.once("SIGTERM", shutDown);
  process.once("SIGINT", shutDown);
};

process.on("unhandledRejection", (error) => console.error("Unhandled rejection:", error));

void startServer();
