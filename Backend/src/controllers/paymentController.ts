import { Request, Response } from "express";
import { pool } from "../config/db";
import { getRazorpayClient } from "../config/razorpay";
import { isId } from "../middleware/http";
import { isCancelled } from "../utils/orders";
import {
  GatewayPayment,
  PARTIAL_COD_LABEL,
  ensureCaptured,
  hasValidSignature,
  inTransaction,
  recordCapturedPayment,
  reconcileGatewayOrder,
  toPaise,
} from "../utils/payments";
import { PARTIAL_COD_ADVANCE_RATE } from "../utils/pricing";

const ONLINE_METHODS: Record<string, string> = {
  upi: "UPI",
  card: "Card",
  netbanking: "Net Banking",
  partial_cod: PARTIAL_COD_LABEL,
};

const summary = (order: any, payment: any) => {
  const total = Number(order.total_amount);
  const paidOnline = payment.payment_status === "paid" ? Number(payment.amount) : 0;
  return {
    order: {
      id: order.id,
      order_number: order.order_number,
      status: order.status,
      payment_status: order.payment_status,
      total_amount: order.total_amount,
    },
    payment: {
      id: payment.id,
      transaction_id: payment.transaction_id,
      payment_method: payment.payment_method,
      payment_status: payment.payment_status,
      amount: payment.amount,
    },
    needs_review: payment.payment_status === "paid" && !!payment.failure_reason,
    amount_paid_online: paidOnline,
    amount_due_on_delivery: Math.max(0, total - paidOnline),
  };
};

const loadOwnOrder = async (orderId: unknown, userId: number) =>
  isId(orderId)
    ? (await pool.query(`SELECT * FROM orders WHERE id = $1 AND user_id = $2`, [orderId, userId])).rows[0]
    : undefined;

/** The payment that settles an order: anything paid, or an agreed cash on delivery. */
const settledPayment = async (orderId: number) =>
  (
    await pool.query(
      `SELECT * FROM payments
       WHERE order_id = $1 AND (payment_status = 'paid' OR (payment_method = 'Cash on Delivery' AND payment_status = 'pending'))
       ORDER BY (payment_status = 'paid') DESC, id LIMIT 1`,
      [orderId]
    )
  ).rows[0];

const orderNotFound = (res: Response) => res.status(404).json({ success: false, message: "Order not found" });
const orderCancelled = (res: Response) =>
  res.status(409).json({ success: false, code: "ORDER_CLOSED", message: "This order was cancelled. Please place it again from your cart." });

