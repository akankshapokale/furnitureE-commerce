import crypto from "crypto";
import { PoolClient } from "pg";
import { pool } from "../config/db";
import { getRazorpayClient } from "../config/razorpay";
import { isCancelled, releaseOrder } from "./orders";

export const PARTIAL_COD_LABEL = "Partial COD (Advance)";

/** The fields used from a Razorpay payment, whether fetched by us or sent by a webhook. */
export type GatewayPayment = {
  id: string;
  order_id: string;
  amount: number | string;
  currency: string;
  status: string;
  method?: string;
};

const METHOD_LABELS: Record<string, string> = {
  upi: "UPI",
  card: "Card",
  netbanking: "Net Banking",
  wallet: "Wallet",
  emi: "EMI",
  paylater: "Pay Later",
};

export const toPaise = (amount: number | string) => Math.round(Number(amount) * 100);

/** Constant-time check of an HMAC-SHA256 hex signature. */
export const hasValidSignature = (payload: string | Buffer, signature: unknown, secret: string) => {
  if (typeof signature !== "string") return false;
  const expected = Buffer.from(crypto.createHmac("sha256", secret).update(payload).digest("hex"));
  const received = Buffer.from(signature);
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
};

export const inTransaction = async <T>(work: (client: PoolClient) => Promise<T>): Promise<T> => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
};

/**
 * Records a captured payment and settles its order. Safe to call any number of times:
 * the browser callback, the webhook and the expiry sweep can all report the same payment.
 * Lock order is always order first, then payment.
 */
export const recordCapturedPayment = async (client: PoolClient, payment: GatewayPayment) => {
  const owner = await client.query(`SELECT order_id FROM payments WHERE razorpay_order_id = $1`, [payment.order_id]);
  if (owner.rows.length === 0) return null;

  const order = (await client.query(`SELECT * FROM orders WHERE id = $1 FOR UPDATE`, [owner.rows[0].order_id])).rows[0];
  const row = (await client.query(`SELECT * FROM payments WHERE razorpay_order_id = $1 FOR UPDATE`, [payment.order_id])).rows[0];

  if (row.razorpay_payment_id) {
    if (row.razorpay_payment_id !== payment.id) {
      console.error(`[payments] second payment ${payment.id} captured for payment row ${row.id}: refund it in Razorpay`);
    }
    return { order, payment: row };
  }
  if (payment.currency !== "INR" || Number(payment.amount) !== toPaise(row.amount)) {
    console.error(`[payments] ${payment.id} does not match payment row ${row.id}; not applied`);
    return null;
  }

  const paidBefore = await client.query(
    `SELECT 1 FROM payments WHERE order_id = $1 AND id <> $2 AND payment_status = 'paid' LIMIT 1`,
    [order.id, row.id]
  );
  const problem = isCancelled(order.status)
    ? "Received after the order was cancelled: refund required"
    : paidBefore.rows.length > 0
      ? "Duplicate payment for this order: refund required"
      : null;

  const updatedPayment = await client.query(
    `UPDATE payments SET
       transaction_id = $2::text, razorpay_payment_id = $2::text, payment_status = 'paid', payment_method = $3,
       payment_date = CURRENT_TIMESTAMP, failure_reason = $4, updated_at = CURRENT_TIMESTAMP
     WHERE id = $1 RETURNING *`,
    [
      row.id,
      payment.id,
      row.payment_method === PARTIAL_COD_LABEL ? PARTIAL_COD_LABEL : METHOD_LABELS[payment.method ?? ""] ?? row.payment_method,
      problem,
    ]
  );

  if (problem) {
    console.error(`[payments] order ${order.order_number}: ${problem} (${payment.id})`);
    return { order, payment: updatedPayment.rows[0] };
  }

  const total = Number(order.total_amount);
  const paid = Number(row.amount);
  const inFull = toPaise(paid) >= toPaise(total);

  // Any other attempt for this order (an abandoned online one, or a switch from COD) is over.
  await client.query(
    `UPDATE payments SET payment_status = 'failed', failure_reason = 'Replaced by another payment', updated_at = CURRENT_TIMESTAMP
     WHERE order_id = $1 AND id <> $2 AND payment_status = 'pending'`,
    [order.id, row.id]
  );
  const updatedOrder = await client.query(
    `UPDATE orders SET
       payment_status = $2, payment_expires_at = NULL, notes = COALESCE($3, notes), updated_at = CURRENT_TIMESTAMP
     WHERE id = $1 RETURNING *`,
    [
      order.id,
      inFull ? "paid" : "pending",
      inFull ? null : `Partial COD: Rs ${paid} paid online, collect Rs ${total - paid} on delivery`,
    ]
  );
  return { order: updatedOrder.rows[0], payment: updatedPayment.rows[0] };
};

