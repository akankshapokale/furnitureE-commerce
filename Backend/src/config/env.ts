import dotenv from "dotenv";

// Local development always follows Backend/.env; a deployed process keeps the platform's variables,
// and tests never read .env, so they cannot reach a real database.
if (process.env.NODE_ENV !== "test") {
  dotenv.config({ override: process.env.NODE_ENV !== "production", quiet: true });
}

export const isProduction = process.env.NODE_ENV === "production";

const MIN_SECRET_LENGTH = 32;

const list = (value: string | undefined) =>
  (value ?? "")
    .split(",")
    .map((item) => item.trim().replace(/\/+$/, ""))
    .filter(Boolean);

/** Browser origins allowed to call the API, e.g. "https://shop.example.com,https://admin.example.com". */
export const corsOrigins = list(process.env.CORS_ORIGINS);

const LOCAL_ORIGIN =
  /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2})(:\d+)?$/;

export const isAllowedOrigin = (origin: string) =>
  corsOrigins.includes(origin) || (!isProduction && LOCAL_ORIGIN.test(origin));

/** Refuses to start a production process that is insecure or cannot work; only warns in development. */
export const validateEnv = () => {
  const errors: string[] = [];
  const warnings: string[] = [];

  for (const key of ["DB_HOST", "DB_USER", "DB_PASSWORD", "DB_NAME", "GOOGLE_CLIENT_ID"]) {
    if (!process.env[key]?.trim()) errors.push(`${key} is not set`);
  }
  if ((process.env.JWT_SECRET ?? "").length < MIN_SECRET_LENGTH) {
    errors.push(`JWT_SECRET must be a random string of at least ${MIN_SECRET_LENGTH} characters`);
  }
  if (corsOrigins.length === 0) {
    errors.push("CORS_ORIGINS must list the website and dashboard origins");
  }

  if (!process.env.RAZORPAY_KEY_ID?.trim() || !process.env.RAZORPAY_KEY_SECRET?.trim()) {
    warnings.push("Razorpay keys are not set: online payments are disabled");
  } else {
    if (isProduction && process.env.RAZORPAY_KEY_ID.trim().startsWith("rzp_test_")) {
      warnings.push("Razorpay is using TEST keys in production: no real money will be collected");
    }
    if (!process.env.RAZORPAY_WEBHOOK_SECRET?.trim()) {
      warnings.push("RAZORPAY_WEBHOOK_SECRET is not set: payment webhooks are rejected");
    }
  }
  if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
    warnings.push("Cloudinary is not configured: image uploads will fail");
  }
  if (!["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD"].every((key) => process.env[key]?.trim())) {
    warnings.push("SMTP is not configured: no emails are sent");
  }
  if (process.env.DB_SSL === "true" && process.env.DB_SSL_VERIFY !== "true") {
    warnings.push("DB_SSL_VERIFY is not true: the database certificate is not verified");
  }

  for (const warning of warnings) console.warn(`[config] ${warning}`);

  if (errors.length > 0) {
    for (const error of errors) (isProduction ? console.error : console.warn)(`[config] ${error}`);
    if (isProduction) {
      throw new Error("Refusing to start with an unsafe production configuration");
    }
  }
};