// POST /api/payments  { order_id, method: upi | card | netbanking | partial_cod }
// Opens (or reopens) a Razorpay order. The amount always comes from our own order.
export const createPayment = async (req: Request, res: Response) => {
  try {
    const { order_id, method = "upi" } = req.body ?? {};
    const label = typeof method === "string" && Object.keys(ONLINE_METHODS).includes(method) ? ONLINE_METHODS[method] : null;
    if (!label) return res.status(400).json({ success: false, message: "Unsupported payment method" });

    const razorpay = getRazorpayClient();
    if (!razorpay) {
      return res.status(503).json({ success: false, message: "Online payment is currently unavailable. Please choose Cash on Delivery or try again later." });
    }

    const order = await loadOwnOrder(order_id, req.user!.id);
    if (!order) return orderNotFound(res);
    if (isCancelled(order.status)) return orderCancelled(res);

    const alreadyDone = async () => {
      const settled = await settledPayment(order.id);
      if (!settled) return false;
      const current = await loadOwnOrder(order.id, req.user!.id);
      res.status(200).json({ success: true, message: "This order is already confirmed", data: { already_settled: true, ...summary(current, settled) } });
      return true;
    };
    if (await alreadyDone()) return;

    const total = Number(order.total_amount);
    const amount = method === "partial_cod" ? Math.round(total * PARTIAL_COD_ADVANCE_RATE) : total;
    if (toPaise(amount) < 100) return res.status(400).json({ success: false, message: "This order cannot be paid online" });

    // Retrying reuses the same Razorpay order, which can only ever be paid once.
    const open = await pool.query(
      `SELECT id, razorpay_order_id, amount FROM payments
       WHERE order_id = $1 AND razorpay_order_id IS NOT NULL AND razorpay_payment_id IS NULL ORDER BY id DESC`,
      [order.id]
    );
    for (const attempt of open.rows) await reconcileGatewayOrder(attempt.razorpay_order_id);
    if (open.rows.length > 0 && (await alreadyDone())) return;

    let razorpayOrderId: string | undefined;
    const reusable = open.rows.find((attempt) => toPaise(attempt.amount) === toPaise(amount));
    if (reusable) {
      razorpayOrderId = reusable.razorpay_order_id;
      await pool.query(
        `UPDATE payments SET payment_method = $2, payment_status = 'pending', failure_reason = NULL, updated_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND razorpay_payment_id IS NULL`,
        [reusable.id, label]
      );
    } else {
      const created = await razorpay.orders.create({
        amount: toPaise(amount),
        currency: "INR",
        receipt: order.order_number.slice(0, 40),
        notes: { order_number: order.order_number },
      });
      razorpayOrderId = created.id;
      await pool.query(
        `INSERT INTO payments (order_id, transaction_id, razorpay_order_id, payment_method, payment_status, amount)
         VALUES ($1, $2::text, $2::text, $3, 'pending', $4)`,
        [order.id, created.id, label, amount]
      );
    }

    // Give someone who starts paying late enough time to finish.
    await pool.query(
      `UPDATE orders SET payment_expires_at = GREATEST(payment_expires_at, NOW() + INTERVAL '20 minutes')
       WHERE id = $1 AND payment_expires_at IS NOT NULL`,
      [order.id]
    );

    res.status(201).json({
      success: true,
      message: "Razorpay order created successfully",
      data: {
        key_id: process.env.RAZORPAY_KEY_ID!.trim(), // public identifier, required by Razorpay Checkout
        razorpay_order_id: razorpayOrderId,
        amount: toPaise(amount),
        currency: "INR",
        order_number: order.order_number,
      },
    });
  } catch (error) {
    console.error("Create Razorpay order error:", error);
    res.status(502).json({ success: false, message: "We could not start the payment. You have not been charged. Please try again." });
  }
};

// POST /api/payments/verify  { razorpay_order_id, razorpay_payment_id, razorpay_signature }
export const verifyPayment = async (req: Request, res: Response) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body ?? {};
  if ([razorpay_order_id, razorpay_payment_id, razorpay_signature].some((value) => typeof value !== "string" || !value)) {
    return res.status(400).json({ success: false, message: "Payment verification details are required" });
  }

  const razorpay = getRazorpayClient();
  const secret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!razorpay || !secret) return res.status(503).json({ success: false, message: "Online payment is currently unavailable" });

  if (!hasValidSignature(`${razorpay_order_id}|${razorpay_payment_id}`, razorpay_signature, secret)) {
    return res.status(400).json({ success: false, message: "Invalid payment signature" });
  }

  try {
    const owned = await pool.query(
      `SELECT 1 FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.razorpay_order_id = $1 AND o.user_id = $2`,
      [razorpay_order_id, req.user!.id]
    );
    if (owned.rows.length === 0) return res.status(404).json({ success: false, message: "Payment record not found" });

    const fetched = (await razorpay.payments.fetch(razorpay_payment_id)) as unknown as GatewayPayment;
    if (fetched.order_id !== razorpay_order_id) return res.status(400).json({ success: false, message: "Payment does not belong to this order" });

    const payment = await ensureCaptured(fetched);
    if (payment.status !== "captured") {
      return res.status(402).json({ success: false, message: "The payment was not completed. Please try again." });
    }

    const settled = await inTransaction((client) => recordCapturedPayment(client, payment));
    if (!settled) return res.status(409).json({ success: false, message: "This payment does not match the order. Please contact us." });

    res.status(200).json({ success: true, message: "Payment verified successfully", data: summary(settled.order, settled.payment) });
  } catch (error) {
    // The signature was genuine, so the customer may have paid: never report this as a failed payment.
    console.error("Payment verification error:", error);
    res.status(502).json({ success: false, code: "CONFIRMING", message: "Your payment is being confirmed. Please do not pay again." });
  }
};

