// Test environment: a throwaway local database, a fake Razorpay, no .env.
// Run with: TEST_DATABASE_URL=postgres://user@127.0.0.1:5432/shop_test npm test
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import { AddressInfo } from "node:net";
import path from "node:path";

const url = new URL(process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:5432/shop_test");
// The schema is dropped and recreated, so refuse anything that could be real.
assert.ok(["127.0.0.1", "localhost"].includes(url.hostname) && url.pathname.endsWith("_test"),
  "TEST_DATABASE_URL must be a local database whose name ends in _test");

export const KEY_SECRET = "test-key-secret";
export const WEBHOOK_SECRET = "test-webhook-secret";

Object.assign(process.env, {
  NODE_ENV: "test",
  TRUST_PROXY: "1",
  DB_HOST: url.hostname,
  DB_PORT: url.port || "5432",
  DB_USER: decodeURIComponent(url.username),
  DB_PASSWORD: decodeURIComponent(url.password),
  DB_NAME: url.pathname.slice(1),
  DB_SSL: "false",
  JWT_SECRET: "test-secret-that-is-long-enough-0123456789",
  GOOGLE_CLIENT_ID: "test.apps.googleusercontent.com",
  RAZORPAY_KEY_ID: "rzp_test_fake",
  RAZORPAY_KEY_SECRET: KEY_SECRET,
  RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
  ADMIN_EMAIL: "owner@example.test",
  WEBSITE_URL: "https://shop.example.test/",
});

/* eslint-disable @typescript-eslint/no-require-imports */
const { pool } = require("../src/config/db") as typeof import("../src/config/db");
const razorpayConfig = require("../src/config/razorpay") as { getRazorpayClient: unknown };
const { signToken } = require("../src/controllers/authController") as typeof import("../src/controllers/authController");
const app = (require("../src/app") as typeof import("../src/app")).default;
export { pool, signToken };

export const gateway = {
  orders: [] as any[],
  payments: new Map<string, any>(),
  offline: false,
  pay(orderId: string, status = "captured", method = "upi") {
    const order = gateway.orders.find((item) => item.id === orderId);
    const payment = { id: `pay_${crypto.randomUUID()}`, order_id: orderId, amount: order.amount, currency: "INR", status, method };
    gateway.payments.set(payment.id, payment);
    return payment;
  },
};
const online = () => {
  if (gateway.offline) throw new Error("gateway unreachable");
};
razorpayConfig.getRazorpayClient = () => ({
  orders: {
    create: async (input: any) => {
      online();
      const order = { id: `order_${crypto.randomUUID()}`, ...input };
      gateway.orders.push(order);
      return order;
    },
    fetchPayments: async (id: string) => {
      online();
      return { items: [...gateway.payments.values()].filter((item) => item.order_id === id) };
    },
  },
  payments: {
    fetch: async (id: string) => {
      online();
      const payment = gateway.payments.get(id);
      if (!payment) throw new Error("not found");
      return payment;
    },
    capture: async (id: string) => {
      online();
      const payment = gateway.payments.get(id);
      payment.status = "captured";
      return payment;
    },
  },
});

export const outbox: { to: string; subject: string; text: string; html: string; replyTo?: { name: string; address: string } }[] = [];
export const mail = { broken: false };
const mailConfig = require("../src/config/mail") as { getMailTransport: unknown };
mailConfig.getMailTransport = () => ({
  sendMail: async (message: any) => {
    if (mail.broken) throw new Error("smtp unreachable");
    outbox.push(message);
  },
});

let base = "";
const server = app.listen(0, "127.0.0.1");

export const start = async () => {
  const migration = fs.readFileSync(path.join(__dirname, "../migrations/046_payment_integrity.sql"), "utf8");
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await pool.query(fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8"));
  await pool.query(migration);
  await pool.query(migration); // must be repeatable: the server runs it at every start
  if (!server.listening) await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

export const stop = async () => {
  server.closeAllConnections();
  server.close();
  await pool.end();
};

export const call = async (method: string, route: string, options: { token?: string; body?: unknown; headers?: Record<string, string> } = {}) => {
  const raw = typeof options.body === "string";
  const response = await fetch(base + route, {
    method,
    headers: {
      // A new visitor each time, so that only the rate limit test meets the rate limit
      "X-Forwarded-For": `10.${crypto.randomInt(256)}.${crypto.randomInt(256)}.${crypto.randomInt(256)}`,
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...options.headers,
    },
    body: options.body === undefined ? undefined : raw ? (options.body as string) : JSON.stringify(options.body),
  });
  const text = await response.text();
  let body: any = text;
  try { body = JSON.parse(text); } catch { /* not JSON */ }
  return { status: response.status, body, headers: response.headers };
};

export const addUser = async (name: string, role = "customer", permissions: string[] = []) => {
  const { rows } = await pool.query(
    `INSERT INTO users (name, email, phone, role, permissions) VALUES ($1, $2, '9999999999', $3, $4) RETURNING id, role`,
    [name, `${name}@example.test`, role, permissions]
  );
  return { id: rows[0].id as number, token: signToken(rows[0]) };
};

export const addAddress = async (userId: number) =>
  (await pool.query(
    `INSERT INTO addresses (user_id, address_line1, city, state, postal_code) VALUES ($1, '1 Test Street', 'Pune', 'MH', '411001') RETURNING id`,
    [userId]
  )).rows[0].id as number;

export const addProduct = async (values: { name?: string; price?: number; discount?: number | null; stock?: number; specifications?: unknown; status?: string } = {}) => {
  const slug = crypto.randomUUID();
  const category = (await pool.query(`INSERT INTO categories (name) VALUES ($1) RETURNING id`, [slug])).rows[0].id;
  return (await pool.query(
    `INSERT INTO products (category_id, name, slug, price, discount_price, stock_quantity, status, specifications)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [category, values.name ?? "Desk", slug, values.price ?? 12000, values.discount ?? null, values.stock ?? 10, values.status ?? "active", JSON.stringify(values.specifications ?? [])]
  )).rows[0].id as number;
};

export const one = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows[0];

export const sign = (payload: string, secret: string) => crypto.createHmac("sha256", secret).update(payload).digest("hex");
