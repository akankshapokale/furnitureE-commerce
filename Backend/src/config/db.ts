import "./env";

import { Pool } from "pg";

// Hosted Postgres requires SSL. DB_SSL_VERIFY=true also checks the certificate
// (supply DB_CA_CERT when the provider, e.g. Aiven, uses its own CA).
const ssl =
  process.env.DB_SSL === "true"
    ? {
        rejectUnauthorized: process.env.DB_SSL_VERIFY === "true",
        ...(process.env.DB_CA_CERT ? { ca: process.env.DB_CA_CERT.replace(/\\n/g, "\n") } : {}),
      }
    : undefined;

const pool = new Pool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT) || 5432,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  ssl,

  // Keep small on serverless to stay under the DB connection limit
  max: Number(process.env.DB_POOL_MAX) || (process.env.VERCEL ? 2 : 10),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 15000,
});

pool.on("error", (error) => {
  console.error("Unexpected PostgreSQL pool error:", error);
});

export { pool };