// POST /api/payments/failure  { razorpay_order_id, reason }
// Notes why an attempt did not finish. The order stays open so the customer can retry.
export const reportPaymentFailure = async (req: Request, res: Response) => {
  const { razorpay_order_id, reason } = req.body ?? {};
  if (typeof razorpay_order_id !== "string") return res.status(400).json({ success: false, message: "razorpay_order_id is required" });

  await pool.query(
    `UPDATE payments p SET payment_status = 'failed', failure_reason = $3, updated_at = CURRENT_TIMESTAMP
     FROM orders o
     WHERE o.id = p.order_id AND o.user_id = $2 AND p.razorpay_order_id = $1 AND p.payment_status IN ('pending', 'failed')`,
    [razorpay_order_id, req.user!.id, (typeof reason === "string" && reason.trim().slice(0, 300)) || "Cancelled by customer"]
  );
  res.status(200).json({ success: true });
};

// POST /api/payments/cod  { order_id }
export const confirmCashOnDelivery = async (req: Request, res: Response) => {
  const { order_id } = req.body ?? {};
  const own = await loadOwnOrder(order_id, req.user!.id);
  if (!own) return orderNotFound(res);

  const result = await inTransaction(async (client) => {
    const order = (await client.query(`SELECT * FROM orders WHERE id = $1 FOR UPDATE`, [own.id])).rows[0];
    if (isCancelled(order.status)) return null;

    const settled = await client.query(
      `SELECT * FROM payments WHERE order_id = $1
         AND (payment_status = 'paid' OR (payment_method = 'Cash on Delivery' AND payment_status = 'pending'))
       ORDER BY (payment_status = 'paid') DESC, id LIMIT 1`,
      [order.id]
    );
    if (settled.rows.length > 0) return summary(order, settled.rows[0]);

    await client.query(
      `UPDATE payments SET payment_status = 'failed', failure_reason = 'Customer chose Cash on Delivery', updated_at = CURRENT_TIMESTAMP
       WHERE order_id = $1 AND payment_status = 'pending'`,
      [order.id]
    );
    const payment = await client.query(
      `INSERT INTO payments (order_id, transaction_id, payment_method, payment_status, amount)
       VALUES ($1, $2, 'Cash on Delivery', 'pending', $3) RETURNING *`,
      [order.id, `COD_${order.id}_${Date.now()}`, order.total_amount]
    );
    const updated = await client.query(
      `UPDATE orders SET payment_expires_at = NULL, notes = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING *`,
      [order.id, `Cash on Delivery: collect Rs ${Number(order.total_amount)} on delivery`]
    );
    return summary(updated.rows[0], payment.rows[0]);
  });

  if (!result) return orderCancelled(res);
  res.status(201).json({ success: true, message: "Order confirmed", data: result });
};