/** Captures the payment when it is only authorised, so the money is actually collected. */
export const ensureCaptured = async (payment: GatewayPayment): Promise<GatewayPayment> => {
  if (payment.status !== "authorized") return payment;
  const razorpay = getRazorpayClient();
  if (!razorpay) throw new Error("Razorpay is not configured");
  try {
    return (await razorpay.payments.capture(payment.id, Number(payment.amount), payment.currency)) as unknown as GatewayPayment;
  } catch (error) {
    // Auto-capture, or a parallel callback, may have got there first.
    const current = (await razorpay.payments.fetch(payment.id)) as unknown as GatewayPayment;
    if (current.status === "captured") return current;
    throw error;
  }
};

/** Asks Razorpay whether a gateway order was paid, for callbacks that never reached us. */
export const reconcileGatewayOrder = async (razorpayOrderId: string) => {
  const razorpay = getRazorpayClient();
  if (!razorpay) return null;
  const { items } = (await razorpay.orders.fetchPayments(razorpayOrderId)) as unknown as { items: GatewayPayment[] };
  const successful = items.find((item) => item.status === "captured") ?? items.find((item) => item.status === "authorized");
  if (!successful) return null;
  const captured = await ensureCaptured(successful);
  return captured.status === "captured" ? inTransaction((client) => recordCapturedPayment(client, captured)) : null;
};

/**
 * Cancels online orders whose payment window passed and returns their stock.
 * Only orders with payment_expires_at are considered, so COD, paid and older orders are never touched.
 */
export const expireUnpaidOrders = async () => {
  const due = await pool.query(
    `SELECT o.id, ARRAY(SELECT p.razorpay_order_id FROM payments p
        WHERE p.order_id = o.id AND p.razorpay_order_id IS NOT NULL) AS gateway_orders
     FROM orders o WHERE o.payment_expires_at < NOW() ORDER BY o.payment_expires_at LIMIT 20`
  );

  for (const { id, gateway_orders } of due.rows) {
    try {
      // Never cancel an order that was in fact paid. If Razorpay cannot be asked, try again next time.
      if (gateway_orders.length > 0 && !getRazorpayClient()) continue;
      for (const gatewayOrder of gateway_orders) await reconcileGatewayOrder(gatewayOrder);

      await inTransaction(async (client) => {
        const locked = await client.query(
          `SELECT id FROM orders WHERE id = $1 AND payment_expires_at < NOW() FOR UPDATE SKIP LOCKED`,
          [id]
        );
        if (locked.rows.length === 0) return;
        await releaseOrder(client, id);
        await client.query(
          `UPDATE orders SET status = 'cancelled', payment_status = 'failed',
             notes = 'Cancelled automatically: payment was not completed in time', updated_at = NOW()
           WHERE id = $1`,
          [id]
        );
        await client.query(
          `UPDATE payments SET payment_status = 'failed', failure_reason = COALESCE(failure_reason, 'Payment was not completed in time'),
             updated_at = NOW()
           WHERE order_id = $1 AND payment_status = 'pending'`,
          [id]
        );
      });
    } catch (error) {
      console.error(`Could not expire unpaid order ${id}:`, error);
    }
  }
};
