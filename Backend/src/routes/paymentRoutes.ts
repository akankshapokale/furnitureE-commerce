import express from "express";

import {
  confirmCashOnDelivery,
  createPayment,
  getPaymentById,
  getPayments,
  handleWebhook,
  reportPaymentFailure,
  verifyPayment,
} from "../controllers/paymentController";
import { requireActiveUser } from "../middleware/auth";
import { checkoutLimiter, numericId } from "../middleware/http";
import { requireAnyPermission } from "../middleware/staff";

const router = express.Router();

router.param("id", numericId);

// Dashboard pages that read payments. Records are written only by the flows below.
const canReadPayments = requireAnyPermission("payments", "dashboard", "orders", "customers", "sales", "reports");

router.get("/", canReadPayments, getPayments);
router.get("/:id", canReadPayments, getPaymentById);

// Signed by Razorpay instead of a user token. app.ts gives it the raw body.
router.post("/webhook", handleWebhook);

// Customer checkout, always for their own order
router.post("/", checkoutLimiter, requireActiveUser, createPayment);
router.post("/verify", checkoutLimiter, requireActiveUser, verifyPayment);
router.post("/failure", checkoutLimiter, requireActiveUser, reportPaymentFailure);
router.post("/cod", checkoutLimiter, requireActiveUser, confirmCashOnDelivery);

export default router;