// POST /api/payments/webhook  (called by Razorpay; the body is the raw, signed payload)
export const handleWebhook = async (req: Request, res: Response) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  if (!secret) return res.status(503).json({ success: false, message: "Webhook is not configured" });
  if (!Buffer.isBuffer(req.body) || !hasValidSignature(req.body, req.headers["x-razorpay-signature"], secret)) {
    return res.status(400).json({ success: false, message: "Invalid signature" });
  }

  let event: any;
  try {
    event = JSON.parse(req.body.toString("utf8"));
  } catch {
    return res.status(400).json({ success: false, message: "Invalid payload" });
  }

  const type = String(event?.event ?? "");
  const eventId = req.headers["x-razorpay-event-id"];
  let payment = event?.payload?.payment?.entity as GatewayPayment & { error_description?: string; amount_refunded?: number } | undefined;

  try {
    if (type === "payment.authorized" && payment?.order_id) {
      const known = await pool.query(`SELECT 1 FROM payments WHERE razorpay_order_id = $1`, [payment.order_id]);
      if (known.rows.length > 0) payment = await ensureCaptured(payment);
    }

    await inTransaction(async (client) => {
      if (typeof eventId === "string") {
        const first = await client.query(
          `INSERT INTO payment_webhook_events (event_id, event_type) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [eventId, type]
        );
        if (first.rowCount === 0) return; // redelivery
      }
      if (!payment?.id) return;

      if (["payment.captured", "payment.authorized", "order.paid"].includes(type) && payment.status === "captured") {
        await recordCapturedPayment(client, payment);
      } else if (type === "payment.failed") {
        await client.query(
          `UPDATE payments SET payment_status = 'failed', failure_reason = $2, updated_at = CURRENT_TIMESTAMP
           WHERE razorpay_order_id = $1 AND payment_status = 'pending'`,
          [payment.order_id, (payment.error_description || "Payment failed").slice(0, 300)]
        );
      } else if (type === "refund.processed") {
        await recordRefund(client, payment.id, Number(payment.amount_refunded ?? event.payload.refund?.entity?.amount ?? 0) / 100);
      }
    });
    res.status(200).json({ success: true });
  } catch (error) {
    console.error(`Razorpay webhook ${type} failed:`, error);
    res.status(500).json({ success: false, message: "Webhook processing failed" }); // Razorpay retries
  }
};

const recordRefund = async (client: import("pg").PoolClient, paymentId: string, refunded: number) => {
  const owner = await client.query(`SELECT order_id FROM payments WHERE razorpay_payment_id = $1`, [paymentId]);
  if (owner.rows.length === 0) return;
  await client.query(`SELECT 1 FROM orders WHERE id = $1 FOR UPDATE`, [owner.rows[0].order_id]);

  // amount_refunded is cumulative, so late or repeated events cannot count twice.
  const updated = await client.query(
    `UPDATE payments SET
       refunded_amount = LEAST(amount, GREATEST(refunded_amount, $2::numeric)),
       payment_status = CASE WHEN GREATEST(refunded_amount, $2::numeric) >= amount THEN 'refunded' ELSE 'partially_refunded' END,
       updated_at = CURRENT_TIMESTAMP
     WHERE razorpay_payment_id = $1 RETURNING order_id, payment_status`,
    [paymentId, refunded]
  );
  if (updated.rows[0].payment_status === "refunded") {
    // Refunding a duplicate leaves the order paid by the other payment.
    await client.query(
      `UPDATE orders SET payment_status = 'refunded', updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM payments WHERE order_id = $1 AND payment_status = 'paid')`,
      [updated.rows[0].order_id]
    );
  }
};

// GET ALL PAYMENTS (staff)
export const getPayments = async (_req: Request, res: Response) => {
  const result = await pool.query(
    `SELECT p.*, o.order_number FROM payments p LEFT JOIN orders o ON p.order_id = o.id ORDER BY p.id DESC`
  );
  res.status(200).json({ success: true, data: result.rows });
};

// GET PAYMENT BY ID (staff)
export const getPaymentById = async (req: Request, res: Response) => {
  const result = await pool.query(
    `SELECT p.*, o.order_number FROM payments p LEFT JOIN orders o ON p.order_id = o.id WHERE p.id = $1`,
    [req.params.id]
  );
  if (result.rows.length === 0) return res.status(404).json({ success: false, message: "Payment not found" });
  res.status(200).json({ success: true, data: result.rows[0] });
};
