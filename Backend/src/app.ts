import "./config/env";

import path from "path";
import compression from "compression";
import cors from "cors";
import express from "express";
import helmet from "helmet";

import { isAllowedOrigin } from "./config/env";
import { pool } from "./config/db";
import { apiLimiter, clearCacheOnWrite, errorHandler, hideServerErrors, notFound } from "./middleware/http";
import addressRoutes from "./routes/addressRoutes";
import authRoutes from "./routes/authRoutes";
import categoryRoutes from "./routes/categoryRoutes";
import contactRoutes from "./routes/contactRoutes";
import customSizeRequestRoutes from "./routes/customSizeRequestRoutes";
import mediaRoutes from "./routes/mediaRoutes";
import offerRoutes from "./routes/offerRoutes";
import orderItemRoutes from "./routes/orderItemRoutes";
import orderRoutes from "./routes/orderRoutes";
import paymentRoutes from "./routes/paymentRoutes";
import peopleRoutes from "./routes/peopleRoutes";
import productRoutes from "./routes/productRoutes";
import reviewRoutes from "./routes/reviewRoutes";
import shipmentRoutes from "./routes/shipmentRoutes";
import subCategoryRoutes from "./routes/subCategoryRoutes";
import uploadRoutes from "./routes/uploadRoutes";
import userRoutes from "./routes/userRoutes";
import websiteContentRoutes from "./routes/websiteContentRoutes";
import websiteControlRoutes from "./routes/websiteControlRoutes";

const app = express();

// How many proxies to trust, so that rate limits see the visitor's address and not the proxy's.
app.set("trust proxy", Number(process.env.TRUST_PROXY) || 0);
app.disable("x-powered-by");

// Images and JSON are loaded by the website and dashboard from their own origins.
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({ origin: (origin, done) => done(null, !origin || isAllowedOrigin(origin)), maxAge: 600 }));
app.use(compression());

// Product images referenced by relative path live in website/public. A given file never
// changes in place, so browsers may keep it.
app.use(
  express.static(path.join(__dirname, "../../website/public"), {
    index: false,
    maxAge: "30d",
    setHeaders: (res) => res.setHeader("Cache-Control", "public, max-age=2592000, stale-while-revalidate=604800"),
  })
);

app.get("/", (_req, res) => {
  res.json({ message: "Furniture Backend API is running" });
});

// For uptime checks and the hosting platform
app.get(["/api/health", "/api/test-db"], async (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", database: "connected" });
  } catch (error) {
    console.error("Health check failed:", error);
    res.status(503).json({ status: "error", database: "unavailable" });
  }
});

// The webhook signature covers the exact bytes Razorpay sent, so keep them unparsed.
app.use("/api/payments/webhook", express.raw({ type: "*/*", limit: "1mb" }));
app.use(express.json({ limit: "1mb" }));

app.use("/api", (req, res, next) => {
  // Private by default; the public catalogue routes opt in to revalidation (publicCache).
  res.setHeader("Cache-Control", "no-store");
  if (req.path === "/payments/webhook") return next();
  apiLimiter(req, res, next);
});
app.use("/api", hideServerErrors, clearCacheOnWrite);

app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/people", peopleRoutes); // employee management (admin only)
app.use("/api/products", productRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/sub-categories", subCategoryRoutes);
app.use("/api/shipments", shipmentRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/addresses", addressRoutes);
app.use("/api/order-items", orderItemRoutes);
app.use("/api/website-control", websiteControlRoutes);
app.use("/api/website-content", websiteContentRoutes);
app.use("/api/offers", offerRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/custom-size-requests", customSizeRequestRoutes);
app.use("/api/contact", contactRoutes);
app.use("/api/upload", uploadRoutes);
app.use("/api/media", mediaRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
